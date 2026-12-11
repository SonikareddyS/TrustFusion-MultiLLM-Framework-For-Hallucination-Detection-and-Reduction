import { useState, useEffect } from 'react'
import axios from 'axios'
import { getAuthHeaders, API_BASE } from '../hooks/useQuery'

const MODEL_LABELS = {
  'gpt-oss-120b': 'GPT OSS 120B',
  'qwen-3.8-27b': 'LLaMA 4 Scout 17B',
  'llama-3.3-70b': 'LLaMA 3.3 70B',
  'llama-3.1-8b': 'LLaMA 3.3 70B',
  'llama-4-scout': 'LLaMA 4 Scout',
  'gemma-3-27b': 'GPT OSS 20B',
  'mistral-large': 'Mistral Large',
}

const MODEL_COLORS = {
  'gpt-oss-120b': '#10a37f',
  'qwen-3.8-27b': '#4285f4',
  'llama-3.3-70b': '#10a37f',
  'llama-3.1-8b': '#cc785c',
  'llama-4-scout': '#4285f4',
  'gemma-3-27b': '#7c3aed',
  'mistral-large': '#ff7000',
}

export default function Evaluation({ onBack }) {
  const [metrics, setMetrics] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchMetrics = async () => {
      try {
        const res = await axios.get(`${API_BASE}/api/eval/metrics`, {
          headers: getAuthHeaders(),
        })
        setMetrics(res.data)
      } catch (err) {
        console.error('Failed to fetch metrics', err)
      } finally {
        setLoading(false)
      }
    }
    fetchMetrics()
  }, [])

  const getColor = (value, threshold1 = 70, threshold2 = 40) => {
    if (value >= threshold1) return '#4ade80'
    if (value >= threshold2) return '#fb923c'
    return '#f87171'
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <p className="text-gray-400">Loading evaluation metrics...</p>
      </div>
    )
  }

  const totalQueries = metrics?.total_queries || 0
  const ragCount = metrics?.rag_triggered_count || 0
  const flaggedCount = metrics?.hallucination_flagged_count || 0
  const claims = metrics?.claim_breakdown || {
    total_claims: 0,
    supported_claims: 0,
    contradicted_claims: 0,
    insufficient_evidence_claims: 0,
  }
  const totalClaims = claims.total_claims || 0
  const supportedPct = totalClaims > 0 ? Math.round((claims.supported_claims / totalClaims) * 100) : 0
  const contradictedPct = totalClaims > 0 ? Math.round((claims.contradicted_claims / totalClaims) * 100) : 0
  const insufficientPct = totalClaims > 0 ? Math.round((claims.insufficient_evidence_claims / totalClaims) * 100) : 0

  return (
    <div className="min-h-screen bg-gray-950 text-white">
      {/* Header */}
      <div className="border-b border-gray-800 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onBack}
            className="text-gray-400 hover:text-white text-sm flex items-center gap-2"
          >
            ← Back to Dashboard
          </button>
          <div>
            <h1 className="text-xl font-bold text-white">
              System Evaluation & Analytics
            </h1>
            <p className="text-xs text-gray-500">
              Evidence-backed performance analysis with exact raw counts (k / n)
            </p>
          </div>
        </div>
        <span className="text-xs px-3 py-1 rounded-full bg-gray-900 border border-gray-700 text-gray-300">
          Sample size: n = {totalQueries} {totalQueries === 1 ? 'query' : 'queries'} • {totalClaims} claims
        </span>
      </div>

      <div className="p-6 space-y-6 max-w-6xl mx-auto">
        {/* Small-sample notice */}
        {(metrics?.low_sample_warning || totalQueries < 5) && (
          <div className="p-4 rounded-xl bg-amber-950/70 border border-amber-700 text-amber-200 text-xs">
            <strong>Low sample size (n = {totalQueries} &lt; 5):</strong> Aggregate percentages are preliminary and shown alongside raw counts (<em>k / n</em>) to avoid over-interpreting small-sample rates.
          </div>
        )}

        {/* Top stats cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
          <div className="bg-gray-900 rounded-xl p-5 border border-gray-800">
            <p className="text-xs text-gray-400 mb-2">Total Queries</p>
            <p className="text-3xl font-bold text-white">{totalQueries}</p>
            <p className="text-[11px] text-gray-500 mt-1">n = {totalQueries} evaluated</p>
          </div>

          <div className="bg-gray-900 rounded-xl p-5 border border-gray-800">
            <p className="text-xs text-gray-400 mb-2">Avg Consensus</p>
            <p
              className="text-3xl font-bold"
              style={{ color: getColor(metrics?.avg_agreement || 0) }}
            >
              {totalQueries > 0 ? `${metrics?.avg_agreement || 0}%` : '--'}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">Inter-model agreement</p>
          </div>

          <div className="bg-gray-900 rounded-xl p-5 border border-gray-800">
            <p className="text-xs text-gray-400 mb-2">Factual Grounding</p>
            <p className="text-3xl font-bold text-emerald-400">
              {metrics?.avg_factual_grounding !== null && metrics?.avg_factual_grounding !== undefined
                ? `${metrics.avg_factual_grounding}%`
                : '--'}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">
              {claims.supported_claims} / {totalClaims} claims supported
            </p>
          </div>

          <div className="bg-gray-900 rounded-xl p-5 border border-gray-800">
            <p className="text-xs text-gray-400 mb-2">RAG Trigger Rate</p>
            <p className="text-3xl font-bold text-amber-400">
              {totalQueries > 0 ? `${metrics?.rag_trigger_rate || 0}%` : '--'}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">
              {ragCount} / {totalQueries} queries grounded
            </p>
          </div>

          <div className="bg-gray-900 rounded-xl p-5 border border-gray-800">
            <p className="text-xs text-gray-400 mb-2">Evidence-Flagged Rate</p>
            <p className="text-3xl font-bold text-red-400">
              {totalQueries > 0 ? `${metrics?.hallucination_rate || 0}%` : '--'}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">
              {flaggedCount} / {totalQueries} queries flagged
            </p>
          </div>

          <div className="bg-gray-900 rounded-xl p-5 border border-gray-800">
            <p className="text-xs text-gray-400 mb-2">Active Models</p>
            <p className="text-3xl font-bold text-blue-400">
              {metrics?.active_models_count || 0}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">
              Avg latency: {Math.round(metrics?.avg_latency_ms || 0)}ms
            </p>
          </div>
        </div>

        {/* Model Mean Trust Scores */}
        <div className="bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">Model Mean Trust Scores</h2>
              <p className="text-xs text-gray-500">
                Computed solely from successfully executed runs; provider/API errors are reported separately.
              </p>
            </div>
            <span className="text-xs text-gray-400">
              {metrics?.model_performance?.length || 0} active model(s)
            </span>
          </div>

          <div className="space-y-4">
            {metrics?.model_performance?.length > 0 ? (
              metrics.model_performance.map((model, i) => (
                <div key={i} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-gray-200">
                        {MODEL_LABELS[model.model_id] || model.model_id}
                      </span>
                      <span className="text-[11px] text-gray-400">
                        ({model.query_count} {model.query_count === 1 ? 'run' : 'runs'} • {model.avg_latency_ms}ms avg)
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span className="text-blue-400">Consensus: {model.avg_consensus}%</span>
                      <span className="text-emerald-400">Grounding: {model.avg_grounding}%</span>
                      <span className="text-gray-400">
                        {model.supported_claims}/{model.supported_claims + model.contradicted_claims + model.insufficient_evidence_claims} claims
                      </span>
                      <span
                        className="text-sm font-bold"
                        style={{ color: MODEL_COLORS[model.model_id] || '#6b7280' }}
                      >
                        {model.avg_trust}%
                      </span>
                    </div>
                  </div>
                  <div className="w-full bg-gray-800 rounded-full h-2">
                    <div
                      className="h-2 rounded-full transition-all"
                      style={{
                        width: `${model.avg_trust}%`,
                        backgroundColor: MODEL_COLORS[model.model_id] || '#6b7280',
                      }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="text-gray-500 text-sm">
                No executed model runs recorded yet. Submit a query in the dashboard first.
              </p>
            )}
          </div>

          {metrics?.model_errors?.length > 0 && (
            <div className="p-3 rounded-lg bg-gray-950 border border-gray-800 text-xs text-gray-400">
              <strong className="text-gray-300">Provider Errors Excluded from Trust Averages:</strong>{' '}
              {metrics.model_errors
                .map((e) => `${MODEL_LABELS[e.model_id] || e.model_id} (${e.error_count} failed)`)
                .join(', ')}
            </div>
          )}
        </div>

        {/* RAG Dynamic Retrieval Ratio & Claim Verification Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-4">
            <h2 className="text-sm font-bold text-white">RAG Dynamic Retrieval Ratio</h2>
            <div className="space-y-3">
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-400">Queries with retrieved evidence (FAISS / RAG)</span>
                <span className="font-bold text-amber-400">
                  {metrics?.rag_trigger_rate || 0}% ({ragCount} / {totalQueries})
                </span>
              </div>
              <div className="w-full bg-gray-800 rounded-full h-2">
                <div
                  className="h-2 rounded-full bg-amber-500"
                  style={{ width: `${metrics?.rag_trigger_rate || 0}%` }}
                />
              </div>

              <div className="flex justify-between items-center text-xs pt-2">
                <span className="text-gray-400">Local FAISS KB used</span>
                <span className="font-bold text-emerald-400">
                  {metrics?.local_faiss_count || 0} / {totalQueries} queries
                </span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-400">Live Wikipedia / Web RAG used</span>
                <span className="font-bold text-blue-400">
                  {metrics?.live_rag_count || 0} / {totalQueries} queries
                </span>
              </div>
            </div>
          </div>

          <div className="bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-4">
            <h2 className="text-sm font-bold text-white">Claim Verification Breakdown</h2>
            <div className="space-y-3">
              <div>
                <div className="flex justify-between items-center text-xs mb-1">
                  <span className="text-gray-400">SUPPORTED (Entailed by retrieved passage)</span>
                  <span className="font-bold text-emerald-400">
                    {supportedPct}% ({claims.supported_claims} / {totalClaims})
                  </span>
                </div>
                <div className="w-full bg-gray-800 rounded-full h-2">
                  <div className="h-2 rounded-full bg-emerald-500" style={{ width: `${supportedPct}%` }} />
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center text-xs mb-1">
                  <span className="text-gray-400">CONTRADICTED (Conflicts with evidence)</span>
                  <span className="font-bold text-red-400">
                    {contradictedPct}% ({claims.contradicted_claims} / {totalClaims})
                  </span>
                </div>
                <div className="w-full bg-gray-800 rounded-full h-2">
                  <div className="h-2 rounded-full bg-red-500" style={{ width: `${contradictedPct}%` }} />
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center text-xs mb-1">
                  <span className="text-gray-400">INSUFFICIENT_EVIDENCE (Low retrieval/coverage)</span>
                  <span className="font-bold text-amber-400">
                    {insufficientPct}% ({claims.insufficient_evidence_claims} / {totalClaims})
                  </span>
                </div>
                <div className="w-full bg-gray-800 rounded-full h-2">
                  <div className="h-2 rounded-full bg-amber-500" style={{ width: `${insufficientPct}%` }} />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Consensus vs Grounding Recent Trend */}
        <div className="bg-gray-900 rounded-xl p-6 border border-gray-800">
          <h2 className="text-sm font-bold text-white mb-4">
            Recent Query Trend (Consensus vs. Factual Grounding)
          </h2>
          {metrics?.recent_trend?.length > 0 ? (
            <div className="space-y-2">
              {metrics.recent_trend.map((item, i) => (
                <div
                  key={i}
                  className="p-3 rounded-lg bg-gray-950 border border-gray-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-gray-200 font-medium truncate">{item.query}</p>
                    <p className="text-gray-500">{item.date}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="text-blue-400 font-semibold">Consensus: {item.agreement}%</span>
                    <span className="text-emerald-400 font-semibold">
                      Grounding: {item.grounding !== null ? `${item.grounding}%` : 'N/A'} ({item.supported_claims}/{item.total_claims})
                    </span>
                    <span className="text-gray-400">Flagged models: {item.hallucinations}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-500 text-sm">No trend data yet.</p>
          )}
        </div>
      </div>
    </div>
  )
}