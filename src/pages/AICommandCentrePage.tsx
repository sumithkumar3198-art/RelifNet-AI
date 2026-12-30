import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  RefreshCw,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { AICommandChatReply, AICommandSummary, AnalyticsSummary } from '../types/domain';
import { DecisionSupportNote, PageHeader, StatMetric } from '../components/ui/Primitives';
import { formatDateTime } from '../utils/format';

interface ChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  reply?: AICommandChatReply;
}

const SUGGESTED_QUESTIONS = [
  'Which area has the highest number of pending medical requests?',
  'Which resources are currently insufficient?',
  'Summarise the latest incident reports.',
  'Which regions have the highest concentration of verified incidents?',
];

export function AICommandCentrePage() {
  const { pushToast, subscribeWS } = useAuth();
  const [summary, setSummary] = useState<AICommandSummary | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [chat, setChat] = useState<ChatEntry[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask any operational question about recorded incidents, pending medical queues, resource shortages, or verified regions. Answers are grounded strictly in current ReliefNet data.',
    },
  ]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, anaRes] = await Promise.all([
        api.getIntelligenceSummary(),
        api.getAnalyticsSummary(),
      ]);
      setSummary(sumRes.summary);
      setAnalytics(anaRes.summary);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to load AI briefing.', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    return subscribeWS((msg) => {
      if (
        msg.type === 'incident:created' ||
        msg.type === 'incident:updated' ||
        msg.type === 'resource:updated' ||
        msg.type === 'assignment:created'
      ) {
        void loadData();
      }
    });
  }, [loadData, subscribeWS]);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || asking) return;
    setAsking(true);
    setQuestion('');
    setChat((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: trimmed }]);
    try {
      const res = await api.askIntelligenceChat(trimmed);
      setChat((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.reply.answer,
          reply: res.reply,
        },
      ]);
    } catch (err) {
      setChat((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Unable to generate grounded response.',
        },
      ]);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Command Centre"
        subtitle="Situation briefings, shortage alerts, and operational Q&A."
        action={
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Briefing
          </button>
        }
      />

      <DecisionSupportNote />

      {summary && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <StatMetric label="Total Reports" value={summary.metricsSnapshot.totalIncidents} />
            <StatMetric
              label="Active Incidents"
              value={summary.metricsSnapshot.activeIncidents}
              tone="warning"
            />
            <StatMetric
              label="Critical Active"
              value={summary.metricsSnapshot.criticalActive}
              tone="danger"
            />
            <StatMetric
              label="Verified Incidents"
              value={summary.metricsSnapshot.verifiedIncidents}
              tone="success"
            />
            <StatMetric
              label="Pending Verification"
              value={summary.pendingVerificationCount}
              tone="warning"
              sublabel={`${summary.metricsSnapshot.pendingDuplicates} duplicate flags`}
            />
          </div>

          {/* Executive Briefing Banner */}
          <div className="bg-[#163B2B] text-white rounded-md p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#86EFAC]">
                <BrainCircuit className="w-4 h-4" />
                AI-Generated Situation Summary
              </div>
              <span className="text-[11px] font-mono text-emerald-100/75">
                {summary.mode === 'gemini_live' ? 'GEMINI LIVE' : 'GROUNDED LOCAL ENGINE'} · Updated{' '}
                {formatDateTime(summary.generatedAt)}
              </span>
            </div>
            <p className="text-sm sm:text-base text-emerald-50 leading-relaxed max-w-4xl">
              {summary.executiveSummary}
            </p>
          </div>
        </>
      )}

      {/* Main Split: Analytics & Alerts + Conversational Q&A */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 space-y-6">
          {/* Category Distribution */}
          <div className="bg-white border border-emerald-950/10 rounded-md p-5">
            <h2 className="text-sm font-semibold text-[#163B2B]">Incident Category Distribution</h2>
            <p className="text-xs text-slate-500 mt-0.5">Live counts across current application records</p>
            <div className="h-[220px] mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={(analytics?.byCategory || []).map((item) => ({
                    name: item.category.replace(' Assistance', '').replace(' Damage', ''),
                    count: item.count,
                  }))}
                  layout="vertical"
                  margin={{ left: 12, right: 16 }}
                >
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={96} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                    {(analytics?.byCategory || []).map((entry, idx) => (
                      <Cell key={entry.category} fill={idx === 0 ? '#163B2B' : idx === 1 ? '#15803D' : '#22C55E'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Resource Shortages */}
          <div className="bg-white border border-emerald-950/10 rounded-md p-5">
            <h2 className="text-sm font-semibold text-[#163B2B] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#F97316]" />
              Resource Shortages
            </h2>
            <div className="mt-3 divide-y divide-slate-100">
              {(summary?.shortages || []).length === 0 ? (
                <p className="text-xs text-slate-500 py-2">No shortages detected from current records.</p>
              ) : (
                (summary?.shortages || []).map((s) => (
                  <div key={s.category} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1F2937]">{s.category}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        Demand: <span className="font-mono">{s.demandUnits}</span> · Available:{' '}
                        <span className="font-mono">{s.availableUnits}</span>
                        {s.affectedRegions.length > 0 ? ` · ${s.affectedRegions.slice(0, 2).join(', ')}` : ''}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-mono font-semibold whitespace-nowrap ${
                        s.severity === 'CRITICAL'
                          ? 'text-[#B91C1C]'
                          : s.severity === 'WARNING'
                            ? 'text-[#C2410C]'
                            : 'text-[#15803D]'
                      }`}
                    >
                      {s.deficitUnits > 0 ? `-${s.deficitUnits} short` : 'Nominal'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Emerging Patterns & Recommended Actions */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white border border-emerald-950/10 rounded-md p-5">
              <h2 className="text-xs font-semibold text-[#163B2B] flex items-center gap-1.5 mb-3">
                <ShieldAlert className="w-4 h-4 text-[#EAB308]" />
                Emerging Patterns
              </h2>
              <ul className="space-y-2 text-xs text-slate-600 leading-relaxed">
                {(summary?.emergingPatterns || []).map((pat, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="w-1.5 h-1.5 bg-[#EAB308] rounded-sm mt-1.5 shrink-0" />
                    <span>{pat}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="bg-white border border-emerald-950/10 rounded-md p-5">
              <h2 className="text-xs font-semibold text-[#163B2B] flex items-center gap-1.5 mb-3">
                <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
                Recommended Actions
              </h2>
              <ul className="space-y-2 text-xs text-slate-600 leading-relaxed">
                {(summary?.recommendedActions || []).map((act, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="w-1.5 h-1.5 bg-[#15803D] rounded-sm mt-1.5 shrink-0" />
                    <span>{act}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {/* Right: Conversational Grounded Q&A */}
        <div className="lg:col-span-6 bg-white border border-emerald-950/10 rounded-md flex flex-col min-h-[540px]">
          <div className="px-5 py-4 border-b border-emerald-950/10">
            <h2 className="text-sm font-semibold text-[#163B2B]">
              Conversational Intelligence Console
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every response cites grounded facts from active ReliefNet records.
            </p>
          </div>

          <div className="px-5 py-3 bg-[#F1F8F2] border-b border-emerald-950/10 flex flex-wrap gap-2">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => submitQuestion(q)}
                disabled={asking}
                className="text-[11px] font-medium text-[#166534] bg-white border border-emerald-950/15 hover:border-[#15803D] px-2.5 py-1.5 rounded-md transition-colors text-left"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {chat.map((entry) => (
              <div
                key={entry.id}
                className={`flex ${entry.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-md px-4 py-3 text-sm leading-relaxed ${
                    entry.role === 'user'
                      ? 'bg-[#163B2B] text-white'
                      : 'bg-[#F1F8F2] text-[#1F2937] border border-emerald-950/10'
                  }`}
                >
                  <p className="whitespace-pre-line">{entry.text}</p>
                  {entry.reply && (
                    <div className="mt-3 pt-2.5 border-t border-emerald-950/10 space-y-1.5">
                      {entry.reply.groundedFacts.length > 0 && (
                        <div className="text-[11px] text-[#166534] space-y-1">
                          <p className="font-semibold">Grounded data points:</p>
                          {entry.reply.groundedFacts.map((fact, idx) => (
                            <p key={idx} className="font-mono text-[10px]">
                              · {fact}
                            </p>
                          ))}
                        </div>
                      )}
                      <p className="text-[10px] text-slate-500">
                        {entry.reply.mode === 'gemini_live' ? 'Gemini Live' : 'Grounded Local Engine'} ·{' '}
                        {entry.reply.caveat}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {asking && (
              <div className="text-xs text-slate-500 animate-pulse">
                Analysing verified incident & resource records…
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuestion(question);
            }}
            className="p-4 border-t border-emerald-950/10 flex items-center gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about pending medical requests, shortages, or verified regions…"
              className="flex-1 text-sm bg-[#F1F8F2] border border-emerald-950/15 rounded-md px-3.5 py-2.5 text-[#1F2937] focus:outline-none focus:border-[#15803D]"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              Ask
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
