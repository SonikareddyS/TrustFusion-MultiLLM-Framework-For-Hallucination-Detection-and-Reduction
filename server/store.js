import fs from 'node:fs'
import crypto from 'node:crypto'
import { hashPassword, verifyPassword } from './auth.js'

const STORE_FILE = '/tmp/trustfusion-store.json'
const QUERY_CACHE_TTL_MS = 5 * 60 * 1000
const queryResultCache = new Map()

function loadState() {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf-8'))
      return {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        queryLogs: Array.isArray(parsed.queryLogs) ? parsed.queryLogs : [],
      }
    }
  } catch {
    // ignore corrupt/unreadable tmp cache
  }
  return { users: [], queryLogs: [] }
}

const state = loadState()

function persistState() {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(state))
  } catch {
    // ignore write failures in ephemeral FS
  }
}

export function getQueryCacheKey({ query, enabled_models, routing_mode }) {
  const modelsKey = [...(enabled_models || [])].sort().join(',')
  return `${String(query || '').trim().toLowerCase()}::${modelsKey}::${routing_mode || 'balanced'}`
}

export function getCachedQueryResult(params) {
  const key = getQueryCacheKey(params)
  const entry = queryResultCache.get(key)
  if (entry && Date.now() - entry.ts < QUERY_CACHE_TTL_MS) {
    return entry.result
  }
  return null
}

export function setCachedQueryResult(params, result) {
  const key = getQueryCacheKey(params)
  queryResultCache.set(key, { result, ts: Date.now() })
}

export function clearQueryResultCache() {
  queryResultCache.clear()
}

export async function createUser({ username, email, password }) {
  const normEmail = email.trim().toLowerCase()
  const normUsername = username.trim()

  if (state.users.some((u) => u.email === normEmail)) {
    return { error: 'Email already registered' }
  }
  if (state.users.some((u) => u.username === normUsername)) {
    return { error: 'Username already taken' }
  }

  const user = {
    id: crypto.randomUUID(),
    username: normUsername,
    email: normEmail,
    password: await hashPassword(password),
    created_at: new Date().toISOString(),
    query_count: 0,
  }
  state.users.push(user)
  persistState()

  return {
    id: user.id,
    username: user.username,
    email: user.email,
  }
}

export async function loginUser({ email, password }) {
  const normEmail = email.trim().toLowerCase()
  const user = state.users.find((u) => u.email === normEmail)
  if (!user) {
    return { error: 'User not found' }
  }

  const ok = await verifyPassword(password, user.password)
  if (!ok) {
    return { error: 'Incorrect password' }
  }

  return {
    id: user.id,
    username: user.username,
    email: user.email,
  }
}

export function getModelCalibrationWeights(userId = null) {
  const docs = userId
    ? state.queryLogs.filter((doc) => doc.user_id === userId)
    : state.queryLogs

  const stats = new Map()
  for (const doc of docs) {
    for (const ts of doc.trust_scores || []) {
      if (ts.executed === false) continue
      const entry = stats.get(ts.model_id) || { sum: 0, count: 0 }
      entry.sum += ts.rag_component ?? 0
      entry.count += 1
      stats.set(ts.model_id, entry)
    }
  }

  const weights = {}
  for (const [modelId, { sum, count }] of stats.entries()) {
    const avgGrounding = sum / count
    weights[modelId] = Number(Math.max(0.6, Math.min(1.2, 0.7 + 0.5 * avgGrounding)).toFixed(3))
  }
  return weights
}

