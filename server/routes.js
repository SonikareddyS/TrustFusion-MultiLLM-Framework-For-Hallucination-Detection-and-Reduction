import { Router } from 'express'
import { MODEL_REGISTRY } from './models.js'
import { createAccessToken, getUserIdFromRequest } from './auth.js'
import {
  createUser,
  loginUser,
  saveQueryResult,
  getUserHistory,
  getHistoryItemById,
  getAllStats,
  getEvalMetrics,
  getModelCalibrationWeights,
  getCachedQueryResult,
  setCachedQueryResult,
  clearQueryResultCache,
} from './store.js'
import {
  getAllKnowledgeDocs,
  ingestCustomDocument,
  deleteCustomDocument,
} from './local_kb.js'
import { clearRagCache } from './rag.js'
import { runPipeline } from './pipeline.js'

const QUERY_TIMEOUT_MS = 75000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function createApiRouter() {
  const router = Router()

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' })
  })

  router.post('/api/auth/register', async (req, res) => {
    const { username = '', email = '', password = '' } = req.body || {}
    if (!username.trim() || !EMAIL_RE.test(email.trim())) {
      return res.status(400).json({ detail: 'Valid username and email are required' })
    }
    if (String(password).length < 6) {
      return res.status(400).json({ detail: 'Password must be at least 6 characters' })
    }

    const result = await createUser({ username, email, password })
    if (result.error) {
      return res.status(400).json({ detail: result.error })
    }

    const token = createAccessToken({ sub: result.id, username: result.username })
    return res.json({ token, user: result })
  })

  router.post('/api/auth/login', async (req, res) => {
    const { email = '', password = '' } = req.body || {}
    if (!EMAIL_RE.test(email.trim())) {
      return res.status(400).json({ detail: 'Valid email is required' })
    }

    const result = await loginUser({ email, password })
    if (result.error) {
      return res.status(401).json({ detail: result.error })
    }

    const token = createAccessToken({ sub: result.id, username: result.username })
    return res.json({ token, user: result })
  })

  router.get('/api/models', (_req, res) => {
    const payload = {}
    for (const [id, cfg] of Object.entries(MODEL_REGISTRY)) {
      payload[id] = {
        id: cfg.id,
        display_name: cfg.display_name,
        provider: cfg.provider,
        enabled_by_default: cfg.enabled_by_default,
        color: cfg.color,
        description: cfg.description,
      }
    }
    res.json(payload)
  })

  router.get('/api/knowledge', (_req, res) => {
    res.json(getAllKnowledgeDocs())
  })

  router.post('/api/knowledge', (req, res) => {
    try {
      const doc = ingestCustomDocument(req.body || {})
      clearRagCache()
      clearQueryResultCache()
      return res.status(201).json(doc)
    } catch (err) {
      return res.status(400).json({ detail: err.message || 'Invalid knowledge document' })
    }
  })

  router.delete('/api/knowledge/:id', (req, res) => {
    const removed = deleteCustomDocument(req.params.id)
    if (!removed) {
      return res.status(404).json({ detail: 'Custom knowledge document not found' })
    }
    clearRagCache()
    clearQueryResultCache()
    return res.json({ deleted: true, id: req.params.id })
  })

  router.post('/api/query', async (req, res) => {
    const body = req.body || {}
    const query = typeof body.query === 'string' ? body.query.trim() : ''
    const enabledModels = Array.isArray(body.enabled_models)
      ? body.enabled_models
      : Object.values(MODEL_REGISTRY)
          .filter((m) => m.enabled_by_default)
          .map((m) => m.id)
    const routingMode = ['balanced', 'deep_audit', 'eco_fast'].includes(body.routing_mode)
      ? body.routing_mode
      : 'balanced'
    const bypassCache = Boolean(body.bypass_cache)

    if (!query || query.length > 4000) {
      return res.status(400).json({ detail: 'Query must be between 1 and 4000 characters.' })
    }
    if (enabledModels.length === 0) {
      return res.status(400).json({ detail: 'At least one model must be enabled.' })
    }

    const requestPayload = {
      query,
      enabled_models: enabledModels,
      routing_mode: routingMode,
      use_rag: body.use_rag ?? true,
      local_only: Boolean(body.local_only),
      session_id: body.session_id || null,
    }

    const userId = getUserIdFromRequest(req)

    if (!bypassCache) {
      const cached = getCachedQueryResult(requestPayload)
      if (cached) {
        return res.json({ ...cached, cache_hit: true })
      }
    }

    const calibrationWeights = getModelCalibrationWeights(userId)

    let timer
    try {
      const result = await Promise.race([
        runPipeline(requestPayload, { calibrationWeights }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('TIMEOUT')), QUERY_TIMEOUT_MS)
        }),
      ])
      clearTimeout(timer)
      const savedId = saveQueryResult(requestPayload, result, userId)
      const responsePayload = { ...result, history_id: savedId }
      setCachedQueryResult(requestPayload, responsePayload)
      return res.json(responsePayload)
    } catch (err) {
      clearTimeout(timer)
      if (err?.message === 'TIMEOUT') {
        return res.status(504).json({
          detail: 'Query processing timed out. A model or evidence source was too slow; please retry.',
        })
      }
      return res.status(500).json({ detail: err?.message || 'Query pipeline failed' })
    }
  })

  router.get('/api/history', (req, res) => {
    const userId = getUserIdFromRequest(req)
    if (!userId) {
      return res.status(401).json({ detail: 'Not authenticated' })
    }
    return res.json(getUserHistory(userId))
  })

  router.get('/api/history/:id', (req, res) => {
    const userId = getUserIdFromRequest(req)
    if (!userId) {
      return res.status(401).json({ detail: 'Not authenticated' })
    }
    const item = getHistoryItemById(req.params.id, userId)
    if (!item || !item.snapshot) {
      return res.status(404).json({ detail: 'Saved evaluation snapshot not found' })
    }
    return res.json({ ...item.snapshot, history_id: item._id, saved_at: item.created_at })
  })

  router.get('/api/stats', (req, res) => {
    const userId = getUserIdFromRequest(req)
    if (!userId) {
      return res.status(401).json({ detail: 'Not authenticated' })
    }
    return res.json(getAllStats(userId))
  })

  router.get('/api/eval/metrics', (req, res) => {
    const userId = getUserIdFromRequest(req)
    return res.json(getEvalMetrics(userId))
  })

  return router
}
