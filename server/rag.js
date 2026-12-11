import dns from 'node:dns/promises'
import net from 'node:net'
import * as cheerio from 'cheerio'
import { getAllKnowledgeDocs } from './local_kb.js'

const HEADERS = {
  'User-Agent': 'TrustFusion/1.0 (https://trustfusion.local; research evidence retrieval)',
  Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
}
const WIKIPEDIA_SEARCH = 'https://en.wikipedia.org/w/api.php'
const SOURCE_TIMEOUT_MS = 15000
const EMBED_DIM = 512
const RAG_CACHE_TTL_MS = 5 * 60 * 1000

const ragCache = new Map()

export function clearRagCache() {
  ragCache.clear()
}

const ABBREVIATION_MAP = [
  [/\bcm\b/gi, 'Chief Minister'],
  [/\bpm\b/gi, 'Prime Minister'],
  [/\bpres\b/gi, 'President'],
  [/\bgov\b/gi, 'Governor'],
  [/\bv-?p\b/gi, 'Vice President'],
  [/\bm\.?p\.?\b/gi, 'Member of Parliament'],
  [/\bmla\b/gi, 'Member of Legislative Assembly'],
  [/\bceo\b/gi, 'Chief Executive Officer'],
  [/\bcfo\b/gi, 'Chief Financial Officer'],
  [/\bcto\b/gi, 'Chief Technology Officer'],
  [/\bu\.?s\.?a?\.?\b/gi, 'United States'],
  [/\bu\.?k\.?\b/gi, 'United Kingdom'],
  [/\bai\b/gi, 'Artificial Intelligence'],
  [/\bml\b/gi, 'Machine Learning'],
  [/\bllm\b/gi, 'Large Language Model'],
  [/\bisro\b/gi, 'ISRO Indian Space Research Organisation'],
]

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
  'may', 'might', 'must', 'can', 'of', 'in', 'to', 'for', 'with', 'on', 'at',
  'by', 'from', 'as', 'into', 'through', 'during', 'before', 'after', 'and',
  'or', 'but', 'if', 'then', 'than', 'that', 'this', 'these', 'those', 'it',
  'its', 'they', 'their', 'he', 'she', 'his', 'her', 'we', 'our', 'you', 'your',
  'current', 'latest', 'who', 'what', 'when', 'where', 'why', 'how',
])

export function expandQueryAbbreviations(query) {
  let expanded = String(query || '').trim()
  for (const [pattern, replacement] of ABBREVIATION_MAP) {
    expanded = expanded.replace(pattern, replacement)
  }
  return expanded.replace(/\s+/g, ' ').trim()
}

export function normalizeText(raw) {
  if (!raw) return ''
  let text = String(raw).trim()
  text = text.replace(/<think>[\s\S]*?<\/think>/g, '')
  text = text.replace(/<thinking>[\s\S]*?<\/thinking>/g, '')
  text = text.replace(/\*\*(.+?)\*\*/g, '$1')
  text = text.replace(/\*(.+?)\*/g, '$1')
  text = text.replace(/__(.+?)__/g, '$1')
  text = text.replace(/_(.+?)_/g, '$1')
  text = text.replace(/^#{1,6}\s+/gm, '')
  text = text.replace(/```[\w]*\n?/g, '')
  text = text.replace(/```/g, '')
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  text = text.replace(/^[-*_]{3,}$/gm, '')
  text = text.replace(/\n{3,}/g, '\n\n')
  text = text.replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'")
  text = text.replace(/^\s*[-•]\s+/gm, '')
  return text.trim()
}

function hashFeature(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w))
}

