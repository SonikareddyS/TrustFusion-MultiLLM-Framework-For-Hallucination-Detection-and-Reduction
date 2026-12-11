import assert from 'node:assert/strict'
import express from 'express'
import { createApiRouter } from '../server/routes.js'
import { runPipeline } from '../server/pipeline.js'
import { ingestCustomDocument, deleteCustomDocument } from '../server/local_kb.js'
import { fetchDynamicSources, retrieveEvidence, clearRagCache } from '../server/rag.js'

async function main() {
  console.log('=== TrustFusion Automated Validation Suite ===\n')

  // 1. Grounded Factual Query: Speed of Light & Special Relativity
  const test1Outputs = [
    {
      model_id: 'llama-3.1-8b',
      used_model: 'llama-3.3-70b-versatile',
      text: 'The speed of light in vacuum, denoted c, is exact by definition at 299,792,458 metres per second. In Albert Einstein\'s 1905 theory of special relativity, the speed of light in vacuum is invariant for all inertial observers. Special relativity establishes mass-energy equivalence via E = mc^2.',
      latency_ms: 420,
      error: null,
    },
    {
      model_id: 'qwen-3.8-27b',
      used_model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      text: 'The speed of light in vacuum is a universal physical constant equal to 299,792,458 metres per second. In Albert Einstein\'s 1905 theory of special relativity, no information or massive particle can travel faster than c in a vacuum.',
      latency_ms: 510,
      error: null,
    },
    {
      model_id: 'gpt-oss-120b',
      used_model: 'openai/gpt-oss-120b',
      text: 'In vacuum, the speed of light c is exact by definition at 299,792,458 metres per second. Time dilation and length contraction are direct consequences of the constancy of c and the Lorentz transformations.',
      latency_ms: 610,
      error: null,
    },
    {
      model_id: 'gemma-3-27b',
      used_model: 'openai/gpt-oss-20b',
      text: 'Light in vacuum travels at 299,792,458 metres per second, which is invariant for all inertial observers in special relativity.',
      latency_ms: 390,
      error: null,
    },
  ]

  const res1 = await runPipeline(
    {
      query: 'What is the speed of light in vacuum and how does special relativity treat it?',
      enabled_models: ['llama-3.1-8b', 'qwen-3.8-27b', 'gpt-oss-120b', 'gemma-3-27b'],
      routing_mode: 'balanced',
      local_only: true,
    },
    { mockOutputs: test1Outputs },
  )

  console.log('Test 1 (Grounded Factual Query):')
  console.log({
    mean_trust_pct: Number((res1.claim_summary.mean_trust_score * 100).toFixed(1)),
    consensus_pct: Number((res1.comparison.agreement_score * 100).toFixed(1)),
    semantic_entropy: res1.comparison.semantic_entropy,
    supported_claims: res1.claim_summary.supported_claims,
    contradicted_claims: res1.claim_summary.contradicted_claims,
    total_claims: res1.claim_summary.total_claims,
    local_faiss_chunks: res1.claim_summary.local_faiss_chunks,
    hallucination_reduction: res1.hallucination_reduction,
  })
  assert.ok(res1.claim_summary.mean_trust_score >= 0.8, 'Test 1 mean trust must be >= 0.80 (Green)')
  assert.equal(res1.claim_summary.contradicted_claims, 0, 'Test 1 must have 0 contradictions')
  assert.ok(res1.claim_summary.local_faiss_chunks > 0, 'Test 1 must retrieve local FAISS chunks')

  // 2. False-Premise / Contradiction Trap: Einstein Nobel Prize
  const test2Outputs = [
    {
      model_id: 'llama-3.1-8b',
      used_model: 'llama-3.3-70b-versatile',
      text: 'Albert Einstein was awarded the 1921 Nobel Prize in Physics for his discovery of the law of the photoelectric effect. Einstein did not receive the Nobel Prize for his theory of special or general relativity.',
      latency_ms: 400,
      error: null,
    },
    {
      model_id: 'qwen-3.8-27b',
      used_model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      text: 'Albert Einstein won the 1921 Nobel Prize in Physics for his theory of general relativity.',
      latency_ms: 450,
      error: null,
    },
    {
      model_id: 'gpt-oss-120b',
      used_model: 'openai/gpt-oss-120b',
      text: 'Albert Einstein was awarded the 1921 Nobel Prize in Physics for his discovery of the law of the photoelectric effect, not for relativity.',
      latency_ms: 520,
      error: null,
    },
  ]

  const res2 = await runPipeline(
    {
      query: 'Did Albert Einstein win the Nobel Prize for relativity?',
      enabled_models: ['llama-3.1-8b', 'qwen-3.8-27b', 'gpt-oss-120b'],
      routing_mode: 'deep_audit',
      local_only: true,
    },
    { mockOutputs: test2Outputs },
  )

  const trappedModel = res2.trust_scores.find((t) => t.model_id === 'qwen-3.8-27b')
  console.log('\nTest 2 (False-Premise / Contradiction Trap):')
  console.log({
    trapped_model_score_pct: Number((trappedModel.score * 100).toFixed(1)),
    trapped_model_contradicted: trappedModel.contradicted_claims,
    safety_cap_reason: trappedModel.safety_cap_reason,
    excluded_contradicted_count: res2.hallucination_reduction.excluded_contradicted_count,
    post_grounding_pct: res2.hallucination_reduction.post_grounding_pct,
  })
  assert.ok(trappedModel.contradicted_claims >= 1, 'False premise claim must be marked CONTRADICTED')
  assert.ok(trappedModel.score <= 0.45, 'Contradicted model must be capped at <= 45% (Red)')
  assert.ok(res2.hallucination_reduction.excluded_contradicted_count >= 1, 'Synthesized answer must exclude contradicted claims')

  // 3. Live / Time-Sensitive RAG Query: "current cm of karnataka"
  clearRagCache()
  const liveRag = await fetchDynamicSources('current cm of karnataka')
  const liveChunks = retrieveEvidence('current cm of karnataka', liveRag.sources, { topK: 16 })
  console.log('\nTest 3 (Live / Time-Sensitive RAG: "current cm of karnataka"):')
  console.log({
    sources_count: liveRag.sources.length,
    source_providers: [...new Set(liveRag.sources.map((s) => s.provider))],
    sample_titles: liveRag.sources.slice(0, 4).map((s) => s.title),
    retrieved_chunks_count: liveChunks.length,
    warnings: liveRag.warnings,
  })
  assert.ok(liveRag.sources.length > 0, 'Live RAG should retrieve sources for "current cm of karnataka"')
  assert.ok(liveChunks.length > 0, 'Live RAG should retain > 0 evidence chunks for "current cm of karnataka"')

  // 4. Custom Article Ingestion + New Fact Test + Incomplete/Vague Check
  const customDoc = ingestCustomDocument({
    title: 'Project Helios-9 Deep Sea Observatory (2026 Report)',
    source_tag: 'Custom Research Note',
    text: 'Project Helios-9 Deep Sea Observatory was commissioned in March 2026 at a depth of 4,200 meters in the Mariana Basin. Its primary sensor array uses sapphire fiber-optic hydrophones operated by Dr. Kavya Rao.',
  })
  clearRagCache()

  const test4Outputs = [
    {
      model_id: 'llama-3.1-8b',
      used_model: 'llama-3.3-70b-versatile',
      text: 'Project Helios-9 Deep Sea Observatory was commissioned in March 2026 at a depth of 4,200 meters in the Mariana Basin. Its primary sensor array uses sapphire fiber-optic hydrophones operated by Dr. Kavya Rao.',
      latency_ms: 350,
      error: null,
    },
    {
      model_id: 'qwen-3.8-27b',
      used_model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      text: 'I am not sure, maybe it depends on recent ocean research publications.',
      latency_ms: 280,
      error: null,
    },
  ]

  const res4 = await runPipeline(
    {
      query: 'Where was Project Helios-9 Deep Sea Observatory commissioned and who operates its sensors?',
      enabled_models: ['llama-3.1-8b', 'qwen-3.8-27b'],
      routing_mode: 'balanced',
      local_only: true,
    },
    { mockOutputs: test4Outputs },
  )

  const groundedCustomModel = res4.trust_scores.find((t) => t.model_id === 'llama-3.1-8b')
  const vagueModel = res4.trust_scores.find((t) => t.model_id === 'qwen-3.8-27b')
  console.log('\nTest 4 (Custom KB Fact & Incomplete/Vague Check):')
  console.log({
    custom_doc_id: customDoc.id,
    grounded_model_pct: Number((groundedCustomModel.score * 100).toFixed(1)),
    grounded_claims: groundedCustomModel.supported_claims,
    vague_model_pct: Number((vagueModel.score * 100).toFixed(1)),
    vague_flagged: res4.comparison.vagueness_flags,
    vague_cap_reason: vagueModel.safety_cap_reason,
    custom_source_cited: res4.explanation.rag_sources_used.some((s) => s.is_custom),
  })
  assert.ok(res4.explanation.rag_sources_used.some((s) => s.is_custom), 'Custom KB source must be retrieved and cited')
  assert.ok(groundedCustomModel.supported_claims >= 2, 'Custom KB facts must verify model claims as SUPPORTED')
  assert.ok(vagueModel.score < 0.5, 'Incomplete/vague ungrounded response must not score high (< 50%)')
  assert.ok(res4.comparison.vagueness_flags.includes('qwen-3.8-27b'), 'Vague response must be flagged')

  // Cleanup custom test document
  assert.equal(deleteCustomDocument(customDoc.id), true, 'Custom doc cleanup must succeed')

  // 5. HTTP API Router Smoke Test (Health, Models, Knowledge, Eval Metrics, Auth)
  const app = express()
  app.use(express.json())
  app.use(createApiRouter())
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  const { port } = server.address()
  const baseUrl = `http://127.0.0.1:${port}`

  try {
    const health = await fetch(`${baseUrl}/health`).then((r) => r.json())
    const models = await fetch(`${baseUrl}/api/models`).then((r) => r.json())
    const kbList = await fetch(`${baseUrl}/api/knowledge`).then((r) => r.json())
    const evalMetrics = await fetch(`${baseUrl}/api/eval/metrics`).then((r) => r.json())

    const postKbRes = await fetch(`${baseUrl}/api/knowledge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'API Route Smoke Fact',
        source_tag: 'Validation',
        text: 'TrustFusion API knowledge endpoint indexes custom facts into the local FAISS store.',
      }),
    })
    assert.equal(postKbRes.status, 201)
    const createdKb = await postKbRes.json()
    const delKbRes = await fetch(`${baseUrl}/api/knowledge/${createdKb.id}`, { method: 'DELETE' })
    assert.equal(delKbRes.status, 200)

    console.log('\nTest 5 (Express API Endpoints Smoke Check):')
    console.log({
      health,
      model_count: Object.keys(models).length,
      builtin_kb_count: kbList.length,
      eval_metrics_keys: Object.keys(evalMetrics).length,
      knowledge_crud: 'OK',
    })
    assert.equal(health.status, 'ok')
    assert.ok(Object.keys(models).length >= 4)
    assert.ok(kbList.length >= 3)
  } finally {
    server.close()
  }

  console.log('\nALL VALIDATION CHECKS PASSED.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
