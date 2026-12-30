import React, { useEffect, useState } from 'react';
import { CheckCircle2, Sparkles, AlertTriangle } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { AIAnalysisResult, Incident, SupportedLanguage } from '../types/domain';
import { DecisionSupportNote, PageHeader, PriorityLabel } from '../components/ui/Primitives';

interface AIAnalysisPageProps {
  initialIncidentId?: string | null;
}

const EXAMPLES: Array<{ label: string; lang: SupportedLanguage; text: string }> = [
  {
    label: 'Medical + Water (English)',
    lang: 'en',
    text: 'I am stranded in a flooded area with my family. We need drinking water and medical assistance.',
  },
  {
    label: 'Road Flood (No Medical)',
    lang: 'en',
    text: 'Water has entered the main road near Uppal Depot junction and traffic is blocked.',
  },
  {
    label: 'Hindi Emergency',
    lang: 'hi',
    text: 'तेज बारिश में दीवार गिर गई है। सिकंदराबाद क्षेत्र में 6 बुजुर्ग लोगों को सुरक्षित आश्रय और कंबल की जरूरत है।',
  },
  {
    label: 'Telugu Rescue',
    lang: 'te',
    text: 'బస్తీలో వరద నీరు పెరుగుతోంది. 8 మంది పైకప్పుపై చిక్కుకున్నారు. రక్షణ పడవ కావాలి.',
  },
];

