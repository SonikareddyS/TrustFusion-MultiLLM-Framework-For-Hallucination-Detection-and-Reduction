import { MODEL_REGISTRY } from './models.js'

const LLM_TIMEOUT_MS = 30000
const MODEL_CACHE_TTL_MS = 5 * 60 * 1000

let cachedGroqModels = null
let cachedGroqFetchedAt = 0

function isChatModelId(id) {
  const lower = String(id || '').toLowerCase()
  if (!lower) return false
  return !(
    lower.includes('whisper') ||
    lower.includes('tts') ||
    lower.includes('guard') ||
    lower.includes('safeguard') ||
    lower.includes('embed')
  )
}

async function getActiveGroqModels(apiKey) {
  const now = Date.now()
  if (cachedGroqModels && now - cachedGroqFetchedAt < MODEL_CACHE_TTL_MS) {
    return cachedGroqModels
  }
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(6000),
    })
    if (!res.ok) return null
    const data = await res.json()
    const ids = (data?.data || [])
      .map((m) => m.id)
      .filter((id) => isChatModelId(id))
    if (ids.length > 0) {
      cachedGroqModels = ids
      cachedGroqFetchedAt = now
      return ids
    }
  } catch {
    // ignore model discovery errors and rely on static config + fallbacks
  }
  return null
}

function buildGroqCandidates(cfg, activeModels) {
  const staticList = [
    cfg.groq_model,
    ...(cfg.fallback_groq_models || []),
    'llama-3.3-70b-versatile',
    'meta-llama/llama-4-scout-17b-16e-instruct',
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b',
  ]
  const uniqueStatic = Array.from(new Set(staticList.filter(Boolean)))
  if (!activeModels || activeModels.length === 0) {
    return uniqueStatic
  }
  const activeSet = new Set(activeModels)
  const prioritized = uniqueStatic.filter((id) => activeSet.has(id))
  const remainingActive = activeModels.filter((id) => !prioritized.includes(id))
  return [...prioritized, ...remainingActive]
}

async function postChatCompletion({ url, headers, model, prompt, maxTokens }) {
  const started = performance.now()
  let lastError = null
  let status = 0

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          max_tokens: maxTokens,
        }),
        signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
      })

      status = response.status
      if (!response.ok) {
        const errText = await response.text().catch(() => response.statusText)
        throw new Error(`HTTP ${response.status}: ${errText.slice(0, 240)}`)
      }

      const data = await response.json()
      const text = data?.choices?.[0]?.message?.content || ''
      return {
        text,
        latency_ms: performance.now() - started,
        error: null,
        status,
        used_model: model,
      }
    } catch (err) {
      lastError = err
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        return {
          text: '',
          latency_ms: performance.now() - started,
          error: `Model exceeded the ${LLM_TIMEOUT_MS / 1000}s response deadline.`,
          status: 408,
          used_model: model,
        }
      }
      if (status === 404 || status === 400 || status === 401) {
        break
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 500))
      }
    }
  }

  return {
    text: '',
    latency_ms: performance.now() - started,
    error: lastError?.message || 'LLM request failed',
    status,
    used_model: model,
  }
}

async function generateForModel(cfg, prompt, maxTokens, activeGroqModels) {
  const started = performance.now()

  if (cfg.provider === 'groq') {
    const apiKey = (process.env.GROQ_API_KEY || '').trim()
    if (!apiKey) {
      return {
        model_id: cfg.id,
        text: '',
        latency_ms: performance.now() - started,
        error: 'GROQ_API_KEY is not configured in environment.',
      }
    }

    const candidates = buildGroqCandidates(cfg, activeGroqModels)
    let lastResult = null
    for (const candidateModel of candidates.slice(0, 3)) {
      const res = await postChatCompletion({
        url: 'https://api.groq.com/openai/v1/chat/completions',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        model: candidateModel,
        prompt,
        maxTokens,
      })
      lastResult = res
      if (!res.error) {
        return { model_id: cfg.id, ...res }
      }
      if (res.status !== 404 && !String(res.error).includes('model_not_found')) {
        break
      }
    }

    return { model_id: cfg.id, ...(lastResult || { text: '', latency_ms: 0, error: 'Groq request failed' }) }
  }

  if (cfg.provider === 'openrouter') {
    const apiKey = (process.env.OPENROUTER_API_KEY || '').trim()
    if (!apiKey) {
      return {
        model_id: cfg.id,
        text: '',
        latency_ms: performance.now() - started,
        error: 'OPENROUTER_API_KEY is not configured in environment.',
      }
    }
    const res = await postChatCompletion({
      url: 'https://openrouter.ai/api/v1/chat/completions',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'http://localhost:3000',
        'X-Title': 'Trust-Aware Multi-LLM System',
      },
      model: cfg.openrouter_model,
      prompt,
      maxTokens,
    })
    return { model_id: cfg.id, ...res }
  }

  return {
    model_id: cfg.id,
    text: '',
    latency_ms: performance.now() - started,
    error: `Unsupported provider: ${cfg.provider}`,
  }
}

export async function executeParallel(prompt, enabledModelIds, maxTokens = 1024) {
  const validIds = enabledModelIds.filter((id) => Boolean(MODEL_REGISTRY[id]))
  if (validIds.length === 0) return []

  const groqKey = (process.env.GROQ_API_KEY || '').trim()
  const needsGroq = validIds.some((id) => MODEL_REGISTRY[id]?.provider === 'groq')
  const activeGroqModels = needsGroq && groqKey ? await getActiveGroqModels(groqKey) : null

  const results = await Promise.allSettled(
    validIds.map((id) => generateForModel(MODEL_REGISTRY[id], prompt, maxTokens, activeGroqModels)),
  )

  return results.map((res, idx) => {
    if (res.status === 'fulfilled') return res.value
    return {
      model_id: validIds[idx],
      text: '',
      latency_ms: 0,
      error: res.reason?.message || 'Execution failed',
    }
  })
}
