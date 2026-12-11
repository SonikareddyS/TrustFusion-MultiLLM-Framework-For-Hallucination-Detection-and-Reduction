import Markdown from './Markdown'

export default function FinalAnswer({
  finalAnswer,
  explanation,
  comparison,
  claimSummary,
  hallucinationReduction,
  evidenceChunks = [],
}) {
  const agreement = Math.round((comparison?.agreement_score ?? 0) * 100)
  const totalClaims = claimSummary?.total_claims ?? 0
  const supportedClaims = claimSummary?.supported_claims ?? 0
  const contradictedClaims = claimSummary?.contradicted_claims ?? 0
  const insufficientClaims = claimSummary?.insufficient_evidence_claims ?? 0
  const executedModels = claimSummary?.executed_models ?? 0
  const meanTrust = Math.round((claimSummary?.mean_trust_score ?? 0) * 100)
  const groundingPct =
    totalClaims > 0 ? Math.round((supportedClaims / totalClaims) * 100) : 0
  const ragSourcesCount = explanation?.rag_sources_used?.length ?? 0

  const verdictTier =
    contradictedClaims > 0 || meanTrust < 50
      ? {
          label: 'Hallucinated / Incorrect',
          badge: 'bg-red-100 text-red-800 border-red-300',
          panel: 'bg-red-50/70 border-red-200',
          scoreText: 'text-red-700',
          bar: '#dc2626',
        }
      : meanTrust >= 80
        ? {
            label: 'Reliable',
            badge: 'bg-emerald-100 text-emerald-800 border-emerald-300',
            panel: 'bg-emerald-50/70 border-emerald-200',
            scoreText: 'text-emerald-700',
            bar: '#059669',
          }
        : {
            label: 'Suspicious / Insufficient Evidence',
            badge: 'bg-amber-100 text-amber-800 border-amber-300',
            panel: 'bg-amber-50/70 border-amber-200',
            scoreText: 'text-amber-700',
            bar: '#d97706',
          }

  const takeawayLine =
    executedModels === 0
      ? 'No active models responded — check provider keys or retry.'
      : contradictedClaims > 0
        ? `Detected ${contradictedClaims} contradicted claim(s); conflicting statements were penalized and excluded from the verified synthesis.`
        : evidenceChunks.length === 0
          ? '0 evidence chunks retrieved — claims remain unverified until matching sources or custom facts are indexed.'
          : meanTrust >= 80
            ? `${supportedClaims}/${totalClaims} claims verified against ${ragSourcesCount} source(s) with ${agreement}% model consensus.`
            : `${supportedClaims}/${totalClaims} claims verified (${insufficientClaims} need stronger evidence across ${ragSourcesCount} source(s)).`

  return (
    <div className="space-y-4 tf-stage">
      {/* Verified Final Verdict Hero Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden tf-card-3d-hero">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap gap-3 items-center justify-between bg-slate-50/70">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-slate-900 font-bold text-sm">Verified Final Verdict</span>
            <span className={`text-xs px-2.5 py-0.5 rounded-full border font-semibold ${verdictTier.badge}`}>
              {verdictTier.label}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 font-medium">
              {supportedClaims}/{totalClaims} claims supported
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 font-medium">
              {ragSourcesCount} {ragSourcesCount === 1 ? 'source' : 'sources'}
            </span>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* Plain-English 1-Line Takeaway */}
          <p className="text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200/80 rounded-lg px-3.5 py-2.5">
            {takeawayLine}
          </p>

          {/* High consensus / low grounding warning */}
          {claimSummary?.high_consensus_low_grounding_risk && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              <strong>Shared Hallucination Risk:</strong> Models agreed ({agreement}%), but only {supportedClaims}/{totalClaims} claims match retrieved evidence.
            </div>
          )}

          {/* Compact Scannable Hallucination Reduction Stat Pills */}
          {hallucinationReduction && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs">
              <span className="font-semibold text-emerald-900">
                Re-Verification Loop: {hallucinationReduction.pre_grounding_pct}% → {hallucinationReduction.post_grounding_pct}% grounded
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-800 font-semibold">
                  {hallucinationReduction.grounding_delta_pct >= 0
                    ? `+${hallucinationReduction.grounding_delta_pct}%`
                    : `${hallucinationReduction.grounding_delta_pct}%`} delta
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-800 font-medium">
                  {hallucinationReduction.reverified_claims_count} re-verified
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white border border-red-200 text-red-700 font-medium">
                  {hallucinationReduction.excluded_contradicted_count} excluded
                </span>
              </div>
            </div>
          )}

          {/* Synthesized Grounded Answer */}
          <div className="text-slate-800">
            <Markdown>{finalAnswer.text}</Markdown>
          </div>

          {/* Contradictions Excluded */}
          {finalAnswer.corrections_applied?.length > 0 && (
            <section className="bg-red-50 border border-red-200 rounded-lg p-3.5">
              <h3 className="text-xs font-semibold text-red-800 mb-1.5">
                Contradicted Claims Excluded ({finalAnswer.corrections_applied.length})
              </h3>
              {finalAnswer.corrections_applied.map((claim, index) => (
                <p key={index} className="text-xs text-red-700 mb-1">• {claim}</p>
              ))}
            </section>
          )}

          {/* Source Chips */}
          {ragSourcesCount > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {explanation.rag_sources_used.map((source, i) => (
                <a
                  key={i}
                  href={/^https?:\/\//i.test(source.url) ? source.url : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 hover:border-emerald-300 hover:text-emerald-800 flex items-center gap-1.5 transition-colors"
                >
                  <span className="font-semibold">
                    {source.provider === 'local_faiss'
                      ? source.source_tag || 'Local FAISS'
                      : source.provider === 'wikipedia'
                        ? 'Wikipedia'
                        : 'Web RAG'}
                  </span>
                  <span className="text-slate-400">•</span>
                  <span className="underline truncate max-w-[220px]">{source.title}</span>
                </a>
              ))}
            </div>
          ) : (
            <div className="bg-amber-50 rounded-lg p-3 border border-amber-200 text-xs text-amber-800">
              0 evidence chunks retrieved — ingest a custom article or broaden query terms to verify.
            </div>
          )}
        </div>
      </div>

      {/* Mean TrustFusion Score Card */}
      <div className={`rounded-xl border p-5 ${verdictTier.panel} space-y-4 tf-card-3d`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Mean TrustFusion Score
            </p>
            <div className="flex items-baseline gap-3 mt-1">
              <span className={`text-3xl font-bold ${verdictTier.scoreText}`}>
                {((claimSummary?.mean_trust_score ?? 0) * 100).toFixed(1)}%
              </span>
              <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${verdictTier.badge}`}>
                {verdictTier.label}
              </span>
            </div>
          </div>
          <div className="w-full sm:w-64 space-y-1.5">
            <div className="flex justify-between text-[11px] text-slate-600">
              <span>Composite Trust Bar</span>
              <span className="font-semibold">{((claimSummary?.mean_trust_score ?? 0) * 100).toFixed(1)}%</span>
            </div>
            <div className="w-full bg-white/80 rounded-full h-2.5 border border-slate-200 overflow-hidden">
              <div
                className="h-2.5 rounded-full tf-bar-fill"
                style={{
                  width: `${Math.min(100, (claimSummary?.mean_trust_score ?? 0) * 100)}%`,
                  backgroundColor: verdictTier.bar,
                }}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200/70 text-xs">
          <div>
            <p className="text-slate-500">Model consensus</p>
            <p className="text-base font-bold text-slate-900">{agreement}%</p>
          </div>
          <div>
            <p className="text-slate-500">Factual grounding</p>
            <p className="text-base font-bold text-slate-900">
              {totalClaims > 0 ? `${groundingPct}%` : '0.0%'} ({supportedClaims}/{totalClaims})
            </p>
          </div>
          <div>
            <p className="text-slate-500">Contradicted</p>
            <p className="text-base font-bold text-slate-900">{contradictedClaims} flagged</p>
          </div>
          <div>
            <p className="text-slate-500">Excluded</p>
            <p className="text-base font-bold text-slate-900">
              {finalAnswer.corrections_applied?.length ?? 0} removed
            </p>
          </div>
        </div>
      </div>

      {/* Progressive Disclosure Toggles */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <details className="bg-white rounded-xl border border-slate-200 px-5 py-3.5 text-xs">
          <summary className="cursor-pointer font-semibold text-slate-800 flex items-center justify-between">
            <span>Show math &amp; proof</span>
            <span className="text-slate-400">▼</span>
          </summary>
          <div className="mt-3 space-y-2 text-slate-700 leading-relaxed">
            <p className="font-mono text-[11px] bg-slate-50 p-2 rounded border border-slate-200">
              TrustScore = 0.4×Consensus + 0.4×Verification + 0.2×Similarity
            </p>
            <p>{explanation.verdict}</p>
            {explanation.hallucination_notes?.length > 0 && (
              <div className="space-y-1 text-slate-600 pt-1">
                {explanation.hallucination_notes.map((note, idx) => (
                  <p key={idx}>• {note}</p>
                ))}
              </div>
            )}
            {explanation.retrieval_warnings?.length > 0 && (
              <div className="space-y-1 pt-1">
                {explanation.retrieval_warnings.map((warning) => (
                  <p key={warning} className="text-amber-800 border-l-2 border-amber-400 pl-2">
                    {warning}
                  </p>
                ))}
              </div>
            )}
          </div>
        </details>

        <details className="bg-white rounded-xl border border-slate-200 px-5 py-3.5 text-xs">
          <summary className="cursor-pointer font-semibold text-slate-800 flex items-center justify-between">
            <span>
              Show raw evidence ({evidenceChunks.length} chunk{evidenceChunks.length === 1 ? '' : 's'})
            </span>
            <span className="text-slate-400">▼</span>
          </summary>
          <div className="mt-3 space-y-2.5 max-h-64 overflow-y-auto pr-1">
            {evidenceChunks.length === 0 ? (
              <p className="text-slate-500">0 evidence chunks retrieved for this query.</p>
            ) : (
              evidenceChunks.slice(0, 6).map((chunk) => (
                <div key={chunk.chunk_id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-emerald-800 truncate pr-2">
                      [{chunk.chunk_id}] {chunk.source_title}
                    </span>
                    <span className="text-slate-500 shrink-0">sim {(chunk.similarity * 100).toFixed(1)}%</span>
                  </div>
                  <p className="text-slate-700">“{chunk.text}”</p>
                </div>
              ))
            )}
          </div>
        </details>
      </div>
    </div>
  )
}
