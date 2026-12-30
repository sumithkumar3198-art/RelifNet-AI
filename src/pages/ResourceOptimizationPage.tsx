import React, { useCallback, useEffect, useState } from 'react';
import { Check, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { OptimizationPlan, OptimizationStrategy } from '../types/domain';
import { DecisionSupportNote, EmptyState, PageHeader, PriorityLabel, StatMetric } from '../components/ui/Primitives';

const STRATEGIES: Array<{ id: OptimizationStrategy; label: string; desc: string }> = [
  {
    id: 'balanced',
    label: 'Balanced',
    desc: 'Weights urgency, category alignment, and travel distance equally.',
  },
  {
    id: 'priority_first',
    label: 'Priority First',
    desc: 'Protects Critical and High priority requests before shorter distances.',
  },
  {
    id: 'nearest_distance',
    label: 'Nearest Distance',
    desc: 'Minimises estimated travel distance for rapid field arrival.',
  },
];

export function ResourceOptimizationPage() {
  const { user, pushToast } = useAuth();
  const [plans, setPlans] = useState<OptimizationPlan[]>([]);
  const [activePlanId, setActivePlanId] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<OptimizationStrategy>('balanced');
  const [generating, setGenerating] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);

  const loadPlans = useCallback(async () => {
    try {
      const res = await api.getOptimizationPlans();
      setPlans(res.plans);
      if (!activePlanId && res.plans.length > 0) {
        setActivePlanId(res.plans[0].planId);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to load optimisation plans.', 'error');
    }
  }, [activePlanId, pushToast]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const activePlan = plans.find((p) => p.planId === activePlanId) || plans[0] || null;

  const handleGenerate = async (strat: OptimizationStrategy = strategy) => {
    setGenerating(true);
    try {
      const res = await api.generateOptimizationPlan(strat);
      setPlans((prev) => [res.plan, ...prev]);
      setActivePlanId(res.plan.planId);
      pushToast(`Generated ${strat.replace('_', ' ')} allocation plan.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Plan generation failed.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleDecision = async (allocId: string, decision: 'Approved' | 'Rejected') => {
    if (!activePlan) return;
    setDecidingId(allocId);
    try {
      const res = await api.decideOptimizationAllocation(activePlan.planId, allocId, decision);
      setPlans((prev) => prev.map((p) => (p.planId === res.plan.planId ? res.plan : p)));
      pushToast(
        decision === 'Approved'
          ? 'Allocation approved and assignment recorded.'
          : 'Allocation proposal rejected.',
        decision === 'Approved' ? 'success' : 'info'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not apply decision.', 'error');
    } finally {
      setDecidingId(null);
    }
  };

  const isAdmin = user?.role === 'admin';

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Resource Optimisation Engine"
        subtitle="Strategy-ranked allocation plans with approval controls."
      />

      <DecisionSupportNote />

      {/* Strategy Controls */}
      <div className="bg-white border border-emerald-950/10 rounded-md p-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {STRATEGIES.map((st) => {
            const active = strategy === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setStrategy(st.id)}
                className={`text-left p-4 rounded-md border transition-colors ${
                  active
                    ? 'bg-[#163B2B] text-white border-[#163B2B]'
                    : 'bg-[#F1F8F2] text-[#1F2937] border-emerald-950/10 hover:border-[#15803D]'
                }`}
              >
                <p className={`text-sm font-semibold ${active ? 'text-[#86EFAC]' : 'text-[#163B2B]'}`}>
                  {st.label}
                </p>
                <p className={`text-xs mt-1 leading-relaxed ${active ? 'text-emerald-100/80' : 'text-slate-600'}`}>
                  {st.desc}
                </p>
              </button>
            );
          })}
        </div>

        <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleGenerate(strategy)}
              disabled={generating}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-60"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {generating ? 'Optimising…' : 'Generate Allocation Plan'}
            </button>
            {plans.length > 1 && (
              <span className="text-xs text-slate-500">
                {plans.length} saved plan(s) available for comparison
              </span>
            )}
          </div>

          {plans.length > 0 && (
            <select
              value={activePlan?.planId || ''}
              onChange={(e) => setActivePlanId(e.target.value)}
              aria-label="Select saved optimisation plan"
              className="text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md px-3 py-2 text-[#1F2937]"
            >
              {plans.map((p) => (
                <option key={p.planId} value={p.planId}>
                  {p.planId} · {p.strategy.replace('_', ' ')} ({p.coveragePercent}% coverage)
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {!activePlan ? (
        <div className="bg-white border border-emerald-950/10 rounded-md p-8">
          <EmptyState
            title="No optimisation plan generated yet"
            description="Select a strategy above to generate an allocation plan."
          />
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatMetric
              label="Strategy"
              value={activePlan.strategy.replace('_', ' ').toUpperCase()}
              sublabel={activePlan.planId}
            />
            <StatMetric
              label="Proposed Allocations"
              value={activePlan.totalAllocations}
              tone="info"
            />
            <StatMetric
              label="Demand Coverage"
              value={`${activePlan.coveragePercent}%`}
              tone="success"
            />
            <StatMetric
              label="Avg Distance"
              value={activePlan.averageDistanceKm !== null ? `${activePlan.averageDistanceKm} km` : 'N/A'}
              sublabel="Straight-line haversine"
            />
          </div>

          {/* Shortage vs Availability Chart + Strategy Comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-emerald-950/10 rounded-md p-5">
              <h2 className="text-sm font-semibold text-[#163B2B] flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#15803D]" />
                Demand vs Available Units by Category
              </h2>
              <div className="h-[240px] mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={activePlan.shortages.map((s) => ({
                      name: s.category.replace(' Supplies', '').replace(' Teams', ''),
                      demand: s.demandUnits,
                      available: s.availableUnits,
                    }))}
                    margin={{ left: -12, right: 8 }}
                  >
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="demand" name="Estimated Demand" fill="#F97316" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="available" name="Available Units" fill="#15803D" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-emerald-950/10 rounded-md p-5">
              <h2 className="text-sm font-semibold text-[#163B2B] mb-2">Strategy Comparison</h2>
              <p className="text-xs text-slate-500 mb-3">{activePlan.explanation}</p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-[#F1F8F2] border-b border-emerald-950/10 text-slate-600">
                      <th className="py-2 px-2.5">Plan</th>
                      <th className="py-2 px-2.5">Strategy</th>
                      <th className="py-2 px-2.5 text-right">Cov.</th>
                      <th className="py-2 px-2.5 text-right">Dist.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {plans.slice(0, 5).map((p) => (
                      <tr
                        key={p.planId}
                        onClick={() => setActivePlanId(p.planId)}
                        className={`cursor-pointer ${p.planId === activePlan.planId ? 'bg-emerald-50/70' : 'hover:bg-slate-50'}`}
                      >
                        <td className="py-2 px-2.5 font-mono text-[11px]">{p.planId}</td>
                        <td className="py-2 px-2.5 capitalize">{p.strategy.replace('_', ' ')}</td>
                        <td className="py-2 px-2.5 text-right font-mono">{p.coveragePercent}%</td>
                        <td className="py-2 px-2.5 text-right font-mono">
                          {p.averageDistanceKm !== null ? `${p.averageDistanceKm} km` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Recommendations Table */}
          <div className="bg-white border border-emerald-950/10 rounded-md overflow-hidden">
            <div className="px-5 py-4 border-b border-emerald-950/10">
              <h2 className="text-base font-semibold text-[#163B2B]">
                Explainable Allocation Proposals ({activePlan.allocations.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isAdmin
                  ? 'Approve proposals to create official assignments, or reject them with zero inventory impact.'
                  : 'Read-only preview. Administrator role is required to approve or reject allocations.'}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F1F8F2] border-b border-emerald-950/10 text-slate-600">
                    <th className="py-2.5 px-4">Incident</th>
                    <th className="py-2.5 px-4">Priority</th>
                    <th className="py-2.5 px-4">Matched Resource</th>
                    <th className="py-2.5 px-4">Score / Distance</th>
                    <th className="py-2.5 px-4">Rationale</th>
                    <th className="py-2.5 px-4 text-right">Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activePlan.allocations.map((a) => (
                    <tr key={a.id} className="hover:bg-[#F1F8F2]/50">
                      <td className="py-3 px-4 min-w-[180px]">
                        <p className="font-mono text-[11px] text-slate-500">
                          {a.incidentId} · {a.incidentRegion}
                        </p>
                        <p className="font-medium text-[#1F2937] mt-0.5">{a.incidentTitle}</p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <PriorityLabel priority={a.incidentPriority} />
                      </td>
                      <td className="py-3 px-4 min-w-[170px]">
                        <p className="font-semibold text-[#163B2B]">{a.resourceName}</p>
                        <p className="text-[11px] text-slate-500">
                          {a.quantityToAllocate} {a.unit} · {a.resourceCategory}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        <span className="text-[#15803D] font-semibold">{Math.round(a.objectiveScore * 100)}%</span>
                        <span className="text-slate-400"> · </span>
                        <span className="text-slate-600">
                          {a.distanceKm !== null ? `${a.distanceKm} km` : 'No GPS'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 max-w-[260px] leading-relaxed">
                        {a.explanation}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {a.status !== 'Proposed' ? (
                          <span
                            className={`font-semibold ${
                              a.status === 'Approved' ? 'text-[#15803D]' : 'text-slate-500'
                            }`}
                          >
                            {a.status}
                          </span>
                        ) : isAdmin ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={decidingId === a.id}
                              onClick={() => handleDecision(a.id, 'Approved')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#15803D] text-white rounded hover:bg-[#166534] disabled:opacity-50"
                            >
                              <Check className="w-3 h-3" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={decidingId === a.id}
                              onClick={() => handleDecision(a.id, 'Rejected')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50 disabled:opacity-50"
                            >
                              <X className="w-3 h-3" />
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">Pending</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