export function AIAnalysisPage({ initialIncidentId }: AIAnalysisPageProps) {
  const { user, demoMode, aiLiveAvailable, pushToast } = useAuth();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>('');
  const [text, setText] = useState(EXAMPLES[0].text);
  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [useDemoFallback, setUseDemoFallback] = useState<boolean>(!aiLiveAvailable || demoMode);
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState<AIAnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getIncidents()
      .then((res) => {
        setIncidents(res.incidents);
        if (initialIncidentId) {
          const found = res.incidents.find((i) => i.id === initialIncidentId);
          if (found) {
            setSelectedIncidentId(found.id);
            setText(found.description);
            setLanguage(found.language);
            setAnalysis(found.aiAnalysis);
          }
        }
      })
      .catch(() => {
        // Ignore non-blocking load error
      });
  }, [initialIncidentId]);

  const handleAnalyze = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.analyzeText({
        text,
        language,
        preferDemoMode: useDemoFallback,
      });
      setAnalysis(res.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyse text.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectIncident = (id: string) => {
    setSelectedIncidentId(id);
    const inc = incidents.find((i) => i.id === id);
    if (inc) {
      setText(inc.description);
      setLanguage(inc.language);
      setAnalysis(inc.aiAnalysis);
    }
  };

  const handleVerifyFromAI = async () => {
    if (!selectedIncidentId || !analysis || user?.role !== 'admin') return;
    try {
      await api.verifyIncident(selectedIncidentId, {
        verificationStatus: 'Verified',
        overrideCategory: analysis.category,
        overridePriority: analysis.priority_recommendation,
        note: 'Admin reviewed and verified AI triage recommendation.',
      });
      pushToast(`Incident ${selectedIncidentId} verified with AI recommendation`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Verification failed.', 'error');
    }
  };

  const jsonPreview = analysis
    ? JSON.stringify(
        {
          category: analysis.category,
          additional_needs: analysis.additional_needs,
          priority_recommendation: analysis.priority_recommendation,
          location: analysis.location,
          people_affected: analysis.people_affected,
          confidence: analysis.confidence,
          requires_human_verification: analysis.requires_human_verification,
        },
        null,
        2
      )
    : '';

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Emergency Analysis"
        subtitle="Structured classification, priority suggestions, and missing-field checks."
      />

      <DecisionSupportNote text="All AI outputs are recommendations requiring human verification." />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Input Console */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-6 space-y-4">
          <h2 className="text-sm font-semibold text-[#101B2D]">Emergency Text Input</h2>

          {incidents.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Load Existing Incident (Optional)
              </label>
              <select
                value={selectedIncidentId}
                onChange={(e) => handleSelectIncident(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30"
              >
                <option value="">Custom free-text analysis</option>
                {incidents.map((inc) => (
                  <option key={inc.id} value={inc.id}>
                    {inc.id} — {inc.title.slice(0, 48)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <p className="text-xs font-medium text-slate-600 mb-2">Quick Test Scenarios</p>
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => {
                    setSelectedIncidentId('');
                    setText(ex.text);
                    setLanguage(ex.lang);
                  }}
                  className="px-2.5 py-1 text-xs font-medium bg-[#F5F7FA] border border-slate-200 rounded hover:border-[#3B82F6] text-slate-700 transition-colors"
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleAnalyze} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Report Text (English, Hindi, or Telugu)
              </label>
              <textarea
                rows={5}
                required
                minLength={5}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30 focus:border-[#3B82F6]"
              />
            </div>

            <div className="flex items-center justify-between text-xs text-slate-600">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useDemoFallback}
                  onChange={(e) => setUseDemoFallback(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Force local NLP fallback (Demo Mode)
              </label>
              <span className="font-mono text-[11px] text-slate-500">
                {aiLiveAvailable ? 'Gemini key present' : 'Fallback only'}
              </span>
            </div>

            {error && (
              <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#101B2D] rounded-md hover:bg-[#172B4D] disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4" />
              {loading ? 'Analysing report...' : 'Run Classification & Priority Engine'}
            </button>
          </form>
        </div>

        {/* Structured Output Panel */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-sm font-semibold text-[#101B2D]">Structured AI Recommendation</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Requires authorised human verification before resource assignment.
              </p>
            </div>
            {analysis && (
              <span className="text-[11px] font-mono text-slate-600">
                {analysis.analysis_mode === 'gemini_live' ? `Live: ${analysis.model_used}` : 'Demo Fallback Engine'}
              </span>
            )}
          </div>

          {!analysis ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              Select a scenario or enter emergency text on the left, then click Run Classification.
            </p>
          ) : (
            <div className="mt-5 space-y-5">
              {analysis.fallback_reason && (
                <div className="flex items-start gap-2 p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{analysis.fallback_reason}</span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-slate-100">
                <div>
                  <p className="text-xs text-slate-500">Category</p>
                  <p className="text-sm font-semibold text-[#101B2D] mt-0.5">{analysis.category}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Priority Rec.</p>
                  <div className="mt-1">
                    <PriorityLabel priority={analysis.priority_recommendation} />
                  </div>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Location</p>
                  <p className="text-xs font-mono text-slate-800 mt-1">
                    {analysis.location ?? 'null'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Confidence</p>
                  <p className="text-sm font-mono font-semibold text-[#101B2D] mt-0.5 tabular-nums">
                    {Math.round(analysis.confidence * 100)}%
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700">Priority Explanation</p>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                  {analysis.priority_reasoning}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-semibold text-slate-700">Key Details Extracted</p>
                  <ul className="mt-1.5 space-y-1 text-xs text-slate-600 list-disc pl-4">
                    {analysis.key_details.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                    {analysis.additional_needs.length > 0 && (
                      <li>Additional needs: {analysis.additional_needs.join(', ')}</li>
                    )}
                    {analysis.people_affected !== null && (
                      <li>People affected: {analysis.people_affected}</li>
                    )}
                  </ul>
                </div>

                <div>
                  <p className="text-xs font-semibold text-[#B45309]">Missing Information to Clarify</p>
                  {analysis.missing_information.length === 0 ? (
                    <p className="text-xs text-slate-500 mt-1.5">No critical missing fields detected.</p>
                  ) : (
                    <ul className="mt-1.5 space-y-1 text-xs text-slate-600 list-disc pl-4">
                      {analysis.missing_information.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {analysis.uncertainty_note && (
                <p className="text-xs text-slate-600 bg-[#F5F7FA] border border-slate-200 rounded-md p-3">
                  <strong>Uncertainty note:</strong> {analysis.uncertainty_note}
                </p>
              )}

              <div>
                <p className="text-xs font-semibold text-slate-700 mb-1.5">Structured JSON Output</p>
                <pre className="bg-[#101B2D] text-slate-100 text-xs font-mono p-4 rounded-md overflow-x-auto leading-relaxed">
                  {jsonPreview}
                </pre>
              </div>

              {user?.role === 'admin' && selectedIncidentId && (
                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={handleVerifyFromAI}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#22C55E] hover:bg-[#16A34A] rounded-md transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Verify Incident {selectedIncidentId}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