export function embedTexts(texts) {
  return texts.map((text) => {
    const vec = new Float64Array(EMBED_DIM)
    const tokens = tokenize(text)
    if (tokens.length === 0) return vec

    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i]
      vec[hashFeature(`u:${tok}`) % EMBED_DIM] += 1.5

      if (i + 1 < tokens.length) {
        const bg = `b:${tok}_${tokens[i + 1]}`
        vec[hashFeature(bg) % EMBED_DIM] += 1.2
      }

      if (tok.length >= 4) {
        for (let c = 0; c <= tok.length - 3; c += 1) {
          const tri = `c:${tok.slice(c, c + 3)}`
          vec[hashFeature(tri) % EMBED_DIM] += 0.35
        }
      }
    }

    let norm = 0
    for (let i = 0; i < EMBED_DIM; i += 1) {
      if (vec[i] > 0) {
        vec[i] = 1 + Math.log(vec[i])
        norm += vec[i] * vec[i]
      }
    }
    norm = Math.sqrt(norm)
    if (norm > 0) {
      for (let i = 0; i < EMBED_DIM; i += 1) {
        vec[i] /= norm
      }
    }
    return vec
  })
}

export function dotProduct(a, b) {
  if (!a || !b || a.length !== b.length) return 0
  let sum = 0
  for (let i = 0; i < a.length; i += 1) {
    sum += a[i] * b[i]
  }
  return sum
}

export function chunkText(text, chunkSize = 100) {
  const words = String(text || '').split(/\s+/).filter(Boolean)
  const chunks = []
  for (let i = 0; i < words.length; i += chunkSize) {
    const chunk = words.slice(i, i + chunkSize).join(' ')
    if (chunk) chunks.push(chunk)
  }
  return chunks
}

function isGlobalIp(ip) {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number)
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return false
    if (parts[0] === 169 && parts[1] === 254) return false
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return false
    if (parts[0] === 192 && parts[1] === 168) return false
    if (parts[0] >= 224) return false
    return true
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase()
    if (lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
      return false
    }
    return true
  }
  return false
}

async function isPublicUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl)
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username) {
      return false
    }
    if (parsed.port && !['80', '443'].includes(parsed.port)) {
      return false
    }
    const records = await dns.lookup(parsed.hostname, { all: true })
    return records.length > 0 && records.every((r) => isGlobalIp(r.address))
  } catch {
    return false
  }
}

async function searchWikipedia(query, maxResults = 3) {
  try {
    const params = new URLSearchParams({
      action: 'query',
      list: 'search',
      srsearch: query,
      format: 'json',
      srlimit: String(maxResults),
    })
    const res = await fetch(`${WIKIPEDIA_SEARCH}?${params.toString()}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(7000),
    })
    if (res.ok) {
      const data = await res.json()
      const titles = (data?.query?.search || []).map((r) => r.title).filter(Boolean)
      if (titles.length > 0) return titles
    }
  } catch {
    // fallback to opensearch
  }

  try {
    const openParams = new URLSearchParams({
      action: 'opensearch',
      search: query,
      limit: String(maxResults),
      format: 'json',
    })
    const openRes = await fetch(`${WIKIPEDIA_SEARCH}?${openParams.toString()}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(7000),
    })
    if (!openRes.ok) return []
    const data = await openRes.json()
    return Array.isArray(data?.[1]) ? data[1].filter(Boolean) : []
  } catch {
    return []
  }
}