export function saveQueryResult(request, result, userId = null) {
  const executedScores = result.trust_scores.filter((t) => t.executed !== false)
  const executedResponses = result.model_responses.filter((r) => !r.error)
  const avgExecutedLatency =
    executedResponses.length > 0
      ? executedResponses.reduce((acc, r) => acc + (r.latency_ms || 0), 0) / executedResponses.length
      : result.total_latency_ms

  const summary = result.claim_summary || {
    total_claims: executedScores.reduce((acc, t) => acc + (t.claims?.length || 0), 0),
    supported_claims: executedScores.reduce((acc, t) => acc + (t.supported_claims || 0), 0),
    contradicted_claims: executedScores.reduce((acc, t) => acc + (t.contradicted_claims || 0), 0),
    insufficient_evidence_claims: executedScores.reduce((acc, t) => acc + (t.insufficient_evidence_claims ?? t.unverified_claims ?? 0), 0),
    local_faiss_chunks: 0,
    live_rag_chunks: 0,
  }

  const doc = {
    _id: crypto.randomUUID(),
    query: request.query,
    routing_mode: request.routing_mode || 'balanced',
    session_id: request.session_id || null,
    enabled_models: request.enabled_models,
    user_id: userId,
    agreement_score: result.comparison.agreement_score,
    factual_grounding_score: summary.factual_grounding_score,
    total_latency_ms: avgExecutedLatency,
    pipeline_latency_ms: result.total_latency_ms,
    rag_triggered: (result.explanation.rag_sources_used?.length || 0) > 0,
    local_faiss_used: (summary.local_faiss_chunks || 0) > 0,
    live_rag_used: (summary.live_rag_chunks || 0) > 0,
    hallucination_count: result.hallucination_results.filter(
      (h) => h.label === 'hallucinated' || h.label === 'suspicious',
    ).length,
    total_claims: summary.total_claims,
    supported_claims: summary.supported_claims,
    contradicted_claims: summary.contradicted_claims,
    insufficient_evidence_claims: summary.insufficient_evidence_claims,
    final_answer: (result.final_answer.text || '').slice(0, 500),
    source_model: result.final_answer.source_model_id,
    trust_scores: result.trust_scores.map((t) => {
      const resp = result.model_responses.find((r) => r.model_id === t.model_id)
      return {
        model_id: t.model_id,
        executed: t.executed !== false && !resp?.error,
        score: t.score,
        consensus_component: t.consensus_component ?? t.agreement_component ?? 0,
        rag_component: t.rag_component ?? 0,
        latency_ms: resp?.latency_ms || 0,
        supported_claims: t.supported_claims || 0,
        contradicted_claims: t.contradicted_claims || 0,
        insufficient_evidence_claims: t.insufficient_evidence_claims ?? t.unverified_claims ?? 0,
      }
    }),
    snapshot: result,
    created_at: new Date().toISOString(),
  }

  state.queryLogs.push(doc)
  // Cap retained full snapshots to last 50 entries to avoid unbounded tmp storage
  if (state.queryLogs.length > 50) {
    for (let i = 0; i < state.queryLogs.length - 50; i += 1) {
      delete state.queryLogs[i].snapshot
    }
  }
  persistState()
  return doc._id
}

export function getUserHistory(userId, limit = 20) {
  return state.queryLogs
    .filter((doc) => doc.user_id === userId)
    .slice()
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, limit)
    .map(({ snapshot: _snapshot, ...meta }) => ({
      ...meta,
      has_snapshot: Boolean(_snapshot),
    }))
}

export function getHistoryItemById(id, userId) {
  const found = state.queryLogs.find(
    (doc) => doc._id === id && (!userId || doc.user_id === userId),
  )
  return found || null
}

