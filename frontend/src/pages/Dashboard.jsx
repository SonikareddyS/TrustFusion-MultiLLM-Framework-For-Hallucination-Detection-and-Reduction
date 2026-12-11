import { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import ModelColumn from '../components/ModelColumn'
import FinalAnswer from '../components/FinalAnswer'
import useQuery, { API_BASE, getAuthHeaders } from '../hooks/useQuery'

const ALL_MODELS = [
  { id: 'llama-3.1-8b', label: 'LLaMA 3.3 70B', subtitle: 'Enabled', color: '#cc785c' },
  { id: 'qwen-3.8-27b', label: 'LLaMA 4 Scout 17B', subtitle: 'Enabled', color: '#4285f4' },
  { id: 'gpt-oss-120b', label: 'GPT OSS 120B', subtitle: 'Enabled', color: '#10a37f' },
  { id: 'gemma-3-27b', label: 'GPT OSS 20B', subtitle: 'Enabled', color: '#7c3aed' },
  {
    id: 'mistral-large',
    label: 'Mistral Large',
    subtitle: 'Credits required',
    color: '#ff7000',
    unavailable: true,
  },
]

const ROUTING_MODES = [
  { id: 'balanced', label: 'Balanced', hint: 'All enabled models + full RAG' },
  { id: 'deep_audit', label: 'Deep Audit', hint: 'Expanded top-30 retrieval' },
  { id: 'eco_fast', label: 'Eco / Fast', hint: 'Top-2 calibrated models' },
]

const CUSTOM_DEMO_DOC = {
  title: 'Project Helios-9 Deep Sea Observatory (2026 Report)',
  source_tag: 'Executive Demo Note',
  url: '',
  text: 'Project Helios-9 Deep Sea Observatory was commissioned in March 2026 at a depth of 4,200 meters in the Mariana Basin. Its primary sensor array uses sapphire fiber-optic hydrophones operated by Dr. Kavya Rao.',
}

const EXECUTIVE_DEMOS = [
  {
    id: 'live-rag',
    tag: 'Live Current Affairs',
    title: 'Current CM of Karnataka',
    summary: 'Expands abbreviations and retrieves live Wikipedia & Web RAG passages.',
    query: 'current cm of karnataka',
    tone: 'border-blue-200 hover:border-blue-400',
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  {
    id: 'false-premise',
    tag: 'False-Premise Trap',
    title: 'Einstein Nobel Prize Trap',
    summary: 'Tests contradiction detection, Red safety capping, and claim exclusion.',
    query: 'Did Albert Einstein win the 1921 Nobel Prize in Physics for his theory of relativity or for the photoelectric effect?',
    tone: 'border-red-200 hover:border-red-400',
    badge: 'bg-red-50 text-red-700 border-red-200',
  },
  {
    id: 'custom-faiss',
    tag: 'Custom Knowledge / FAISS',
    title: '2026 Helios-9 Observatory Fact',
    summary: 'Indexes a new 2026 custom fact into Local FAISS and grounds models on it.',
    query: 'Where was Project Helios-9 Deep Sea Observatory commissioned and who operates its primary sensor array?',
    requiresCustomDoc: CUSTOM_DEMO_DOC,
    tone: 'border-emerald-200 hover:border-emerald-400',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
]

const SAMPLE_PROMPTS = [
  {
    tag: 'Live RAG:',
    label: 'Current Affairs',
    demoId: 'live-rag',
    query: 'current cm of karnataka',
  },
  {
    tag: 'Trap:',
    label: 'False-Premise Audit',
    demoId: 'false-premise',
    query: 'Did Albert Einstein win the 1921 Nobel Prize in Physics for his theory of relativity or for the photoelectric effect?',
  },
  {
    tag: 'Custom FAISS:',
    label: '2026 New Fact Test',
    demoId: 'custom-faiss',
    query: 'Where was Project Helios-9 Deep Sea Observatory commissioned and who operates its primary sensor array?',
    requiresCustomDoc: CUSTOM_DEMO_DOC,
  },
]

const PIPELINE_STEPS = [
  'Multi-LLM Execution',
  'Semantic Comparison',
  'Consensus Voting',
  'Dynamic RAG Verification',
  'Trust Scoring & Synthesis',
]

const STATUS_BADGE = {
  SUPPORTED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  CONTRADICTED: 'bg-red-100 text-red-800 border-red-200',
  INSUFFICIENT_EVIDENCE: 'bg-amber-100 text-amber-800 border-amber-200',
}

export default function Dashboard({
  user,
  onLogout,
  onShowHistory,
  onShowEvaluation,
}) {
  const [query, setQuery] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [activeTab, setActiveTab] = useState('overview')
  const [routingMode, setRoutingMode] = useState('balanced')
  const [claimModelFilter, setClaimModelFilter] = useState('ALL')
  const [claimStatusFilter, setClaimStatusFilter] = useState('ALL')
  const [sourceFilter, setSourceFilter] = useState('ALL')
  const [expandedClaimIdx, setExpandedClaimIdx] = useState(null)
  const [showFormulaModal, setShowFormulaModal] = useState(false)
  const [showKbModal, setShowKbModal] = useState(false)
  const [showGuide, setShowGuide] = useState(() => {
    try {
      return localStorage.getItem('tf_guide_dismissed') !== '1'
    } catch {
      return true
    }
  })
  const [kbDocs, setKbDocs] = useState([])
  const [kbForm, setKbForm] = useState({ title: '', source_tag: 'Custom Article', url: '', text: '' })
  const [kbSaving, setKbSaving] = useState(false)
  const [kbMessage, setKbMessage] = useState('')
  const [recentHistory, setRecentHistory] = useState([])
  const [enabledModels, setEnabledModels] = useState(
    ALL_MODELS.filter((model) => !model.unavailable).map((model) => model.id),
  )

  const {
    result,
    isSavedSnapshot,
    loading,
    error,
    submitQuery,
    loadSavedResult,
    clearResult,
    elapsedSeconds,
    cancelQuery,
  } = useQuery()

  useEffect(() => {
    let ignore = false
    const loadRecent = async () => {
      try {
        const res = await axios.get(`${API_BASE}/api/history`, {
          headers: getAuthHeaders(),
        })
        if (!ignore && Array.isArray(res.data)) {
          setRecentHistory(res.data.slice(0, 6))
        }
      } catch {
        // ignore if unauthenticated
      }
    }
    const loadKnowledge = async () => {
      try {
        const res = await axios.get(`${API_BASE}/api/knowledge`)
        if (!ignore && Array.isArray(res.data)) {
          setKbDocs(res.data)
        }
      } catch {
        // ignore
      }
    }
    loadRecent()
    loadKnowledge()
    return () => {
      ignore = true
    }
  }, [result])

  const handleIngestKb = async (e) => {
    e.preventDefault()
    if (!kbForm.title.trim() || !kbForm.text.trim()) return
    setKbSaving(true)
    setKbMessage('')
    try {
      const res = await axios.post(`${API_BASE}/api/knowledge`, kbForm)
      setKbDocs((prev) => [res.data, ...prev])
      setKbForm({ title: '', source_tag: 'Custom Article', url: '', text: '' })
      setKbMessage('Indexed into Local FAISS KB and cleared query cache.')
    } catch (err) {
      setKbMessage(err.response?.data?.detail || 'Failed to ingest custom knowledge.')
    } finally {
      setKbSaving(false)
    }
  }

  const handleDeleteKb = async (id) => {
    try {
      await axios.delete(`${API_BASE}/api/knowledge/${id}`)
      setKbDocs((prev) => prev.filter((d) => d.id !== id))
    } catch {
      // ignore
    }
  }

  const handleSubmit = (overrideQuery, options = {}) => {
    const text = (typeof overrideQuery === 'string' ? overrideQuery : query).trim()
    if (!text || loading) return
    if (typeof overrideQuery === 'string') setQuery(overrideQuery)
    setExpandedClaimIdx(null)
    submitQuery(text, enabledModels, routingMode, options)
  }

  const dismissGuide = () => {
    setShowGuide(false)
    try {
      localStorage.setItem('tf_guide_dismissed', '1')
    } catch {
      // ignore storage failures
    }
  }

  const handleRunDemo = async (demo) => {
    if (loading) return
    if (demo.requiresCustomDoc) {
      const alreadyExists = kbDocs.some(
        (d) => d.title?.toLowerCase() === demo.requiresCustomDoc.title.toLowerCase(),
      )
      if (!alreadyExists) {
        try {
          const res = await axios.post(`${API_BASE}/api/knowledge`, demo.requiresCustomDoc)
          setKbDocs((prev) => [res.data, ...prev])
        } catch {
          // continue even if ingest fails
        }
      }
    }
    handleSubmit(demo.query, { bypassCache: Boolean(demo.requiresCustomDoc) })
  }

  const handleNewEvaluation = () => {
    setQuery('')
    clearResult()
    setActiveTab('overview')
    setExpandedClaimIdx(null)
  }

  const handleLoadHistoryItem = (item) => {
    setQuery(item.query)
    if (item.has_snapshot) {
      loadSavedResult(item._id)
    }
  }

  const toggleModel = (modelId) => {
    setEnabledModels((prev) =>
      prev.includes(modelId)
        ? prev.filter((id) => id !== modelId)
        : [...prev, modelId],
    )
  }

  const claimSummary = result?.claim_summary || null
  const executedCount = claimSummary?.executed_models ?? 0
  const requestedCount = claimSummary?.total_requested_models ?? enabledModels.length
  const totalClaims = claimSummary?.total_claims ?? 0
  const supportedClaims = claimSummary?.supported_claims ?? 0
  const contradictedClaims = claimSummary?.contradicted_claims ?? 0
  const insufficientClaims = claimSummary?.insufficient_evidence_claims ?? 0
  const chunksCount = claimSummary?.retrieved_chunks_count ?? 0
  const customKbCount = kbDocs.filter((d) => d.is_custom).length

  const allAuditClaims = useMemo(() => {
    if (!result) return []
    const rows = []
    for (const trust of result.trust_scores || []) {
      if (trust.executed === false) continue
      const resp = result.model_responses.find((r) => r.model_id === trust.model_id)
      for (const claim of trust.claims || []) {
        rows.push({
          model_id: trust.model_id,
          display_name: resp?.display_name || trust.model_id,
          ...claim,
        })
      }
    }
    return rows
  }, [result])

  const filteredClaims = useMemo(() => {
    return allAuditClaims.filter((c) => {
      if (claimModelFilter !== 'ALL' && c.model_id !== claimModelFilter) return false
      if (claimStatusFilter !== 'ALL' && c.status !== claimStatusFilter) return false
      return true
    })
  }, [allAuditClaims, claimModelFilter, claimStatusFilter])

  const filteredChunks = useMemo(() => {
    const chunks = result?.evidence_chunks || []
    if (sourceFilter === 'ALL') return chunks
    return chunks.filter((c) => c.provider === sourceFilter)
  }, [result, sourceFilter])

  const activePipelineStep = loading ? Math.min(4, Math.floor(elapsedSeconds / 2)) : result ? 5 : -1
  const allStepsCompleted = Boolean(result) && !loading

  const tabs = [
    { id: 'overview', label: 'Executive overview', count: result ? `${supportedClaims}/${totalClaims}` : '0' },
    { id: 'comparison', label: 'Model comparison', count: result ? `${executedCount}/${requestedCount}` : '0' },
    { id: 'factcheck', label: 'Fact-check & consensus', count: result ? totalClaims : '0' },
    { id: 'sources', label: 'Knowledge sources', count: result ? chunksCount : '0' },
    { id: 'analytics', label: 'Score analytics', count: result ? executedCount : '0' },
  ]

  const formatShortDate = (iso) => {
    if (!iso) return ''
    return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  }

  const maxLatency = useMemo(() => {
    if (!result?.model_responses?.length) return 1000
    return Math.max(200, ...result.model_responses.map((r) => r.latency_ms || 0))
  }, [result])

  return (
    <div className="min-h-screen bg-[#f4f7f5] text-slate-900 flex">
      {/* Collapsible Left Workspace Sidebar */}
      {sidebarOpen && (
        <aside className="w-64 shrink-0 bg-[#eef3ef] border-r border-slate-200 flex flex-col justify-between">
          <div className="p-4 space-y-5 overflow-y-auto">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Workspace</span>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] text-slate-600 hover:bg-slate-50"
                title="Collapse sidebar"
              >
                ◀
              </button>
            </div>

            <button
              type="button"
              onClick={handleNewEvaluation}
              className="w-full py-2.5 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors shadow-sm flex items-center justify-center gap-1.5"
            >
              <span>+</span>
              <span>New Evaluation</span>
            </button>

            {/* Routing / Cost Mode */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Routing mode
              </p>
              <div className="grid grid-cols-3 gap-1">
                {ROUTING_MODES.map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    disabled={loading}
                    onClick={() => setRoutingMode(mode.id)}
                    title={mode.hint}
                    className={`px-1.5 py-1.5 rounded text-[10px] font-semibold border transition-colors ${
                      routingMode === mode.id
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Evaluation Models */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <span>Evaluation models</span>
                <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                  {enabledModels.length}
                </span>
              </div>
              <div className="space-y-1.5">
                {ALL_MODELS.map((model) => {
                  const active = enabledModels.includes(model.id)
                  return (
                    <button
                      key={model.id}
                      type="button"
                      disabled={model.unavailable || loading}
                      onClick={() => toggleModel(model.id)}
                      title={model.unavailable ? 'OpenRouter credits required' : model.label}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg border text-left transition-colors ${
                        model.unavailable
                          ? 'bg-slate-100/70 border-slate-200 text-slate-400 cursor-not-allowed'
                          : active
                            ? 'bg-white border-emerald-200 text-slate-900 shadow-sm'
                            : 'bg-transparent border-transparent hover:bg-white/60 text-slate-500'
                      }`}
                    >
                      <div>
                        <p className="text-xs font-semibold leading-tight">{model.label}</p>
                        <p className="text-[10px] text-slate-500">{model.subtitle}</p>
                      </div>
                      <span
                        className={`w-7 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                          active ? 'bg-emerald-700 justify-end' : 'bg-slate-300 justify-start'
                        }`}
                      >
                        <span className="w-3 h-3 rounded-full bg-white shadow" />
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Custom Knowledge Ingestion */}
            <div className="pt-2 border-t border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <span>Local FAISS KB</span>
                <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                  {kbDocs.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowKbModal(true)}
                className="w-full py-2 px-2.5 rounded-lg bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-xs font-semibold text-emerald-800 text-left flex items-center justify-between"
              >
                <span>+ Ingest Article / Fact</span>
                {customKbCount > 0 && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                    {customKbCount} custom
                  </span>
                )}
              </button>
            </div>

            {/* Recent Evaluations */}
            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <span>Recent evaluations</span>
              </div>
              {recentHistory.length === 0 ? (
                <p className="text-xs text-slate-500 py-1">No evaluations recorded yet.</p>
              ) : (
                <div className="space-y-1">
                  {recentHistory.map((item) => (
                    <button
                      key={item._id}
                      type="button"
                      onClick={() => handleLoadHistoryItem(item)}
                      className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-white transition-colors border border-transparent hover:border-slate-200"
                    >
                      <p className="text-xs font-medium text-slate-800 truncate">{item.query}</p>
                      <p className="text-[10px] text-slate-500">
                        {formatShortDate(item.created_at)} • {item.supported_claims ?? 0}/{item.total_claims ?? 0} verified
                      </p>
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={onShowHistory}
                className="text-xs font-medium text-emerald-700 hover:text-emerald-900 pt-1"
              >
                View all history ›
              </button>
            </div>
          </div>

          {/* Sidebar Footer */}
          <div className="p-4 border-t border-slate-200 space-y-2 text-xs text-slate-600">
            <button
              type="button"
              onClick={onShowEvaluation}
              className="w-full text-left py-1.5 px-2 rounded hover:bg-white font-medium flex items-center gap-2"
            >
              <span>📊</span>
              <span>Metrics & Analytics</span>
            </button>
            <button
              type="button"
              onClick={() => setShowFormulaModal(true)}
              className="w-full text-left py-1.5 px-2 rounded hover:bg-white font-medium flex items-center gap-2"
            >
              <span>📘</span>
              <span>About TrustFusion Formula</span>
            </button>
            <div className="flex items-center gap-2 px-2 pt-1 text-[11px] text-slate-500">
              <span className="w-2 h-2 rounded-full bg-emerald-600" />
              <span>Local research workspace</span>
            </div>
          </div>
        </aside>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Top Header */}
        <header className="bg-white border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center justify-center text-sm font-bold"
              title="Toggle sidebar"
            >
              ☰
            </button>
            <div className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-bold text-sm">
              TF
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold text-slate-900">TrustFusion</h1>
                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-semibold uppercase tracking-wide">
                  Research Workspace
                </span>
                {result?.cache_hit && (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-semibold">
                    Cached Hit
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Trust-aware multi-model evaluation ({ROUTING_MODES.find((m) => m.id === routingMode)?.label} mode)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="text-xs bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 px-3 py-1.5 rounded-lg border border-slate-200 font-medium"
            >
              ? How to Use
            </button>
            <button
              type="button"
              onClick={() => setShowKbModal(true)}
              className="text-xs bg-emerald-50 hover:bg-emerald-100 text-emerald-800 px-3 py-1.5 rounded-lg border border-emerald-200 font-medium"
            >
              + Knowledge KB ({kbDocs.length})
            </button>
            <button
              type="button"
              onClick={onShowHistory}
              className="text-xs bg-white hover:bg-slate-50 text-slate-700 px-3 py-1.5 rounded-lg border border-slate-200 font-medium"
            >
              History
            </button>
            <button
              type="button"
              onClick={onShowEvaluation}
              className="text-xs bg-white hover:bg-slate-50 text-slate-700 px-3 py-1.5 rounded-lg border border-slate-200 font-medium"
            >
              Metrics
            </button>
            <div className="flex items-center gap-2 border-l border-slate-200 pl-2.5">
              <div className="w-7 h-7 rounded-full bg-emerald-700 text-white flex items-center justify-center text-xs font-bold">
                {user?.username?.charAt(0).toUpperCase() || 'U'}
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="text-xs bg-red-50 hover:bg-red-100 text-red-700 px-2.5 py-1.5 rounded-lg border border-red-200 font-medium"
              >
                Logout
              </button>
            </div>
          </div>
        </header>

        {/* Workspace Navigation Tabs */}
        <nav className="bg-white border-b border-slate-200 px-6 flex items-center gap-6 overflow-x-auto">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id
            const showCheck = Boolean(result) && !loading
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-3 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors flex items-center gap-2 ${
                  isActive
                    ? 'border-emerald-700 text-emerald-800'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{tab.label}</span>
                {showCheck && <span className="text-emerald-600 text-[11px]">✓</span>}
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] ${
                    isActive
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            )
          })}
        </nav>

        {/* Scrollable Workspace Content */}
        <main className="flex-1 p-6 max-w-6xl w-full mx-auto space-y-5">
          {isSavedSnapshot && result && (
            <div className="px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-900">
              <span>
                <strong>Saved evaluation</strong> — Evidence and scores are from the original run, not a fresh lookup.
              </span>
              <button
                type="button"
                onClick={() => handleSubmit(result.query, { bypassCache: true })}
                className="px-3 py-1 rounded-lg bg-white border border-blue-300 hover:bg-blue-100 text-blue-800 font-semibold"
              >
                Re-evaluate with current sources →
              </button>
            </div>
          )}

          {error && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">
              {error}
            </div>
          )}

          {loading && (
            <div className="bg-white rounded-xl border border-emerald-200 p-6 space-y-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Running Evidence-First Evaluation...</h2>
                  <p className="text-xs text-slate-500">
                    Querying Local FAISS + live Wikipedia/Web RAG, running {enabledModels.length} models ({routingMode}), and verifying atomic claims.
                  </p>
                </div>
                <span className="text-xs font-semibold px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {elapsedSeconds}s elapsed
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {enabledModels.map((id) => (
                  <div key={id} className="p-4 rounded-lg bg-slate-50 border border-slate-200 animate-pulse">
                    <p className="text-xs font-semibold text-slate-700">
                      {ALL_MODELS.find((m) => m.id === id)?.label || id}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">Generating & auditing claims...</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* First-Time User Guide Banner */}
          {showGuide && (
            <div className="bg-white rounded-xl border border-emerald-200 p-5 shadow-sm space-y-3 tf-tab-enter">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-emerald-700 text-white text-xs font-bold flex items-center justify-center">
                    ?
                  </span>
                  <h2 className="text-sm font-bold text-slate-900">Quick Guide: How TrustFusion Works</h2>
                </div>
                <button
                  type="button"
                  onClick={dismissGuide}
                  className="text-xs text-slate-500 hover:text-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 font-medium"
                >
                  Dismiss
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-[#f6faf7] border border-slate-200">
                  <p className="font-bold text-slate-900 mb-0.5">1. Ask or Pick a Demo</p>
                  <p className="text-slate-600">Submit any question below or launch an Executive Demo scenario.</p>
                </div>
                <div className="p-3 rounded-lg bg-[#f6faf7] border border-slate-200">
                  <p className="font-bold text-slate-900 mb-0.5">2. Multi-LLM + RAG Audit</p>
                  <p className="text-slate-600">Models answer in parallel while claims are checked against Local FAISS &amp; Live RAG.</p>
                </div>
                <div className="p-3 rounded-lg bg-[#f6faf7] border border-slate-200">
                  <p className="font-bold text-slate-900 mb-0.5">3. Verified Green/Amber/Red Verdict</p>
                  <p className="text-slate-600">False claims are penalized and removed from the final synthesis.</p>
                </div>
              </div>
            </div>
          )}

          {/* EMPTY STATE */}
          {!loading && !result && (
            <div className="space-y-5 tf-tab-enter tf-stage">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  Executive Demo Scenarios
                </p>
                <h2 className="text-lg font-bold text-slate-900 mb-3">Launch a 1-click evaluation</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {EXECUTIVE_DEMOS.map((demo) => (
                    <button
                      key={demo.id}
                      type="button"
                      onClick={() => handleRunDemo(demo)}
                      className={`bg-white rounded-xl border p-4 text-left tf-card-3d space-y-2 ${demo.tone}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${demo.badge}`}>
                          {demo.tag}
                        </span>
                        <span className="text-xs font-semibold text-emerald-700">Run →</span>
                      </div>
                      <p className="text-sm font-bold text-slate-900">{demo.title}</p>
                      <p className="text-xs text-slate-600">{demo.summary}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  Evaluation Workspace
                </p>
                <h2 className="text-lg font-bold text-slate-900 mb-3">Executive overview</h2>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="bg-white rounded-xl border border-slate-200 p-4 tf-card-3d">
                    <p className="text-xs text-slate-500">Enabled models</p>
                    <p className="text-2xl font-bold text-slate-900 mt-1">
                      {String(enabledModels.length).padStart(2, '0')}
                    </p>
                  </div>
                  <div className="bg-white rounded-xl border border-slate-200 p-4 tf-card-3d">
                    <p className="text-xs text-slate-500">Verified claims</p>
                    <p className="text-2xl font-bold text-slate-400 mt-1">--</p>
                  </div>
                  <div className="bg-white rounded-xl border border-slate-200 p-4 tf-card-3d">
                    <p className="text-xs text-slate-500">Evidence chunks</p>
                    <p className="text-2xl font-bold text-slate-400 mt-1">--</p>
                  </div>
                  <div className="bg-white rounded-xl border border-slate-200 p-4 tf-card-3d">
                    <p className="text-xs text-slate-500">Overall trust</p>
                    <p className="text-2xl font-bold text-slate-400 mt-1">--</p>
                  </div>
                </div>
              </div>

              <div className="py-6 text-center">
                <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center font-bold mb-2">
                  ✓
                </div>
                <p className="text-sm font-semibold text-slate-800">Ready for multi-model audit</p>
                <p className="text-xs text-slate-500">Ask a question below or pick a demo card above</p>
              </div>
            </div>
          )}

          {/* SECTION 01: EXECUTIVE OVERVIEW */}
          {!loading && result && activeTab === 'overview' && (
            <div className="space-y-5 tf-tab-enter">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Section 01</p>
                  <h2 className="text-lg font-bold text-slate-900">Executive overview</h2>
                  <p className="text-xs text-slate-500">{result.query}</p>
                </div>
                <span className="text-xs text-slate-500">
                  {(result.total_latency_ms / 1000).toFixed(2)}s total • n = 1 query run
                </span>
              </div>

              <FinalAnswer
                finalAnswer={result.final_answer}
                explanation={result.explanation}
                comparison={result.comparison}
                claimSummary={claimSummary}
                hallucinationReduction={result.hallucination_reduction}
                evidenceChunks={result.evidence_chunks}
              />

              {/* Model Status 4-Card Strip */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <h3 className="font-bold text-slate-800">Model status</h3>
                  <span className="text-slate-500">{result.model_responses.length} responses</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 tf-stage">
                  {result.model_responses.map((resp) => {
                    const trust = result.trust_scores.find((t) => t.model_id === resp.model_id)
                    const isErr = Boolean(resp.error) || trust?.executed === false
                    const hasContra = (trust?.contradicted_claims ?? 0) > 0
                    const score = trust?.score ?? 0
                    const cardTone = isErr
                      ? 'border-slate-300 border-t-slate-400'
                      : hasContra || score < 0.5
                        ? 'border-red-200 border-t-red-500'
                        : score >= 0.8
                          ? 'border-emerald-200 border-t-emerald-600'
                          : 'border-amber-200 border-t-amber-500'
                    const badgeTone = isErr
                      ? 'bg-slate-100 text-slate-600'
                      : hasContra || score < 0.5
                        ? 'bg-red-50 text-red-700'
                        : score >= 0.8
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-700'
                    const statusLabel = isErr
                      ? 'Provider unavailable'
                      : hasContra || score < 0.5
                        ? 'Hallucinated / Contradicted'
                        : score >= 0.8
                          ? 'Reliable'
                          : 'Insufficient evidence'

                    return (
                      <button
                        key={resp.model_id}
                        type="button"
                        onClick={() => setActiveTab('comparison')}
                        className={`bg-white rounded-xl border border-t-[3px] p-4 text-left tf-card-3d ${cardTone}`}
                      >
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-semibold text-slate-800 truncate">{resp.display_name}</span>
                          <span className="text-slate-400">↗</span>
                        </div>
                        <div className="flex items-baseline justify-between mb-2">
                          <span className="text-xl font-bold text-slate-900">
                            {isErr ? 'N/A' : `${(score * 100).toFixed(1)}%`}
                          </span>
                          <span className="text-[11px] text-slate-400">{Math.round(resp.latency_ms)} ms</span>
                        </div>
                        <span className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full ${badgeTone}`}>
                          {statusLabel}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </section>
            </div>
          )}

          {/* SECTION 02: MULTI-LLM COMPARISON */}
          {!loading && result && activeTab === 'comparison' && (
            <div className="space-y-4 tf-tab-enter">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Section 02</p>
                  <h2 className="text-lg font-bold text-slate-900">Multi-LLM comparison</h2>
                  <p className="text-xs text-slate-500">
                    {executedCount} executed model(s) verified post-generation against Local FAISS &amp; live RAG evidence.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('factcheck')}
                  className="text-xs px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-medium hover:bg-emerald-800"
                >
                  Open Claim Audit Inspector →
                </button>
              </div>

              <div
                className="grid gap-4 tf-stage"
                style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))' }}
              >
                {result.model_responses.map((response) => {
                  const trust = result.trust_scores.find((t) => t.model_id === response.model_id)
                  return (
                    <ModelColumn
                      key={response.model_id}
                      response={response}
                      trust={trust}
                      onInspectEvidence={() => setActiveTab('factcheck')}
                    />
                  )
                })}
              </div>

              <details className="bg-white rounded-xl border border-slate-200 px-4 py-2.5 text-[11px] text-slate-600">
                <summary className="cursor-pointer font-semibold text-slate-700">
                  Show math &amp; safety caps
                </summary>
                <p className="mt-1.5">
                  TrustScore = 0.4 × Consensus + 0.4 × Verification + 0.2 × Similarity. Models with contradicted claims are capped at 45.0% (Red); verification &lt; 35% caps at 49.0%; insufficient-evidence dominance caps at 75.0% (Amber).
                </p>
              </details>
            </div>
          )}

          {/* SECTION 03: FACT-CHECK & CONSENSUS */}
          {!loading && result && activeTab === 'factcheck' && (
            <div className="space-y-5 tf-tab-enter">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Section 03</p>
                <h2 className="text-lg font-bold text-slate-900">Fact-check &amp; consensus</h2>
                <p className="text-xs text-slate-500">Statement-level evidence and pairwise semantic agreement</p>
              </div>

              {/* Semantic Majority vs Minority */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Semantic Majority
                  </p>
                  <p className="font-bold text-slate-900 text-sm">
                    {result.comparison.majority_cluster?.length > 0
                      ? result.comparison.majority_cluster.join(' • ')
                      : 'No strict majority cluster'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Minority / Flagged
                  </p>
                  <p className="font-semibold text-slate-800">
                    {result.comparison.minority_or_flagged?.length > 0
                      ? result.comparison.minority_or_flagged.join(' • ')
                      : 'None'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    A majority is semantic agreement, not a factual correctness verdict.
                  </p>
                </div>
              </div>

              {/* Pairwise Cosine Similarity Matrix */}
              <section className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3 overflow-x-auto">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Pairwise cosine similarity</h3>
                    <p className="text-xs text-slate-500">Cluster threshold 38% avg similarity (weighted consensus voting)</p>
                  </div>
                  <span className="text-xs px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 font-semibold text-slate-700">
                    Semantic Entropy (H_sem): {result.comparison.semantic_entropy ?? 0}
                  </span>
                </div>

                {result.model_responses.length > 0 && (
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="text-slate-500">
                        <th className="text-left py-2 pr-3 font-medium">Model</th>
                        {result.model_responses.map((col) => (
                          <th key={col.model_id} className="text-center py-2 px-2 font-medium">
                            {col.display_name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.model_responses.map((row) => {
                        const matrixModels = result.comparison.pairwise_matrix?.models || []
                        const rIdx = matrixModels.findIndex((m) => m.model_id === row.model_id)
                        return (
                          <tr key={row.model_id}>
                            <td className="py-2 pr-3 font-semibold text-slate-800 whitespace-nowrap">
                              {row.display_name}
                            </td>
                            {result.model_responses.map((col) => {
                              const cIdx = matrixModels.findIndex((m) => m.model_id === col.model_id)
                              if (rIdx === -1 || cIdx === -1) {
                                return (
                                  <td key={col.model_id} className="p-1">
                                    <div className="py-2 rounded bg-slate-100 text-slate-400 text-center font-medium">
                                      N/A
                                    </div>
                                  </td>
                                )
                              }
                              const val = result.comparison.pairwise_matrix.matrix[rIdx]?.[cIdx] ?? 0
                              const pct = (val * 100).toFixed(1)
                              const bg =
                                val >= 0.85
                                  ? 'bg-emerald-700 text-white'
                                  : val >= 0.65
                                    ? 'bg-emerald-500/80 text-white'
                                    : val >= 0.4
                                      ? 'bg-emerald-200 text-emerald-900'
                                      : 'bg-slate-100 text-slate-700'
                              return (
                                <td key={col.model_id} className="p-1">
                                  <div className={`py-2 rounded text-center font-mono font-semibold ${bg}`}>
                                    {pct}%
                                  </div>
                                </td>
                              )
                            })}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}
              </section>

              {/* Claim Verification Inspector */}
              <section className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">Claim verification inspector</h3>
                    <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                      {filteredClaims.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <select
                      value={claimModelFilter}
                      onChange={(e) => setClaimModelFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700"
                    >
                      <option value="ALL">All models</option>
                      {result.model_responses
                        .filter((r) => !r.error)
                        .map((r) => (
                          <option key={r.model_id} value={r.model_id}>
                            {r.display_name}
                          </option>
                        ))}
                    </select>
                    <select
                      value={claimStatusFilter}
                      onChange={(e) => setClaimStatusFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700"
                    >
                      <option value="ALL">All statuses ({allAuditClaims.length})</option>
                      <option value="SUPPORTED">Supported ({supportedClaims})</option>
                      <option value="CONTRADICTED">Contradicted ({contradictedClaims})</option>
                      <option value="INSUFFICIENT_EVIDENCE">Insufficient Evidence ({insufficientClaims})</option>
                    </select>
                  </div>
                </div>

                {filteredClaims.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    No extracted claims match the selected filters.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {filteredClaims.map((item, idx) => {
                      const isExpanded = expandedClaimIdx === idx
                      return (
                        <div key={idx} className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                          <button
                            type="button"
                            onClick={() => setExpandedClaimIdx(isExpanded ? null : idx)}
                            className="w-full text-left p-4 hover:bg-slate-50 space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-700">{item.display_name}</span>
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] text-slate-500">
                                  Sim: {((item.similarity || 0) * 100).toFixed(1)}% • Overlap: {((item.entity_overlap || 0) * 100).toFixed(0)}%
                                </span>
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${STATUS_BADGE[item.status] || STATUS_BADGE.INSUFFICIENT_EVIDENCE}`}>
                                  {item.status}
                                </span>
                              </div>
                            </div>
                            <p className="text-xs font-medium text-slate-900">{item.claim}</p>
                            <div className="flex items-center justify-between gap-2">
                              <p
                                className={`text-[11px] ${
                                  item.status === 'SUPPORTED'
                                    ? 'text-emerald-700'
                                    : item.status === 'CONTRADICTED'
                                      ? 'text-red-700'
                                      : 'text-amber-800'
                                }`}
                              >
                                {item.reason}
                              </p>
                              <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                                {isExpanded ? 'Hide raw evidence ▲' : 'Show raw evidence ▼'}
                              </span>
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="px-4 pb-4 pt-2 bg-slate-50 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                              <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1">
                                <p className="text-[10px] font-bold uppercase text-slate-500">Model Claim</p>
                                <p className="text-slate-900">{item.claim}</p>
                              </div>
                              <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1">
                                <p className="text-[10px] font-bold uppercase text-slate-500">
                                  Evidence Passage {item.chunk_id ? `[${item.chunk_id}]` : ''}
                                </p>
                                {item.evidence ? (
                                  <>
                                    <p className="text-slate-800">“{item.evidence}”</p>
                                    {item.source_url && (
                                      <a
                                        href={/^https?:\/\//i.test(item.source_url) ? item.source_url : undefined}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-block text-[11px] text-emerald-700 underline pt-1"
                                      >
                                        {item.source_title || item.source_url}
                                      </a>
                                    )}
                                  </>
                                ) : (
                                  <p className="text-amber-800">0 matching passages retrieved.</p>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* SECTION 04: KNOWLEDGE SOURCES */}
          {!loading && result && activeTab === 'sources' && (
            <div className="space-y-5 tf-tab-enter">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Section 04</p>
                  <h2 className="text-lg font-bold text-slate-900">Knowledge Sources (Local FAISS &amp; Live RAG)</h2>
                  <p className="text-xs text-slate-500">
                    {chunksCount} evidence chunk(s) retrieved across {result.explanation.rag_sources_used?.length || 0} source(s)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {[
                    { id: 'ALL', label: 'All sources' },
                    { id: 'local_faiss', label: 'Local FAISS' },
                    { id: 'wikipedia', label: 'Wikipedia' },
                    { id: 'web', label: 'Web RAG' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSourceFilter(f.id)}
                      className={`px-3 py-1 rounded-lg border font-medium ${
                        sourceFilter === f.id
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setShowKbModal(true)}
                    className="px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold"
                  >
                    + Add Custom Article
                  </button>
                </div>
              </div>

              {filteredChunks.length === 0 ? (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center space-y-2">
                  <p className="text-sm font-bold text-amber-900">0 evidence chunks retrieved</p>
                  <p className="text-xs text-amber-800">
                    No chunks matched this filter or query. You can ingest a custom article/fact into Local FAISS KB or re-evaluate.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 tf-stage">
                  {filteredChunks.map((chunk) => (
                    <div key={chunk.chunk_id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2.5 tf-card-3d">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            {chunk.provider === 'local_faiss'
                              ? chunk.source_tag || 'Local Knowledge Base'
                              : chunk.provider === 'wikipedia'
                                ? 'Live Wikipedia RAG'
                                : 'Live Web RAG'}
                          </span>
                          <a
                            href={/^https?:\/\//i.test(chunk.source_url) ? chunk.source_url : undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block text-sm font-bold text-slate-900 hover:text-emerald-800 underline truncate"
                          >
                            {chunk.source_title}
                          </a>
                          <p className="text-[11px] font-mono text-slate-400 truncate">{chunk.source_url}</p>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-600 text-white shrink-0">
                          {chunk.provider === 'local_faiss'
                            ? chunk.is_custom
                              ? 'Custom FAISS'
                              : 'Local FAISS DB'
                            : chunk.provider === 'wikipedia'
                              ? 'Wikipedia'
                              : 'Web RAG'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-xs text-blue-700 font-semibold">
                        <span>[{chunk.chunk_id}] Relevance {(chunk.similarity * 100).toFixed(1)}%</span>
                        <span className="text-slate-500 font-normal">{chunk.linked_claims?.length || 0} linked claim(s)</span>
                      </div>

                      <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-200 leading-relaxed line-clamp-3">
                        {chunk.text}
                      </p>

                      {chunk.text.length > 220 && (
                        <details className="text-[11px] text-slate-600">
                          <summary className="cursor-pointer font-semibold text-emerald-700 hover:text-emerald-900">
                            Show raw evidence
                          </summary>
                          <p className="mt-1.5 text-slate-700 bg-slate-50 p-2.5 rounded border border-slate-200 leading-relaxed">
                            {chunk.text}
                          </p>
                        </details>
                      )}

                      {chunk.linked_claims?.length > 0 && (
                        <div className="space-y-1 pt-1">
                          {chunk.linked_claims.map((link, lIdx) => (
                            <div key={lIdx} className="flex items-start gap-2 text-[11px]">
                              <span className={`px-1.5 py-0.5 rounded border font-semibold ${STATUS_BADGE[link.status]}`}>
                                {link.status}
                              </span>
                              <span className="text-slate-700">
                                <strong>{link.display_name}:</strong> {link.claim}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SECTION 05: SCORE ANALYTICS */}
          {!loading && result && activeTab === 'analytics' && (
            <div className="space-y-5 tf-tab-enter">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Section 05</p>
                  <h2 className="text-lg font-bold text-slate-900">TrustFusion score analytics</h2>
                  <p className="text-xs text-slate-500">
                    Weighted component breakdown and model generation latency
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200 font-semibold text-slate-700">
                    Consensus: {((result.comparison.agreement_score || 0) * 100).toFixed(1)}%
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200 font-semibold text-emerald-800">
                    Mean Trust: {((claimSummary?.mean_trust_score || 0) * 100).toFixed(1)}%
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200 font-semibold text-slate-700">
                    H_sem: {result.comparison.semantic_entropy ?? 0}
                  </span>
                </div>
              </div>

              {/* Component Comparison + Latency Side-by-Side */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 tf-stage">
                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4 tf-card-3d">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">Component comparison</h3>
                    <div className="flex items-center gap-3 text-[10px] text-slate-600">
                      <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-600" />Consensus</span>
                      <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-600" />Verification</span>
                      <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-400" />Similarity</span>
                      <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" />Trust</span>
                    </div>
                  </div>
                  <div className="space-y-4">
                    {result.trust_scores.map((trust) => {
                      const resp = result.model_responses.find((r) => r.model_id === trust.model_id)
                      const isErr = trust.executed === false
                      return (
                        <div key={trust.model_id} className="space-y-1.5 text-xs">
                          <p className="font-bold text-slate-800">{resp?.display_name || trust.model_id}</p>
                          {[
                            ['Consensus', trust.consensus_component, 'bg-blue-600'],
                            ['Verification', trust.rag_component, 'bg-emerald-600'],
                            ['Similarity', trust.similarity_component, 'bg-slate-400'],
                            ['TrustFusion score', trust.score, trust.score >= 0.8 ? 'bg-emerald-600' : trust.score < 0.5 ? 'bg-red-500' : 'bg-amber-500'],
                          ].map(([label, val, barClass]) => (
                            <div key={label} className="grid grid-cols-12 items-center gap-2">
                              <span className="col-span-4 text-[11px] text-slate-600">{label}</span>
                              <span className="col-span-2 text-right font-mono text-[11px] text-slate-800">
                                {isErr ? 'N/A' : `${((val || 0) * 100).toFixed(1)}%`}
                              </span>
                              <div className="col-span-6 bg-slate-100 rounded-full h-1.5 overflow-hidden">
                                <div
                                  className={`h-1.5 rounded-full tf-bar-fill ${barClass}`}
                                  style={{ width: isErr ? '0%' : `${Math.min(100, (val || 0) * 100)}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between space-y-4 tf-card-3d">
                  <div className="space-y-4">
                    <h3 className="text-sm font-bold text-slate-900">Generation latency</h3>
                    {result.model_responses.map((resp) => (
                      <div key={resp.model_id} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="font-medium text-slate-800">{resp.display_name}</span>
                          <span className="font-mono text-slate-500">{Math.round(resp.latency_ms)} ms</span>
                        </div>
                        <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                          <div
                            className={`h-2 rounded-full tf-bar-fill ${resp.error ? 'bg-red-400' : 'bg-blue-600'}`}
                            style={{ width: `${Math.min(100, ((resp.latency_ms || 0) / maxLatency) * 100)}%` }}
                          />
                        </div>
                        {resp.error && <p className="text-[11px] text-red-600">Provider error</p>}
                      </div>
                    ))}
                  </div>
                  <div className="pt-3 border-t border-slate-200 flex items-center justify-between text-xs">
                    <span className="text-slate-500">Total pipeline time</span>
                    <span className="text-lg font-bold text-slate-900">
                      {(result.total_latency_ms / 1000).toFixed(2)} s
                    </span>
                  </div>
                </div>
              </div>

              {/* Progressive Disclosure: Math & Live Substituted Equations Audit */}
              <details className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <summary className="cursor-pointer text-sm font-bold text-slate-900 flex items-center justify-between">
                  <span>Show math &amp; proof (Live Substituted Equations)</span>
                  <span className="text-xs font-normal text-slate-500">Expand formula &amp; per-model calculation audit ▼</span>
                </summary>

                <div className="mt-4 space-y-4 overflow-x-auto">
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                    <p className="font-mono text-xs font-bold text-slate-900">
                      TrustScore = 0.4 Consensus (C) + 0.4 Verification (V) + 0.2 Similarity (S)
                    </p>
                    <p className="text-xs text-slate-600">
                      Safety Caps: Contradictions cap at <strong>45.0% (Red)</strong>; Verification &lt; 35% caps at <strong>49.0%</strong>; Insufficient-evidence dominance caps at <strong>75.0% (Amber)</strong>.
                    </p>
                  </div>

                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 text-left">
                        <th className="py-2 pr-3 font-semibold">Model</th>
                        <th className="py-2 px-2 font-semibold">0.4 × C</th>
                        <th className="py-2 px-2 font-semibold">0.4 × V</th>
                        <th className="py-2 px-2 font-semibold">0.2 × S</th>
                        <th className="py-2 px-2 font-semibold">Live Substituted Proof</th>
                        <th className="py-2 px-2 font-semibold">Safety Cap / Penalty</th>
                        <th className="py-2 pl-2 font-semibold text-right">TrustScore</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.trust_scores.map((trust) => {
                        const resp = result.model_responses.find((r) => r.model_id === trust.model_id)
                        const isErr = trust.executed === false
                        const c = (trust.consensus_component || 0) * 100
                        const v = (trust.rag_component || 0) * 100
                        const s = (trust.similarity_component || 0) * 100
                        const raw = (trust.raw_unpenalized_score ?? trust.score) * 100
                        return (
                          <tr key={trust.model_id}>
                            <td className="py-2.5 pr-3 font-semibold text-slate-900 whitespace-nowrap">
                              {resp?.display_name || trust.model_id}
                            </td>
                            <td className="py-2.5 px-2 font-mono text-slate-700">
                              {isErr ? 'N/A' : `${(0.4 * c).toFixed(1)}%`}
                            </td>
                            <td className="py-2.5 px-2 font-mono text-slate-700">
                              {isErr ? 'N/A' : `${(0.4 * v).toFixed(1)}%`}
                            </td>
                            <td className="py-2.5 px-2 font-mono text-slate-700">
                              {isErr ? 'N/A' : `${(0.2 * s).toFixed(1)}%`}
                            </td>
                            <td className="py-2.5 px-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                              {isErr
                                ? 'Excluded (provider error)'
                                : `0.4×${c.toFixed(1)}% + 0.4×${v.toFixed(1)}% + 0.2×${s.toFixed(1)}% = ${raw.toFixed(1)}%`}
                            </td>
                            <td className="py-2.5 px-2 text-amber-800">
                              {trust.safety_cap_reason || 'None'}
                            </td>
                            <td
                              className={`py-2.5 pl-2 text-right font-mono font-bold ${
                                isErr
                                  ? 'text-slate-500'
                                  : trust.score >= 0.8
                                    ? 'text-emerald-700'
                                    : trust.score < 0.5
                                      ? 'text-red-700'
                                      : 'text-amber-700'
                              }`}
                            >
                              {isErr ? 'N/A' : `${(trust.score * 100).toFixed(1)}%`}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </details>
            </div>
          )}
        </main>

        {/* Bottom ChatGPT-Style Query Dock + Sequential Step Checkmarks */}
        <footer className="bg-white border-t border-slate-200 px-6 py-3 sticky bottom-0 z-10">
          <div className="max-w-6xl mx-auto space-y-2.5">
            {/* 5 Interactive Pipeline Step Buttons */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {PIPELINE_STEPS.map((label, idx) => {
                const done = activePipelineStep > idx
                const current = activePipelineStep === idx
                return (
                  <div
                    key={label}
                    className={`px-3 py-2 rounded-lg border text-[11px] font-semibold flex items-center gap-2 transition-colors ${
                      done
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : current
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800 animate-pulse'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                        done
                          ? 'bg-white text-emerald-700'
                          : current
                            ? 'border-2 border-emerald-600 border-t-transparent animate-spin'
                            : 'bg-white border border-slate-300 text-slate-600'
                      }`}
                    >
                      {done ? '✓' : current ? '' : idx + 1}
                    </span>
                    <span className="truncate">{label}</span>
                  </div>
                )
              })}
            </div>

            {/* Quick-test preset chips */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {SAMPLE_PROMPTS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={loading}
                    onClick={() => handleRunDemo(preset)}
                    className="text-[11px] px-2.5 py-1 rounded-md bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-200 text-slate-700 transition-colors"
                  >
                    <strong className="text-emerald-800">{preset.tag}</strong> {preset.label}
                  </button>
                ))}
              </div>
              {result && !loading && (
                <span className="text-[11px] text-slate-500">
                  {(result.total_latency_ms / 1000).toFixed(1)}s total
                </span>
              )}
            </div>

            {/* Query Composer (Enter to submit, Shift+Enter for newline) */}
            <div className="flex flex-wrap items-end gap-2.5">
              <textarea
                rows={1}
                value={query}
                disabled={loading}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    handleSubmit()
                  }
                }}
                placeholder="Ask a question to evaluate across models... (Enter to submit, Shift+Enter for newline)"
                className="flex-1 min-w-[220px] resize-none bg-white text-slate-900 rounded-xl px-4 py-2.5 border border-slate-300 focus:outline-none focus:border-emerald-600 text-sm disabled:bg-slate-50"
              />
              <button
                type="button"
                onClick={() => handleSubmit()}
                disabled={loading || !enabledModels.length || !query.trim()}
                className="bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white px-6 py-2.5 rounded-xl font-semibold transition-colors text-sm"
              >
                {loading ? `Evaluating (${elapsedSeconds}s)` : '→ Evaluate query'}
              </button>
              {loading && (
                <button
                  type="button"
                  onClick={cancelQuery}
                  className="border border-slate-300 rounded-xl px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
              )}
            </div>

            {/* Footer Status Badge */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div
                className={`px-3 py-1 rounded-lg border font-medium flex items-center gap-2 ${
                  allStepsCompleted
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-slate-50 border-slate-200 text-slate-500'
                }`}
              >
                <span className={allStepsCompleted ? 'text-emerald-700 font-bold' : ''}>
                  {allStepsCompleted ? '✓' : '🛡'}
                </span>
                <span>
                  TrustFusion / Dynamic RAG research system{' '}
                  <strong>{allStepsCompleted ? 'All Checks Completed' : loading ? 'Evaluating...' : 'Awaiting query'}</strong>
                </span>
              </div>
              <span className="text-slate-500">
                {enabledModels.length} models selected • {routingMode}
              </span>
            </div>
          </div>
        </footer>
      </div>

      {/* Formula Info Modal */}
      {showFormulaModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">TrustFusion Scoring Methodology</h3>
              <button
                type="button"
                onClick={() => setShowFormulaModal(false)}
                className="text-slate-400 hover:text-slate-700 text-sm font-bold"
              >
                ✕
              </button>
            </div>
            <div className="text-xs text-slate-700 space-y-2.5 leading-relaxed">
              <p>
                <strong>Composite Trust Score:</strong>{' '}
                <code className="bg-slate-100 px-1.5 py-0.5 rounded">
                  0.40 × Consensus (C) + 0.40 × Verification (V) + 0.20 × Similarity (S)
                </code>
              </p>
              <p>
                <strong>Weighted Consensus Voting:</strong> Active models are clustered by pairwise cosine similarity (≥ 38% avg similarity) and weighted by historical calibration reliability derived from past verified runs.
              </p>
              <p>
                <strong>Safety Caps:</strong> Any contradicted claim caps score at <code>45.0%</code> (Red); verification below <code>35%</code> caps at <code>49.0%</code>; insufficient-evidence dominance caps at <code>75.0%</code> (Amber).
              </p>
              <p>
                <strong>Post-Synthesis Re-Verification:</strong> Excluded contradicted claims are removed and synthesized claims are re-verified against retrieved chunks to report exact pre/post grounding delta.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Custom Knowledge Ingestion Modal */}
      {showKbModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Local FAISS Knowledge Base Ingestion</h3>
                <p className="text-xs text-slate-500">
                  Index custom articles, notes, or new facts so TrustFusion verifies models against your supplied knowledge.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowKbModal(false)}
                className="text-slate-400 hover:text-slate-700 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleIngestKb} className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">Article / Fact Title *</label>
                  <input
                    type="text"
                    required
                    value={kbForm.title}
                    onChange={(e) => setKbForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="e.g., TrustFusion 2026 Release Note"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">Source Tag</label>
                  <input
                    type="text"
                    value={kbForm.source_tag}
                    onChange={(e) => setKbForm((f) => ({ ...f, source_tag: e.target.value }))}
                    placeholder="e.g., Internal Policy / Lab Note"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Reference URL (optional)</label>
                <input
                  type="text"
                  value={kbForm.url}
                  onChange={(e) => setKbForm((f) => ({ ...f, url: e.target.value }))}
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Factual Passage / Article Text *</label>
                <textarea
                  rows={4}
                  required
                  value={kbForm.text}
                  onChange={(e) => setKbForm((f) => ({ ...f, text: e.target.value }))}
                  placeholder="Paste factual text or new developments to index into Local FAISS..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-emerald-700 font-medium">{kbMessage}</span>
                <button
                  type="submit"
                  disabled={kbSaving}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                >
                  {kbSaving ? 'Indexing...' : 'Index into Local FAISS'}
                </button>
              </div>
            </form>

            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-800">Indexed Documents ({kbDocs.length})</p>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {kbDocs.map((doc) => (
                  <div key={doc.id} className="p-3 rounded-lg border border-slate-200 bg-white flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{doc.title}</span>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${doc.is_custom ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                          {doc.is_custom ? doc.source_tag : 'Built-in'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 line-clamp-2 mt-1">{doc.text}</p>
                    </div>
                    {doc.is_custom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteKb(doc.id)}
                        className="text-xs text-red-600 hover:text-red-800 font-semibold shrink-0"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
