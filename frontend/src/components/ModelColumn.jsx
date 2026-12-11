import { useState } from 'react'
import Markdown from './Markdown'

const LABEL_STYLES = {
  reliable: {
    bg: 'bg-emerald-50',
    text: 'text-emerald-700',
    border: 'border-emerald-300',
    bar: '#059669',
    title: 'Reliable',
  },
  suspicious: {
    bg: 'bg-amber-50',
    text: 'text-amber-700',
    border: 'border-amber-300',
    bar: '#d97706',
    title: 'Insufficient evidence',
  },
  hallucinated: {
    bg: 'bg-red-50',
    text: 'text-red-700',
    border: 'border-red-300',
    bar: '#dc2626',
    title: 'Hallucinated / Contradicted',
  },
  provider_error: {
    bg: 'bg-slate-100',
    text: 'text-slate-600',
    border: 'border-slate-300',
    bar: '#94a3b8',
    title: 'Provider unavailable',
  },
}

const CLAIM_BADGE = {
  SUPPORTED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  CONTRADICTED: 'bg-red-100 text-red-800 border-red-200',
  INSUFFICIENT_EVIDENCE: 'bg-amber-100 text-amber-800 border-amber-200',
}

export default function ModelColumn({ response, trust, onInspectEvidence }) {
  const [expanded, setExpanded] = useState(false)
  const isError = Boolean(response.error) || trust?.executed === false
  const hasContradiction = (trust?.contradicted_claims ?? 0) > 0
  const score = trust?.score ?? 0

  const label = isError
    ? 'provider_error'
    : hasContradiction || score < 0.5
      ? 'hallucinated'
      : score >= 0.8
        ? 'reliable'
        : 'suspicious'

  const style = LABEL_STYLES[label]
  const totalClaims = trust?.claims?.length ?? 0
  const supported = trust?.supported_claims ?? 0
  const contradicted = trust?.contradicted_claims ?? 0
  const insufficient = trust?.insufficient_evidence_claims ?? trust?.unverified_claims ?? 0

  const rawText = response.raw_text || response.normalized_text || 'No response'
  const isLong = rawText.length > 260

  const breakdown = [
    ['Consensus', trust?.consensus_component ?? trust?.agreement_component ?? 0, '#2563eb'],
    ['RAG verification', trust?.rag_component ?? 0, '#059669'],
    ['Semantic similarity', trust?.similarity_component ?? 0, '#64748b'],
  ]

  return (
    <div
      className={`bg-white rounded-xl border ${style.border} shadow-sm overflow-hidden flex flex-col min-w-0 tf-card-3d`}
      style={{ borderTopWidth: '3px', borderTopColor: style.bar }}
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-100 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-sm text-slate-900 truncate">{response.display_name}</p>
          <p className="text-[11px] text-slate-500">{Math.round(response.latency_ms)} ms</p>
        </div>
        <div className="text-right shrink-0">
          <p className={`text-base font-bold leading-tight ${style.text}`}>
            {isError ? 'N/A' : `${(score * 100).toFixed(1)}%`}
          </p>
          <p className="text-[10px] text-slate-400">TrustFusion</p>
        </div>
      </div>

      {/* Status Badge & Model Pill */}
      <div className="px-4 pt-3 pb-1 flex flex-wrap items-center justify-between gap-2">
        <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${style.bg} ${style.text} ${style.border}`}>
          {style.title}
        </span>
        {response.resolved_model && !isError && (
          <span className="text-[10px] font-mono text-slate-400 truncate max-w-[140px]" title={response.resolved_model}>
            {response.resolved_model}
          </span>
        )}
      </div>

      {/* Response Body */}
      <div className="px-4 py-3 flex-1 text-xs text-slate-800">
        {isError ? (
          <div className="text-red-700 text-xs bg-red-50 rounded-lg p-3 border border-red-200 space-y-1">
            <p className="font-semibold">Provider Error (Excluded from Factual Accuracy)</p>
            <p className="break-words">{response.error || trust?.error}</p>
          </div>
        ) : (
          <div>
            <div className={expanded ? '' : 'max-h-36 overflow-hidden relative'}>
              <Markdown>{rawText}</Markdown>
            </div>
            {isLong && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="mt-1.5 text-[11px] font-semibold text-slate-600 hover:text-emerald-700"
              >
                {expanded ? '▲ Collapse response' : '▼ Show full response'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Component Bars & Claim Summary */}
      <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/70 space-y-2.5">
        {breakdown.map(([name, value, color]) => (
          <div key={name}>
            <div className="flex justify-between gap-2 text-[11px] text-slate-600 mb-1">
              <span>{name}</span>
              <span className="font-mono font-medium text-slate-800">
                {isError ? '0.0%' : `${((value ?? 0) * 100).toFixed(1)}%`}
              </span>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
              <div
                className="h-1.5 rounded-full tf-bar-fill"
                style={{
                  width: isError ? '0%' : `${Math.min(100, (value ?? 0) * 100)}%`,
                  backgroundColor: color,
                }}
              />
            </div>
          </div>
        ))}

        <div className="flex flex-wrap items-center gap-2 text-[11px] pt-1">
          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-medium">
            {supported} supported
          </span>
          <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 font-medium">
            {contradicted} contradicted
          </span>
          <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-medium">
            {insufficient} unverified
          </span>
        </div>

        {trust?.safety_cap_reason && (
          <p className={`text-[11px] font-medium ${isError ? 'text-slate-500' : 'text-red-700'}`}>
            ⓘ {trust.safety_cap_reason}
          </p>
        )}

        <div className="pt-1 flex items-center justify-between gap-2 border-t border-slate-200/70">
          <details className="text-[11px] text-slate-600 flex-1">
            <summary className="cursor-pointer font-medium text-slate-700 hover:text-emerald-700">
              Show raw evidence ({totalClaims} claims)
            </summary>
            <div className="mt-2 space-y-2 max-h-44 overflow-y-auto pr-1">
              {trust?.claims?.length > 0 ? (
                trust.claims.map((claim, idx) => (
                  <div key={idx} className="p-2 rounded border border-slate-200 bg-white space-y-1">
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${CLAIM_BADGE[claim.status] || CLAIM_BADGE.INSUFFICIENT_EVIDENCE}`}>
                      {claim.status}
                    </span>
                    <p className="text-slate-800">{claim.claim}</p>
                    {claim.reason && <p className="text-[10px] text-slate-500">{claim.reason}</p>}
                  </div>
                ))
              ) : (
                <p className="text-slate-500">No atomic claims extracted.</p>
              )}
            </div>
          </details>
          {onInspectEvidence && !isError && totalClaims > 0 && (
            <button
              type="button"
              onClick={onInspectEvidence}
              className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 whitespace-nowrap"
            >
              Audit ↗
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
