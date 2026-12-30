import React, { useCallback, useEffect, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { PredictiveAnalyticsResponse } from '../types/domain';
import { PageHeader, StatMetric } from '../components/ui/Primitives';

export function PredictiveAnalyticsPage() {
  const { pushToast } = useAuth();
  const [horizon, setHorizon] = useState<24 | 48 | 72>(24);
  const [data, setData] = useState<PredictiveAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadForecast = useCallback(async (h: 24 | 48 | 72) => {
    setLoading(true);
    try {
      const res = await api.getPredictiveAnalytics(h);
      setData(res);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to load projections.', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadForecast(horizon);
  }, [horizon, loadForecast]);

  const peakProjected = data
    ? Math.max(...data.series.map((s) => s.predictedIncidents || 0))
    : 0;
  const criticalShortages = data
    ? data.shortageProjections.filter((s) => s.severity === 'CRITICAL').length
    : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Predictive Analytics"
        subtitle="Historical observations with 24, 48, and 72-hour projections."
        action={
          <div className="inline-flex rounded-md border border-emerald-950/15 bg-white p-1">
            {([24, 48, 72] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizon(h)}
                className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
                  horizon === h
                    ? 'bg-[#15803D] text-white'
                    : 'text-slate-600 hover:text-[#163B2B]'
                }`}
              >
                {h}h Horizon
              </button>
            ))}
          </div>
        }
      />

      {data && (
        <div className="px-4 py-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-[#A16207]">
          <strong>Forecast Transparency:</strong> {data.disclaimer} Method: <span className="font-mono">{data.modelMethod}</span>.
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatMetric label="Projection Horizon" value={`${horizon}h`} />
        <StatMetric label="Peak Projected Interval" value={peakProjected} tone="warning" sublabel="Synthetic incident estimate" />
        <StatMetric label="Regions Monitored" value={data?.regionalRisk.length || 0} tone="info" />
        <StatMetric label="Projected Critical Gaps" value={criticalShortages} tone="danger" sublabel="Resource categories" />
      </div>

      {/* Main Historical vs Projected Chart */}
      <div className="bg-white border border-emerald-950/10 rounded-md p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold text-[#163B2B] flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#15803D]" />
              Historical vs Projected Incident Trend ({horizon}h)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Solid emerald line indicates recorded demonstration observations. Dashed orange line and shaded band indicate projected estimates and uncertainty envelope.
            </p>
          </div>
        </div>
        <div className="h-[320px]">
          {loading ? (
            <div className="h-full bg-emerald-50 rounded animate-pulse" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data?.series || []} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area
                  type="monotone"
                  dataKey="upperBound"
                  name="Uncertainty Upper"
                  stroke="none"
                  fill="#F97316"
                  fillOpacity={0.14}
                />
                <Line
                  type="monotone"
                  dataKey="historicalIncidents"
                  name="Historical Observations"
                  stroke="#15803D"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                  connectNulls={false}
                />
                <Line
                  type="monotone"
                  dataKey="predictedIncidents"
                  name="Projected Estimate"
                  stroke="#F97316"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  dot={{ r: 3 }}
                  connectNulls={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Regional Risk & Projected Shortages */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-emerald-950/10 rounded-md overflow-hidden">
          <div className="px-5 py-4 border-b border-emerald-950/10">
            <h2 className="text-sm font-semibold text-[#163B2B]">Regional Risk Projection</h2>
            <p className="text-xs text-slate-500">Comparing observed volume against {horizon}h uncertainty range</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#F1F8F2] border-b border-emerald-950/10 text-slate-600">
                  <th className="py-2.5 px-4">Region</th>
                  <th className="py-2.5 px-4">State</th>
                  <th className="py-2.5 px-4 text-right">Observed</th>
                  <th className="py-2.5 px-4 text-right">Projected</th>
                  <th className="py-2.5 px-4 text-right">Uncertainty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.regionalRisk || []).map((row) => (
                  <tr key={`${row.state}-${row.region}`}>
                    <td className="py-2.5 px-4 font-medium text-[#1F2937]">{row.region}</td>
                    <td className="py-2.5 px-4 text-slate-600">{row.state}</td>
                    <td className="py-2.5 px-4 text-right font-mono">{row.historicalCount}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold text-[#C2410C]">
                      {row.projectedCount}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-500">
                      {row.uncertaintyRange}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-emerald-950/10 rounded-md p-5">
          <h2 className="text-sm font-semibold text-[#163B2B] mb-3">
            Projected Resource Shortages ({horizon}h)
          </h2>
          <div className="divide-y divide-slate-100 text-xs">
            {(data?.shortageProjections || []).map((s) => (
              <div key={s.category} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#1F2937]">{s.category}</p>
                  <p className="text-[11px] text-slate-500">
                    Demand: {s.demandUnits} · Available: {s.availableUnits}
                  </p>
                </div>
                <span
                  className={`font-mono font-semibold ${
                    s.severity === 'CRITICAL'
                      ? 'text-[#B91C1C]'
                      : s.severity === 'WARNING'
                        ? 'text-[#C2410C]'
                        : 'text-[#15803D]'
                  }`}
                >
                  {s.deficitUnits > 0 ? `-${s.deficitUnits}` : 'OK'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