export function getAllStats(userId) {
  const docs = state.queryLogs.filter((doc) => doc.user_id === userId)
  return {
    total_queries: docs.length,
    rag_triggered_count: docs.filter((d) => d.rag_triggered).length,
    hallucination_detected_count: docs.filter((d) => d.hallucination_count > 0).length,
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatShortDate(iso) {
  const d = new Date(iso)
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${day} ${MONTHS[d.getUTCMonth()]}`
}

export function getEvalMetrics(userId = null) {
  const docs = userId
    ? state.queryLogs.filter((doc) => doc.user_id === userId)
    : state.queryLogs

  const total = docs.length
  if (total === 0) {
    return {
      total_queries: 0,
      low_sample_warning: true,
      rag_triggered_count: 0,
      rag_trigger_rate: 0,
      local_faiss_count: 0,
      live_rag_count: 0,
      hallucination_flagged_count: 0,
      hallucination_rate: 0,
      avg_agreement: 0,
      avg_factual_grounding: null,
      avg_latency_ms: 0,
      active_models_count: 0,
      claim_breakdown: {
        total_claims: 0,
        supported_claims: 0,
        contradicted_claims: 0,
        insufficient_evidence_claims: 0,
      },
      model_performance: [],
      model_errors: [],
      recent_trend: [],
    }
  }

  const ragCount = docs.filter((d) => d.rag_triggered).length
  const localFaissCount = docs.filter((d) => d.local_faiss_used).length
  const liveRagCount = docs.filter((d) => d.live_rag_used).length
  const hallucinationCount = docs.filter((d) => d.hallucination_count > 0).length
  const avgAgreement = docs.reduce((acc, d) => acc + (d.agreement_score || 0), 0) / total
  const avgLatency = docs.reduce((acc, d) => acc + (d.total_latency_ms || 0), 0) / total

  const totalClaims = docs.reduce((acc, d) => acc + (d.total_claims || 0), 0)
  const supportedClaims = docs.reduce((acc, d) => acc + (d.supported_claims || 0), 0)
  const contradictedClaims = docs.reduce((acc, d) => acc + (d.contradicted_claims || 0), 0)
  const insufficientClaims = docs.reduce((acc, d) => acc + (d.insufficient_evidence_claims || 0), 0)
  const avgFactualGrounding =
    totalClaims > 0 ? Number(((supportedClaims / totalClaims) * 100).toFixed(1)) : null

  const modelStats = new Map()
  const modelErrorCounts = new Map()

  for (const doc of docs) {
    for (const ts of doc.trust_scores || []) {
      if (ts.executed === false) {
        modelErrorCounts.set(ts.model_id, (modelErrorCounts.get(ts.model_id) || 0) + 1)
        continue
      }
      const entry = modelStats.get(ts.model_id) || {
        trustSum: 0,
        consensusSum: 0,
        groundingSum: 0,
        latencySum: 0,
        supportedClaims: 0,
        contradictedClaims: 0,
        insufficientClaims: 0,
        count: 0,
      }
      entry.trustSum += ts.score || 0
      entry.consensusSum += ts.consensus_component || 0
      entry.groundingSum += ts.rag_component || 0
      entry.latencySum += ts.latency_ms || 0
      entry.supportedClaims += ts.supported_claims || 0
      entry.contradictedClaims += ts.contradicted_claims || 0
      entry.insufficientClaims += ts.insufficient_evidence_claims || 0
      entry.count += 1
      modelStats.set(ts.model_id, entry)
    }
  }

  const modelPerformance = Array.from(modelStats.entries())
    .map(([model_id, stats]) => ({
      model_id,
      avg_trust: Number(((stats.trustSum / stats.count) * 100).toFixed(1)),
      avg_consensus: Number(((stats.consensusSum / stats.count) * 100).toFixed(1)),
      avg_grounding: Number(((stats.groundingSum / stats.count) * 100).toFixed(1)),
      avg_latency_ms: Math.round(stats.latencySum / stats.count),
      supported_claims: stats.supportedClaims,
      contradicted_claims: stats.contradictedClaims,
      insufficient_evidence_claims: stats.insufficientClaims,
      query_count: stats.count,
      error_count: modelErrorCounts.get(model_id) || 0,
    }))
    .sort((a, b) => b.avg_trust - a.avg_trust)
    .slice(0, 20)

  const modelErrors = Array.from(modelErrorCounts.entries()).map(([model_id, error_count]) => ({
    model_id,
    error_count,
  }))

  const recentTrend = docs
    .slice(-10)
    .map((doc) => {
      const grounding =
        doc.total_claims > 0
          ? Math.round(((doc.supported_claims || 0) / doc.total_claims) * 100)
          : null
      return {
        query: doc.query,
        agreement: Math.round((doc.agreement_score || 0) * 100),
        grounding,
        hallucinations: doc.hallucination_count || 0,
        total_claims: doc.total_claims || 0,
        supported_claims: doc.supported_claims || 0,
        date: formatShortDate(doc.created_at),
      }
    })

  return {
    total_queries: total,
    low_sample_warning: total < 5,
    rag_triggered_count: ragCount,
    rag_trigger_rate: Number(((ragCount / total) * 100).toFixed(1)),
    local_faiss_count: localFaissCount,
    live_rag_count: liveRagCount,
    hallucination_flagged_count: hallucinationCount,
    hallucination_rate: Number(((hallucinationCount / total) * 100).toFixed(1)),
    avg_agreement: Number((avgAgreement * 100).toFixed(1)),
    avg_factual_grounding: avgFactualGrounding,
    avg_latency_ms: Math.round(avgLatency),
    active_models_count: modelPerformance.length,
    claim_breakdown: {
      total_claims: totalClaims,
      supported_claims: supportedClaims,
      contradicted_claims: contradictedClaims,
      insufficient_evidence_claims: insufficientClaims,
    },
    model_performance: modelPerformance,
    model_errors: modelErrors,
    recent_trend: recentTrend,
  }
}