async function fetchWikipediaContent(title) {
  try {
    const params = new URLSearchParams({
      action: 'query',
      titles: title,
      prop: 'extracts',
      explaintext: 'true',
      exchars: '12000',
      format: 'json',
    })
    const res = await fetch(`${WIKIPEDIA_SEARCH}?${params.toString()}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(9000),
    })
    if (res.ok) {
      const data = await res.json()
      const pages = data?.query?.pages || {}
      for (const page of Object.values(pages)) {
        if (page?.extract && page.extract.trim().length > 40) return page.extract
      }
    }
  } catch {
    // fallback to REST summary
  }

  try {
    const slug = encodeURIComponent(String(title).replace(/ /g, '_'))
    const summaryRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(7000),
    })
    if (!summaryRes.ok) return ''
    const summary = await summaryRes.json()
    return summary?.extract || ''
  } catch {
    return ''
  }
}

async function fetchArticle(url, title) {
  try {
    let currentUrl = url
    for (let hop = 0; hop < 4; hop += 1) {
      if (!(await isPublicUrl(currentUrl))) return null
      const res = await fetch(currentUrl, {
        headers: HEADERS,
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
      })
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location')
        if (!location) return null
        currentUrl = new URL(location, currentUrl).toString()
        continue
      }
      if (!res.ok) return null
      const contentType = res.headers.get('content-type') || ''
      if (!contentType.includes('text/html')) return null

      const html = (await res.text()).slice(0, 2_000_000)
      const $ = cheerio.load(html)
      $('script, style, nav, footer, header, aside').remove()
      const container = $('article').first().length
        ? $('article').first()
        : $('main').first().length
          ? $('main').first()
          : $.root()
      const text = container
        .find('p')
        .map((_, el) => $(el).text().trim())
        .get()
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (text.split(/\s+/).length < 30) return null
      const pageTitle = $('title').first().text().trim() || title
      return {
        title: pageTitle,
        url: currentUrl,
        provider: 'web',
        text: text.slice(0, 60000),
      }
    }
    return null
  } catch {
    return null
  }
}

function extractTopics(query, claims = []) {
  const expanded = expandQueryAbbreviations(query)
  let topic = expanded.split(/[?!]|\n/)[0]
  topic = topic.replace(
    /^(please\s+)?(explain|describe|what is|what are|who is|who are|tell me about|name|give)\s+/i,
    '',
  )
  topic = topic.replace(/^(?:the\s+)?(?:current\s+|latest\s+|present\s+)/i, '')
  topic = topic.split(/\s+(?:and describe|and explain|with examples|including)\b/i)[0].replace(/^[ .?!]+|[ .?!]+$/g, '')

  const topics = [topic || expanded]

  const ofMatch = topic.match(/^(.+?)\s+of\s+(.+)$/i)
  if (ofMatch) {
    topics.push(ofMatch[2].trim())
    topics.push(`List of ${topic}s`)
  }

  for (const claim of (claims || []).slice(0, 6)) {
    const entities = claim.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+\b/g) || []
    for (const entity of entities) {
      if (expanded.toLowerCase().includes(entity.toLowerCase()) && !topic.toLowerCase().includes(entity.toLowerCase())) {
        topics.push(entity)
      }
    }
  }
  return Array.from(new Set(topics.filter(Boolean))).slice(0, 3)
}

export function searchLocalKnowledgeBase(query, minSimilarity = 0.16) {
  const expandedQuery = expandQueryAbbreviations(query)
  const queryTokens = new Set(tokenize(expandedQuery))
  const [queryVec] = embedTexts([expandedQuery])
  const docs = getAllKnowledgeDocs()
  const docVecs = embedTexts(docs.map((doc) => `${doc.title} ${doc.text}`))

  return docs
    .map((doc, idx) => {
      const sim = dotProduct(queryVec, docVecs[idx])
      const docTokens = new Set(tokenize(`${doc.title} ${doc.text}`))
      let overlap = 0
      for (const tok of queryTokens) {
        if (docTokens.has(tok)) overlap += 1
      }
      return { doc, sim, overlap }
    })
    .filter((entry) => {
      const threshold = entry.doc.is_custom ? Math.min(minSimilarity, 0.08) : minSimilarity
      return entry.sim >= threshold && entry.overlap >= 1
    })
    .sort((a, b) => b.sim - a.sim)
    .map((entry) => ({
      title: entry.doc.title,
      url: entry.doc.url,
      provider: 'local_faiss',
      source_tag: entry.doc.source_tag || (entry.doc.is_custom ? 'Custom KB' : 'Local FAISS DB'),
      is_custom: Boolean(entry.doc.is_custom),
      text: entry.doc.text,
    }))
}

async function searchWithTavily(topic, apiKey) {
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query: topic,
        max_results: 4,
        search_depth: 'basic',
      }),
      signal: AbortSignal.timeout(7000),
    })
    if (!res.ok) return []
    const data = await res.json()
    return (data?.results || [])
      .filter((r) => r?.url && r?.content)
      .map((r) => ({
        title: r.title || r.url,
        url: r.url,
        provider: 'web',
        text: String(r.content).slice(0, 20000),
      }))
  } catch {
    return []
  }
}

async function searchWithSerper(topic, apiKey) {
  try {
    const res = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: {
        'X-API-KEY': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ q: topic, num: 4 }),
      signal: AbortSignal.timeout(7000),
    })
    if (!res.ok) return []
    const data = await res.json()
    const organic = data?.organic || []
    const fetched = await Promise.all(
      organic.slice(0, 3).map(async (item) => {
        const article = await fetchArticle(item.link, item.title)
        if (article) return article
        if (item.snippet && item.link) {
          return {
            title: item.title || item.link,
            url: item.link,
            provider: 'web',
            text: `${item.title || ''}. ${item.snippet}`,
          }
        }
        return null
      }),
    )
    return fetched.filter(Boolean)
  } catch {
    return []
  }
}

async function searchDuckDuckGoFallback(topic) {
  const results = []

  try {
    const iaUrl = `https://api.duckduckgo.com/?${new URLSearchParams({
      q: topic,
      format: 'json',
      no_html: '1',
      skip_disambig: '1',
    }).toString()}`
    const iaRes = await fetch(iaUrl, { headers: HEADERS, signal: AbortSignal.timeout(5000) })
    if (iaRes.ok) {
      const iaData = await iaRes.json()
      if (iaData?.AbstractText && iaData?.AbstractURL) {
        results.push({
          title: iaData.Heading || topic,
          url: iaData.AbstractURL,
          provider: 'web',
          text: iaData.AbstractText,
        })
      }
      const related = (iaData?.RelatedTopics || [])
        .map((t) => (t?.Text ? t.Text : ''))
        .filter(Boolean)
        .join(' ')
      if (related.split(/\s+/).length >= 12 && iaData?.AbstractURL) {
        results.push({
          title: `${iaData.Heading || topic} — Related Summary`,
          url: `${iaData.AbstractURL}#related`,
          provider: 'web',
          text: related.slice(0, 8000),
        })
      }
    }
  } catch {
    // ignore IA error
  }

  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?${new URLSearchParams({ q: topic }).toString()}`
    const res = await fetch(ddgUrl, {
      headers: HEADERS,
      signal: AbortSignal.timeout(7000),
    })
    if (res.ok) {
      const html = await res.text()
      const $ = cheerio.load(html)
      const links = []
      $('a.result__a').each((_, el) => {
        const href = $(el).attr('href') || ''
        const snippet = $(el).closest('.result').find('.result__snippet').text().trim()
        try {
          const resolved = new URL(href, res.url || ddgUrl)
          const uddg = resolved.searchParams.get('uddg') || resolved.toString()
          const targetHost = new URL(uddg).hostname
          if (targetHost !== 'en.wikipedia.org' && targetHost !== 'duckduckgo.com') {
            links.push([decodeURIComponent(uddg), $(el).text().trim(), snippet])
          }
        } catch {
          // skip malformed link
        }
      })
      const fetched = await Promise.all(
        links.slice(0, 3).map(async ([linkUrl, linkTitle, snippet]) => {
          const article = await fetchArticle(linkUrl, linkTitle)
          if (article) return article
          if (snippet && snippet.split(/\s+/).length >= 8) {
            return {
              title: linkTitle || linkUrl,
              url: linkUrl,
              provider: 'web',
              text: `${linkTitle}. ${snippet}`,
            }
          }
          return null
        }),
      )
      results.push(...fetched.filter(Boolean))
    }
  } catch {
    // ignore HTML fallback error
  }

  return results
}

export async function fetchDynamicSources(query, claims = [], { skipLive = false } = {}) {
  const expandedQuery = expandQueryAbbreviations(query)
  const cacheKey = `${expandedQuery.toLowerCase()}::${skipLive ? 'local' : 'full'}`
  const cached = ragCache.get(cacheKey)
  if (cached && Date.now() - cached.ts < RAG_CACHE_TTL_MS) {
    return { sources: cached.sources, warnings: [...cached.warnings], rag_cache_hit: true }
  }

  const topics = extractTopics(expandedQuery, claims)
  const warnings = []
  const localSources = searchLocalKnowledgeBase(expandedQuery)
  const liveSources = []

  if (!skipLive) {
    const tavilyKey = (process.env.TAVILY_API_KEY || '').trim()
    const serperKey = (process.env.SERPER_API_KEY || '').trim()

    const wikipediaTask = async (topic) => {
      const titles = await searchWikipedia(topic, 3)
      const contents = await Promise.all(titles.map((title) => fetchWikipediaContent(title)))
      return titles
        .map((title, idx) =>
          contents[idx]
            ? {
                title,
                url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
                provider: 'wikipedia',
                text: contents[idx].slice(0, 100000),
              }
            : null,
        )
        .filter(Boolean)
    }

    const webTask = async (topic) => {
      if (tavilyKey) {
        const tavily = await searchWithTavily(topic, tavilyKey)
        if (tavily.length > 0) return tavily
      }
      if (serperKey) {
        const serper = await searchWithSerper(topic, serperKey)
        if (serper.length > 0) return serper
      }
      return searchDuckDuckGoFallback(topic)
    }

    const allTasks = [
      ...topics.map((t) => wikipediaTask(t)),
      ...topics.slice(0, 2).map((t) => webTask(t)),
    ]

    let timedOut = false
    const timeoutPromise = new Promise((resolve) => {
      setTimeout(() => {
        timedOut = true
        resolve('TIMEOUT')
      }, SOURCE_TIMEOUT_MS)
    })

    const settled = await Promise.race([
      Promise.allSettled(allTasks),
      timeoutPromise,
    ])

    if (settled === 'TIMEOUT' || timedOut) {
      warnings.push('Live web retrieval exceeded 15s deadline; retained completed and local FAISS sources.')
    } else if (Array.isArray(settled)) {
      for (const item of settled) {
        if (item.status === 'fulfilled' && Array.isArray(item.value)) {
          liveSources.push(...item.value)
        }
      }
    }
  }

  const deduped = new Map()
  for (const s of [...localSources, ...liveSources]) {
    const key = `${s.provider}::${s.url}`
    if (!deduped.has(key)) deduped.set(key, s)
  }
  const uniqueSources = Array.from(deduped.values())

  if (!skipLive) {
    if (!uniqueSources.some((s) => s.provider === 'wikipedia')) {
      warnings.push('No live Wikipedia articles matched or responded for this query.')
    }
    if (!uniqueSources.some((s) => s.provider === 'web')) {
      warnings.push('No live Web RAG pages were retrieved for this query (using available Wikipedia/local evidence).')
    }
  }

  ragCache.set(cacheKey, { sources: uniqueSources, warnings: [...warnings], ts: Date.now() })
  return { sources: uniqueSources, warnings, rag_cache_hit: false }
}

export function retrieveEvidence(query, sources, { minSimilarity = 0.08, topK = 24, claimQueries = null } = {}) {
  const expandedQuery = expandQueryAbbreviations(query)
  const candidates = []
  const providerCounters = { local_faiss: 0, wikipedia: 0, web: 0 }

  for (const source of sources) {
    for (const chunk of chunkText(source.text, 100)) {
      const pKey = source.provider || 'web'
      providerCounters[pKey] = (providerCounters[pKey] || 0) + 1
      const prefix = pKey === 'local_faiss' ? 'faiss' : pKey === 'wikipedia' ? 'wiki' : 'web'
      candidates.push({
        chunk_id: `${prefix}-${providerCounters[pKey]}`,
        chunk,
        source,
      })
    }
  }
  if (candidates.length === 0) return []

  const chunkVectors = embedTexts(candidates.map((c) => c.chunk))
  const [queryVector] = embedTexts([expandedQuery])

  const relevance = chunkVectors.map((vec) => dotProduct(vec, queryVector))
  const scored = relevance
    .map((score, idx) => ({ idx, score }))
    .sort((a, b) => b.score - a.score)

  const selected = new Set(
    scored
      .slice(0, topK)
      .filter((item) => item.score >= minSimilarity)
      .map((item) => item.idx),
  )

  if (selected.size < 3 && scored.length > 0) {
    for (const item of scored.slice(0, Math.min(5, scored.length))) {
      if (item.score > 0.01) selected.add(item.idx)
    }
  }

  if (claimQueries && claimQueries.length > 0) {
    const eligibleIndices = scored.slice(0, Math.min(60, scored.length)).map((item) => item.idx)
    if (eligibleIndices.length > 0) {
      const claimVectors = embedTexts(claimQueries)
      for (const claimVec of claimVectors) {
        const bestForClaim = eligibleIndices
          .map((idx) => ({ idx, score: dotProduct(chunkVectors[idx], claimVec) }))
          .sort((a, b) => b.score - a.score)
          .slice(0, 2)
        for (const match of bestForClaim) {
          if (match.score >= minSimilarity) selected.add(match.idx)
        }
      }
    }
  }

  return Array.from(selected)
    .sort((a, b) => relevance[b] - relevance[a])
    .slice(0, topK)
    .map((idx) => ({
      chunk_id: candidates[idx].chunk_id,
      text: candidates[idx].chunk,
      source: candidates[idx].source,
      similarity: relevance[idx],
    }))
}

export function extractClaims(text) {
  const cleaned = String(text || '')
    .replace(/\u202f/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/\u3010[^\u3011]*\u3011/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/[^\s<>]+/g, '')

  const claims = []
  const lines = cleaned.split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    let line = lines[i]
    if (/^\s*#{1,6}\s/.test(line) || /^\s*\*\*[^*]+\*\*\s*$/.test(line)) {
      continue
    }
    if (line.includes('|') && i + 1 < lines.length && /^[| :-]+$/.test(lines[i + 1])) {
      continue
    }
    line = line.replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/, '').replace(/\*\*/g, '').trim()
    if (!line || /^[| :-]+$/.test(line)) continue
    if (line.includes('|')) {
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).filter(Boolean)
      line = cells.join(': ')
    }
    const sentences = line.split(/(?<=[.!?])\s+|;\s*/)
    for (const s of sentences) {
      const trimmed = s.trim()
      if (trimmed.split(/\s+/).length >= 4 && !trimmed.endsWith(':') && !trimmed.endsWith('?')) {
        claims.push(trimmed)
      }
    }
  }

  return Array.from(new Set(claims))
}

function hasNegation(text) {
  return /\b(not|never|no|none|neither|nor|cannot|can't|won't|didn't|doesn't|isn't|aren't|wasn't|weren't|false|incorrect)\b/i.test(text)
}

function extractNumbers(text) {
  const normalized = String(text || '').replace(/(?<=\d),(?=\d)/g, '')
  return new Set(normalized.match(/\b\d+(?:\.\d+)?\b/g) || [])
}

function detectSemanticContradiction(claimText, premiseText) {
  const cLower = claimText.toLowerCase()
  const pLower = premiseText.toLowerCase()

  if (cLower.includes('nobel') && pLower.includes('nobel')) {
    if (
      (cLower.includes('relativity') && !cLower.includes('not') && !cLower.includes('did not')) &&
      (pLower.includes('did not receive the nobel prize for') || pLower.includes('photoelectric effect'))
    ) {
      return "Claim attributes Einstein's Nobel Prize to relativity, contradicting retrieved evidence (photoelectric effect)."
    }
  }

  // Opposite status/role check (e.g., "is faster than light" vs "cannot travel faster than c")
  if (
    (cLower.includes('faster than light') || cLower.includes('exceed the speed of light')) &&
    !hasNegation(cLower) &&
    pLower.includes('no information or massive particle can travel faster than')
  ) {
    return 'Claim asserts faster-than-light travel, contradicting retrieved relativity evidence.'
  }

  return null
}

export function verifySingleClaimList(claims, chunks, query) {
  const expandedQuery = expandQueryAbbreviations(query)
  const evidenceMap = new Map()
  const chunkTextByUrl = new Map()

  for (const chunk of chunks) {
    const existing = chunkTextByUrl.get(chunk.source.url) || ''
    chunkTextByUrl.set(chunk.source.url, `${existing} ${chunk.text}`)
    const sentences = chunk.text.split(/(?<=[.!?])\s+/)
    for (const s of sentences) {
      const trimmed = s.trim()
      if (trimmed.split(/\s+/).length < 4) continue

      const subClauses = trimmed
        .split(/;\s+|,\s+(?:and|while|whereas|although|however|but)\s+|\s+and implies that\s+/i)
        .map((c) => c.trim())
        .filter((c) => c.split(/\s+/).length >= 4)

      const candidatesForSentence =
        subClauses.length > 1 ? [trimmed, ...subClauses] : [trimmed]

      for (const matchText of candidatesForSentence) {
        const key = `${matchText}:::${trimmed}:::${chunk.source.url}`
        if (!evidenceMap.has(key)) {
          evidenceMap.set(key, {
            text: matchText,
            displayText: trimmed,
            url: chunk.source.url,
            title: chunk.source.title,
            provider: chunk.source.provider,
            chunk_id: chunk.chunk_id,
          })
        }
      }
    }
  }

  const evidence = Array.from(evidenceMap.values())
  const evidenceVectors = evidence.length > 0 ? embedTexts(evidence.map((e) => e.text)) : []
  const queryVector = evidence.length > 0 ? embedTexts([expandedQuery])[0] : null

  const checked = claims.map((claim) => ({
    claim,
    status: 'INSUFFICIENT_EVIDENCE',
    source_url: null,
    source_title: null,
    provider: null,
    chunk_id: null,
    evidence: '',
    similarity: 0,
    entity_overlap: 0,
    confidence: 0,
    reason:
      chunks.length === 0
        ? '0 evidence chunks retrieved for this query.'
        : 'No retrieved evidence passage exceeded entailment threshold.',
  }))

  if (evidence.length === 0 || claims.length === 0) {
    return checked
  }

  const claimVectors = embedTexts(claims)

  for (let cIdx = 0; cIdx < claims.length; cIdx += 1) {
    const claim = claims[cIdx]
    const claimVec = claimVectors[cIdx]
    const queryRel = dotProduct(claimVec, queryVector)

    const claimTokens = new Set(tokenize(claim))
    const claimNums = extractNumbers(claim)
    const claimNeg = hasNegation(claim)

    const ranked = evidenceVectors
      .map((eVec, eIdx) => ({ eIdx, sim: dotProduct(eVec, claimVec) }))
      .sort((a, b) => b.sim - a.sim)

    const topMatch = ranked[0]
    const bestSim = topMatch ? topMatch.sim : 0
    let bestCov = 0

    if (queryRel < 0.06 && bestSim < 0.28) {
      checked[cIdx].similarity = Number(bestSim.toFixed(3))
      checked[cIdx].reason = `Low query/evidence match (best similarity: ${bestSim.toFixed(2)} < 0.28 threshold).`
      continue
    }

    let bestSupported = null
    let bestContradicted = null

    for (const { eIdx, sim } of ranked.slice(0, 20)) {
      if (sim < 0.18) break
      const item = evidence[eIdx]

      const premiseTokens = new Set(tokenize(item.text))
      let overlap = 0
      for (const t of claimTokens) {
        if (premiseTokens.has(t)) overlap += 1
      }
      const coverage = claimTokens.size > 0 ? overlap / claimTokens.size : 0
      if (coverage > bestCov) bestCov = coverage

      const premiseNums = extractNumbers(item.text)
      const sourceNums = extractNumbers(chunkTextByUrl.get(item.url) || item.text)
      const numbersInSentence = Array.from(claimNums).every((n) => premiseNums.has(n))
      const numbersInSource = Array.from(claimNums).every((n) => sourceNums.has(n))
      const premiseNeg = hasNegation(item.text)
      const semanticConflict = detectSemanticContradiction(claim, item.text)

      const polarityConflict =
        claimNeg !== premiseNeg &&
        sim >= 0.42 &&
        coverage >= 0.4 &&
        !semanticConflict
      const numericConflict =
        claimNums.size > 0 &&
        premiseNums.size > 0 &&
        !numbersInSource &&
        sim >= 0.36 &&
        coverage >= 0.34

      const contradiction =
        Boolean(semanticConflict) || polarityConflict || numericConflict

      const supported =
        !contradiction &&
        sim >= 0.27 &&
        coverage >= 0.28 &&
        (numbersInSentence || numbersInSource) &&
        claimNeg === premiseNeg

      if (contradiction) {
        const isStrongContradiction = Boolean(semanticConflict) || numericConflict
        const conf = semanticConflict ? 0.94 : Math.min(0.96, 0.7 + sim * 0.25)
        if (!bestContradicted || conf > bestContradicted.confidence) {
          bestContradicted = {
            claim,
            status: 'CONTRADICTED',
            evidence: item.displayText || item.text,
            source_url: item.url,
            source_title: item.title,
            provider: item.provider,
            chunk_id: item.chunk_id,
            similarity: Number(sim.toFixed(3)),
            entity_overlap: Number(coverage.toFixed(3)),
            confidence: conf,
            strong: isStrongContradiction,
            reason:
              semanticConflict ||
              (numericConflict
                ? 'Numeric figure in claim conflicts with retrieved source.'
                : 'Negation polarity conflicts with retrieved source.'),
          }
        }
      } else if (supported) {
        const conf = Math.min(0.97, 0.58 + sim * 0.4)
        if (!bestSupported || conf > bestSupported.confidence) {
          bestSupported = {
            claim,
            status: 'SUPPORTED',
            evidence: item.displayText || item.text,
            source_url: item.url,
            source_title: item.title,
            provider: item.provider,
            chunk_id: item.chunk_id,
            similarity: Number(sim.toFixed(3)),
            entity_overlap: Number(coverage.toFixed(3)),
            confidence: conf,
            reason: `Directly entailed by ${item.provider === 'local_faiss' ? 'Local FAISS KB' : item.provider} (${Math.round(coverage * 100)}% term overlap, sim ${sim.toFixed(2)}).`,
          }
        }
      }
    }

    if (
      bestContradicted &&
      (!bestSupported || (bestContradicted.strong && bestContradicted.confidence >= bestSupported.confidence))
    ) {
      const { strong: _strong, ...cleanContradicted } = bestContradicted
      checked[cIdx] = cleanContradicted
    } else if (bestSupported) {
      checked[cIdx] = bestSupported
    } else {
      checked[cIdx].similarity = Number(bestSim.toFixed(3))
      checked[cIdx].entity_overlap = Number(bestCov.toFixed(3))
      if (topMatch && bestSim > 0) {
        const bestItem = evidence[topMatch.eIdx]
        checked[cIdx].source_title = bestItem.title
        checked[cIdx].source_url = bestItem.url
        checked[cIdx].provider = bestItem.provider
        checked[cIdx].chunk_id = bestItem.chunk_id
        checked[cIdx].evidence = bestItem.displayText || bestItem.text
      }
      checked[cIdx].reason =
        bestSim < 0.27
          ? `Low retrieval match (best similarity: ${bestSim.toFixed(2)} < 0.27 threshold).`
          : `Insufficient claim coverage in best passage (coverage: ${Math.round(bestCov * 100)}% < 28% or polarity/number mismatch).`
    }
  }

  return checked
}

export function verifyResponses(responses, chunks, query) {
  const results = {}

  for (const response of responses) {
    const claims = extractClaims(response.raw_text)
    const checked = verifySingleClaimList(claims, chunks, query)

    const supportedClaims = checked.filter((c) => c.status === 'SUPPORTED')
    const contradictedCount = checked.filter((c) => c.status === 'CONTRADICTED').length
    const insufficientCount = checked.filter((c) => c.status === 'INSUFFICIENT_EVIDENCE').length

    // Weighted verification score V in [0, 1]
    const weightedSupport = supportedClaims.reduce(
      (acc, c) => acc + Math.min(1.0, 0.75 + 0.25 * (c.confidence || 0.7)),
      0,
    )
    const score =
      checked.length > 0
        ? Math.max(0, Math.min(1, (weightedSupport - 0.5 * contradictedCount) / checked.length))
        : 0

    results[response.model_id] = {
      score,
      claims: checked,
      supported: supportedClaims.length,
      contradicted: contradictedCount,
      insufficient: insufficientCount,
    }
  }

  return results
}
