import React, { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { AnalyticsSummary } from '../types/domain';
import { DecisionSupportNote, PageHeader, StatMetric } from '../components/ui/Primitives';

const PRIORITY_COLORS: Record<string, string> = {
  CRITICAL: '#EF4444',
  HIGH: '#F59E0B',
  MEDIUM: '#3B82F6',
  LOW: '#64748B',
};

export function AnalyticsPage() {
  const { user, subscribeWS, pushToast } = useAuth();
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const loadAnalytics = useCallback(async () => {
    try {
      const res = await api.getAnalyticsSummary();
      setSummary(res.summary);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    return subscribeWS((msg) => {
      if (
        msg.type === 'incident:created' ||
        msg.type === 'incident:updated' ||
        msg.type === 'resource:created' ||
        msg.type === 'resource:updated' ||
        msg.type === 'assignment:created'
      ) {
        loadAnalytics();
      }
    });
  }, [subscribeWS, loadAnalytics]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await api.downloadAnalyticsCsv();
      pushToast('Exported incident records to CSV', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Export failed.', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics & Reports"
        subtitle="Aggregated operational metrics from current records."
        action={
          user?.role === 'admin' && (
            <button
              type="button"
              disabled={exporting}
              onClick={handleExport}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#101B2D] rounded-md hover:bg-[#172B4D] disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              {exporting ? 'Exporting...' : 'Export CSV Report'}
            </button>
          )
        }
      />

      <DecisionSupportNote text="SAMPLE DATA: Charts reflect demonstration records updated in real time." />

      {loading || !summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 bg-slate-100 rounded-md animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
            <StatMetric label="Total Reports" value={summary.totals.totalReports} />
            <StatMetric label="Verified" value={summary.totals.verifiedIncidents} tone="success" />
            <StatMetric label="Pending Review" value={summary.totals.pendingVerification} tone="warning" />
            <StatMetric label="Active" value={summary.totals.activeIncidents} tone="info" />
            <StatMetric label="Resolved" value={summary.totals.resolvedIncidents} tone="success" />
            <StatMetric label="Ready Resources" value={summary.totals.availableResources} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Chart 1: Reports by Category */}
            <div className="bg-white border border-slate-200 rounded-md p-5">
              <h2 className="text-sm font-semibold text-[#101B2D] mb-1">
                1. Emergency reports by category
              </h2>
              <p className="text-xs text-slate-500 mb-4">Count of all recorded incidents per primary triage category</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={summary.byCategory} margin={{ top: 8, right: 12, left: -16, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#475569' }} interval={0} angle={-18} textAnchor="end" height={54} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Reports" fill="#172B4D" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Chart 2: Incidents over time */}
            <div className="bg-white border border-slate-200 rounded-md p-5">
              <h2 className="text-sm font-semibold text-[#101B2D] mb-1">
                2. Incidents over time
              </h2>
              <p className="text-xs text-slate-500 mb-4">Cumulative reported, active, and resolved trend (illustrative timeline)</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={summary.overTime} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Area type="monotone" dataKey="reported" name="Reported" stroke="#101B2D" fill="#101B2D" fillOpacity={0.12} />
                    <Area type="monotone" dataKey="active" name="Active" stroke="#F59E0B" fill="#F59E0B" fillOpacity={0.15} />
                    <Area type="monotone" dataKey="resolved" name="Resolved" stroke="#22C55E" fill="#22C55E" fillOpacity={0.18} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Chart 3: Priority Distribution */}
            <div className="bg-white border border-slate-200 rounded-md p-5">
              <h2 className="text-sm font-semibold text-[#101B2D] mb-1">
                3. Priority recommendation distribution
              </h2>
              <p className="text-xs text-slate-500 mb-4">Breakdown of AI/human-reviewed priority tiers</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={summary.byPriority}
                      dataKey="count"
                      nameKey="priority"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={88}
                      paddingAngle={2}
                    >
                      {summary.byPriority.map((entry) => (
                        <Cell key={entry.priority} fill={PRIORITY_COLORS[entry.priority] || '#64748B'} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Chart 4: Resource Availability */}
            <div className="bg-white border border-slate-200 rounded-md p-5">
              <h2 className="text-sm font-semibold text-[#101B2D] mb-1">
                4. Resource availability by category
              </h2>
              <p className="text-xs text-slate-500 mb-4">Quantity units across available, limited, and deployed statuses</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={summary.resourcesByCategory} margin={{ top: 8, right: 12, left: -10, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#475569' }} interval={0} angle={-18} textAnchor="end" height={54} />
                    <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="available" name="Available" stackId="a" fill="#22C55E" />
                    <Bar dataKey="limited" name="Limited" stackId="a" fill="#F59E0B" />
                    <Bar dataKey="deployed" name="Deployed" stackId="a" fill="#3B82F6" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Chart 5: Status Distribution */}
            <div className="bg-white border border-slate-200 rounded-md p-5">
              <h2 className="text-sm font-semibold text-[#101B2D] mb-1">
                5. Incident status distribution
              </h2>
              <p className="text-xs text-slate-500 mb-4">Incidents distributed across all six workflow stages</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={summary.byStatus} layout="vertical" margin={{ top: 6, right: 16, left: 26, bottom: 6 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis type="category" dataKey="status" tick={{ fontSize: 11, fill: '#475569' }} width={108} />
                    <Tooltip />
                    <Bar dataKey="count" name="Incidents" fill="#3B82F6" radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Chart 6: Regional Distribution */}
            <div className="bg-white border border-slate-200 rounded-md p-5">
              <h2 className="text-sm font-semibold text-[#101B2D] mb-1">
                6. Regional incident distribution
              </h2>
              <p className="text-xs text-slate-500 mb-4">Total vs resolved incidents per demonstration sector</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={summary.byRegion} margin={{ top: 8, right: 12, left: -16, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="region" tick={{ fontSize: 10, fill: '#475569' }} interval={0} angle={-15} textAnchor="end" height={50} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="count" name="Total" fill="#101B2D" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="resolved" name="Resolved" fill="#22C55E" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
