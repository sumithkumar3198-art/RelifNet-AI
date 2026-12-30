import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  BrainCircuit,
  Compass,
  FileWarning,
  Filter,
  GitMerge,
  Globe2,
  MapPin,
} from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, type EnrichedDuplicate } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type {
  AffectedZone,
  AICommandSummary,
  DisasterAlert,
  Incident,
  ReliefCenter,
  Resource,
  ResponderTrackingPoint,
} from '../types/domain';
import type { AppRoute } from '../layouts/DashboardLayout';
import {
  DecisionSupportNote,
  EmptyState,
  PageHeader,
  PriorityLabel,
  StatMetric,
  StatusLabel,
  VerificationLabel,
} from '../components/ui/Primitives';
import { IncidentMapView } from '../components/maps/IncidentMapView';
import {
  ALL_EMERGENCY_CATEGORIES,
  ALL_INCIDENT_STATUSES,
  ALL_STATES,
  STATE_DISTRICTS,
  formatRelativeTime,
  getRoleLabel,
} from '../utils/format';

interface DashboardPageProps {
  onNavigate: (route: AppRoute, context?: { incidentId?: string }) => void;
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const { user, demoMode, subscribeWS, pushToast } = useAuth();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [alerts, setAlerts] = useState<DisasterAlert[]>([]);
  const [zones, setZones] = useState<AffectedZone[]>([]);
  const [centers, setCenters] = useState<ReliefCenter[]>([]);
  const [duplicates, setDuplicates] = useState<EnrichedDuplicate[]>([]);
  const [aiSummary, setAiSummary] = useState<AICommandSummary | null>(null);
  const [tracking, setTracking] = useState<ResponderTrackingPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // National Dashboard filters
  const [stateFilter, setStateFilter] = useState('ALL');
  const [districtFilter, setDistrictFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const isStaff = user?.role === 'admin' || user?.role === 'responder' || user?.role === 'ngo';

  const loadData = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const [incRes, resRes, alertRes, mapRes] = await Promise.all([
        api.getIncidents(),
        api.getResources(),
        api.getAlerts(),
        api.getMapLayers(),
      ]);
      setIncidents(incRes.incidents);
      setResources(resRes.resources);
      setAlerts(alertRes.alerts);
      setZones(mapRes.affectedZones);
      setCenters(mapRes.reliefCenters);

      if (isStaff) {
        const [sumRes, missionRes] = await Promise.all([
          api.getIntelligenceSummary().catch(() => null),
          api.getMissions().catch(() => null),
        ]);
        if (sumRes) setAiSummary(sumRes.summary);
        if (missionRes) setTracking(missionRes.tracking);
      }
      if (user.role === 'admin' || user.role === 'responder') {
        const dupRes = await api.getDuplicates().catch(() => null);
        if (dupRes) setDuplicates(dupRes.duplicates);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, [isStaff, user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    return subscribeWS((msg) => {
      if (
        msg.type === 'incident:created' ||
        msg.type === 'incident:updated' ||
        msg.type === 'resource:created' ||
        msg.type === 'resource:updated' ||
        msg.type === 'duplicate:created' ||
        msg.type === 'duplicate:updated' ||
        msg.type === 'alert:created' ||
        msg.type === 'simulation:updated'
      ) {
        loadData();
      }
    });
  }, [subscribeWS, loadData]);

  const districtOptions = useMemo(() => {
    if (stateFilter === 'ALL') {
      return Object.values(STATE_DISTRICTS).flat();
    }
    return STATE_DISTRICTS[stateFilter] || [];
  }, [stateFilter]);

  const filteredIncidents = useMemo(() => {
    return incidents.filter((inc) => {
      const incState = inc.state || 'Telangana';
      const incDistrict = inc.district || inc.region;
      if (stateFilter !== 'ALL' && incState !== stateFilter) return false;
      if (districtFilter !== 'ALL' && !incDistrict.toLowerCase().includes(districtFilter.toLowerCase())) return false;
      if (categoryFilter !== 'ALL' && inc.category !== categoryFilter) return false;
      if (priorityFilter !== 'ALL' && inc.priorityRecommendation !== priorityFilter) return false;
      if (statusFilter !== 'ALL' && inc.status !== statusFilter) return false;
      return true;
    });
  }, [categoryFilter, districtFilter, incidents, priorityFilter, stateFilter, statusFilter]);

  const categoryChartData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const inc of filteredIncidents) {
      const key = inc.category.replace(' Assistance', '').replace(' Damage', '');
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [filteredIncidents]);

  if (!user) return null;

  const criticalCount = filteredIncidents.filter(
    (i) => i.priorityRecommendation === 'CRITICAL' && i.status !== 'Resolved'
  ).length;
  const activeCount = filteredIncidents.filter((i) => i.status !== 'Resolved').length;
  const resolvedCount = filteredIncidents.filter((i) => i.status === 'Resolved').length;
  const pendingVerif = filteredIncidents.filter(
    (i) => i.verificationStatus === 'Pending' || i.verificationStatus === 'Flagged'
  ).length;
  const availableRes = resources.filter((r) => r.availabilityStatus === 'Available').length;
  const pendingDupes = duplicates.filter((d) => d.reviewStatus === 'Pending Review').length;
  const assignedToMe = filteredIncidents.filter((i) => i.assignedResponderId === user.id);

  const stateCounts = ALL_STATES.map((st) => ({
    state: st,
    active: incidents.filter((i) => (i.state || 'Telangana') === st && i.status !== 'Resolved').length,
    total: incidents.filter((i) => (i.state || 'Telangana') === st).length,
  }));

  const handleQuickStatus = async (incidentId: string, status: 'In Progress' | 'Resolved') => {
    try {
      await api.updateIncidentStatus(incidentId, status, `Responder marked incident as ${status}.`);
      pushToast(`Incident ${incidentId} updated to ${status}`, 'success');
      loadData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const resetFilters = () => {
    setStateFilter('ALL');
    setDistrictFilter('ALL');
    setCategoryFilter('ALL');
    setPriorityFilter('ALL');
    setStatusFilter('ALL');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${getRoleLabel(user.role)} · National Dashboard`}
        subtitle={`${user.name} · ${demoMode ? 'DEMO MODE' : 'OPERATIONAL'}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {user.role === 'citizen' && (
              <button
                type="button"
                onClick={() => onNavigate('my-requests')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#163B2B] bg-[#86EFAC] hover:bg-emerald-200 rounded-md transition-colors whitespace-nowrap"
              >
                My Emergency Requests
              </button>
            )}
            {(user.role === 'responder' || user.role === 'admin') && (
              <button
                type="button"
                onClick={() => onNavigate('responder-queue')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#163B2B] bg-[#86EFAC] hover:bg-emerald-200 rounded-md transition-colors whitespace-nowrap"
              >
                Active Incident Queue
              </button>
            )}
            {user.role === 'ngo' && (
              <button
                type="button"
                onClick={() => onNavigate('ngo-dashboard')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#163B2B] bg-[#86EFAC] hover:bg-emerald-200 rounded-md transition-colors whitespace-nowrap"
              >
                NGO Coordination
              </button>
            )}
            {user.role === 'admin' && (
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#163B2B] bg-white border border-emerald-950/20 rounded-md hover:bg-emerald-50 transition-colors whitespace-nowrap"
              >
                Pending Approvals ({pendingVerif})
              </button>
            )}
            {isStaff && (
              <button
                type="button"
                onClick={() => onNavigate('ai-command')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#163B2B] bg-white border border-emerald-950/20 rounded-md hover:bg-emerald-50 transition-colors whitespace-nowrap"
              >
                <BrainCircuit className="w-3.5 h-3.5" />
                AI Command Centre
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('map')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#163B2B] bg-white border border-emerald-950/20 rounded-md hover:bg-emerald-50 transition-colors whitespace-nowrap"
            >
              <MapPin className="w-3.5 h-3.5" />
              Full Map
            </button>
            <button
              type="button"
              onClick={() => onNavigate('report')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] rounded-md hover:bg-[#166534] transition-colors whitespace-nowrap"
            >
              <FileWarning className="w-3.5 h-3.5" />
              Report Emergency
            </button>
          </div>
        }
      />

      <DecisionSupportNote />

      {error && (
        <div className="p-4 rounded-md bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Multi-State Quick Selector Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {stateCounts.map((item) => {
          const active = stateFilter === item.state;
          return (
            <button
              key={item.state}
              type="button"
              onClick={() => {
                setStateFilter(active ? 'ALL' : item.state);
                setDistrictFilter('ALL');
              }}
              className={`text-left p-3.5 rounded-md border transition-colors ${
                active
                  ? 'bg-[#163B2B] text-white border-[#163B2B]'
                  : 'bg-white text-[#1F2937] border-emerald-950/10 hover:border-[#15803D]'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className={active ? 'text-[#86EFAC] font-medium' : 'text-slate-500'}>
                  {item.state}
                </span>
                <Globe2 className={`w-3.5 h-3.5 ${active ? 'text-[#86EFAC]' : 'text-[#15803D]'}`} />
              </div>
              <p className="mt-1.5 text-xl font-bold font-mono tabular-nums">
                {item.active}
                <span className={`text-xs font-sans font-normal ml-1.5 ${active ? 'text-emerald-100/75' : 'text-slate-500'}`}>
                  active / {item.total} total
                </span>
              </p>
            </button>
          );
        })}
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-emerald-950/10 rounded-md p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#163B2B]">
            <Filter className="w-3.5 h-3.5 text-[#15803D]" />
            National Intelligence Filters
            <span className="font-mono font-normal text-slate-500">
              ({filteredIncidents.length} of {incidents.length} incidents shown)
            </span>
          </div>
          {(stateFilter !== 'ALL' ||
            districtFilter !== 'ALL' ||
            categoryFilter !== 'ALL' ||
            priorityFilter !== 'ALL' ||
            statusFilter !== 'ALL') && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-medium text-[#15803D] hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <select
            value={stateFilter}
            onChange={(e) => {
              setStateFilter(e.target.value);
              setDistrictFilter('ALL');
            }}
            aria-label="Filter by state"
            className="text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md px-3 py-2 text-[#1F2937]"
          >
            <option value="ALL">All States</option>
            {ALL_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <select
            value={districtFilter}
            onChange={(e) => setDistrictFilter(e.target.value)}
            aria-label="Filter by district"
            className="text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md px-3 py-2 text-[#1F2937]"
          >
            <option value="ALL">All Districts</option>
            {districtOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md px-3 py-2 text-[#1F2937]"
          >
            <option value="ALL">All Categories</option>
            {ALL_EMERGENCY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter by priority"
            className="text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md px-3 py-2 text-[#1F2937]"
          >
            <option value="ALL">All Priorities</option>
            <option value="CRITICAL">Critical</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md px-3 py-2 text-[#1F2937]"
          >
            <option value="ALL">All Statuses</option>
            {ALL_INCIDENT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatMetric
          label="Filtered Reports"
          value={filteredIncidents.length}
          sublabel={`${activeCount} active · ${resolvedCount} resolved`}
        />
        <StatMetric
          label="Critical Priority Queue"
          value={criticalCount}
          tone="danger"
          sublabel="Requires human verification"
        />
        <StatMetric
          label="Pending Verification"
          value={pendingVerif}
          tone="warning"
          sublabel={pendingDupes > 0 ? `${pendingDupes} duplicate flag(s) open` : 'No pending duplicate flags'}
        />
        <StatMetric
          label="Available Resources"
          value={availableRes}
          tone="success"
          sublabel={`${resources.length} depots & field teams`}
        />
      </div>

      {/* Map Preview + AI Briefing */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-emerald-950/10 rounded-md overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-emerald-950/10 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#163B2B]">
                Geospatial Distribution & Density Zones
              </h2>
              <p className="text-xs text-slate-500">Fictional demonstration coordinates across 4 states</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('digital-twin')}
              className="text-xs font-semibold text-[#15803D] hover:underline inline-flex items-center gap-1"
            >
              Simulate scenario
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="h-[310px] w-full">
            <IncidentMapView
              incidents={filteredIncidents}
              reliefCenters={centers}
              resources={resources}
              affectedZones={zones}
              heightClass="h-[310px]"
              showIncidents
              showZones
              showCenters
              showResources={false}
            />
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col gap-6">
          {isStaff && aiSummary ? (
            <div className="bg-[#163B2B] text-white rounded-md p-5 flex-1 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-[#86EFAC]">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <BrainCircuit className="w-4 h-4" />
                    AI Situation Briefing
                  </span>
                  <span className="font-mono text-[10px] text-emerald-100/75">
                    {aiSummary.mode === 'gemini_live' ? 'GEMINI LIVE' : 'GROUNDED LOCAL'}
                  </span>
                </div>
                <p className="text-sm text-emerald-50/90 mt-3 leading-relaxed">
                  {aiSummary.executiveSummary}
                </p>
                {aiSummary.recommendedActions.length > 0 && (
                  <ul className="mt-3 pt-3 border-t border-white/10 space-y-1.5 text-xs text-emerald-100/80">
                    {aiSummary.recommendedActions.slice(0, 2).map((act, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="w-1.5 h-1.5 bg-[#86EFAC] rounded-sm mt-1.5 shrink-0" />
                        <span>{act}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('ai-command')}
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#86EFAC] hover:underline"
              >
                Ask AI Command Centre
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="bg-white border border-emerald-950/10 rounded-md p-5 flex-1">
              <h2 className="text-sm font-semibold text-[#163B2B]">Category Breakdown</h2>
              <p className="text-xs text-slate-500 mt-0.5">Filtered reports by need type</p>
              <div className="h-[190px] mt-3">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categoryChartData} layout="vertical" margin={{ left: 10, right: 12 }}>
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={92} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#15803D" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Category mini bar when staff */}
          {isStaff && (
            <div className="bg-white border border-emerald-950/10 rounded-md p-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-[#163B2B]">Filtered Category Distribution</h3>
                <button
                  type="button"
                  onClick={() => onNavigate('predictive')}
                  className="text-[11px] font-medium text-[#15803D] hover:underline"
                >
                  Forecasts →
                </button>
              </div>
              <div className="h-[120px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categoryChartData} margin={{ top: 4, right: 6, left: -24, bottom: 0 }}>
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#15803D" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white border border-emerald-950/10 rounded-md overflow-hidden">
          <div className="px-5 py-4 border-b border-emerald-950/10 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#163B2B]">
                {user.role === 'citizen'
                  ? 'My Emergency Requests'
                  : user.role === 'responder'
                    ? 'Active Field Queue'
                    : 'National Incident Queue'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live updates synchronised over WebSockets.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onNavigate(
                  user.role === 'citizen'
                    ? 'my-requests'
                    : user.role === 'responder'
                      ? 'responder-queue'
                      : user.role === 'ngo'
                        ? 'ngo-dashboard'
                        : 'coordination'
                )
              }
              className="text-xs font-semibold text-[#15803D] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              {user.role === 'citizen'
                ? 'Track all requests'
                : user.role === 'responder'
                  ? 'Open full queue'
                  : user.role === 'ngo'
                    ? 'NGO workspace'
                    : 'Incident Intelligence'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-10 bg-emerald-50 rounded animate-pulse" />
              ))}
            </div>
          ) : filteredIncidents.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No incidents match the current filters"
                description="Clear active filters to view all reports."
                action={
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#15803D] rounded-md"
                  >
                    Reset Filters
                  </button>
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F1F8F2] border-b border-emerald-950/10 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Incident</th>
                    <th className="py-2.5 px-4">Priority</th>
                    <th className="py-2.5 px-4">Verification</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {(user.role === 'responder' && assignedToMe.length > 0 ? assignedToMe : filteredIncidents)
                    .slice(0, 8)
                    .map((inc) => (
                      <tr key={inc.id} className="hover:bg-[#F1F8F2]/60 transition-colors">
                        <td className="py-3 px-4 min-w-[230px]">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 font-mono">
                            <span>{inc.id}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans">{inc.state || 'Telangana'}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans">{inc.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans">{formatRelativeTime(inc.createdAt)}</span>
                            {inc.isSimulated && (
                              <span className="font-sans text-[10px] font-semibold text-[#C2410C]">
                                · SIMULATED
                              </span>
                            )}
                          </div>
                          <p className="font-medium text-[#1F2937] text-sm mt-0.5 line-clamp-1">
                            {inc.title}
                          </p>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <PriorityLabel priority={inc.priorityRecommendation} />
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <VerificationLabel status={inc.verificationStatus} />
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusLabel status={inc.status} />
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {user.role === 'responder' && inc.status === 'Assigned' ? (
                            <button
                              type="button"
                              onClick={() => handleQuickStatus(inc.id, 'In Progress')}
                              className="text-xs font-semibold text-[#C2410C] hover:underline"
                            >
                              Start
                            </button>
                          ) : user.role === 'responder' && inc.status === 'In Progress' ? (
                            <button
                              type="button"
                              onClick={() => handleQuickStatus(inc.id, 'Resolved')}
                              className="text-xs font-semibold text-[#15803D] hover:underline"
                            >
                              Resolve
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigate(user.role === 'citizen' ? 'ai-analysis' : 'coordination', {
                                  incidentId: inc.id,
                                })
                              }
                              className="text-xs font-semibold text-[#15803D] hover:underline"
                            >
                              Review
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Column: Team Status + Duplicates + Alerts */}
        <div className="lg:col-span-4 space-y-6">
          {isStaff && tracking.length > 0 && (
            <div className="bg-white border border-emerald-950/10 rounded-md p-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h2 className="text-sm font-semibold text-[#163B2B] flex items-center gap-2">
                  <Compass className="w-4 h-4 text-[#15803D]" />
                  Response Team Status
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('missions')}
                  className="text-[11px] font-semibold text-[#15803D] hover:underline"
                >
                  Mission Control
                </button>
              </div>
              <div className="divide-y divide-slate-100 mt-1">
                {tracking.slice(0, 4).map((t) => (
                  <div key={t.responderId} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1F2937] truncate">{t.name}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {t.region} · {t.isSimulated ? 'Simulated' : 'Consent GPS'}
                      </p>
                    </div>
                    <span className="text-[11px] font-medium text-[#166534] whitespace-nowrap">
                      {t.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(user.role === 'admin' || user.role === 'responder') && pendingDupes > 0 && (
            <div className="bg-white border border-emerald-950/10 rounded-md p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#163B2B] flex items-center gap-2">
                  <GitMerge className="w-4 h-4 text-[#F97316]" />
                  Duplicate Flags Open
                </h2>
                <span className="font-mono text-sm font-semibold text-[#C2410C] tabular-nums">
                  {pendingDupes}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                Potential overlapping reports detected via similarity and proximity. No report is auto-deleted.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('coordination')}
                className="mt-3 text-xs font-semibold text-[#15803D] hover:underline inline-flex items-center gap-1"
              >
                Review clusters & duplicates
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="bg-white border border-emerald-950/10 rounded-md p-5">
            <h2 className="text-sm font-semibold text-[#163B2B] flex items-center gap-2 pb-3 border-b border-slate-100">
              <Bell className="w-4 h-4 text-[#EF4444]" />
              Active Demonstration Alerts
            </h2>
            <div className="divide-y divide-slate-100">
              {alerts.slice(0, 4).map((alert) => {
                const dot =
                  alert.severity === 'CRITICAL'
                    ? 'bg-[#EF4444]'
                    : alert.severity === 'WARNING'
                      ? 'bg-[#F97316]'
                      : 'bg-[#15803D]';
                return (
                  <div key={alert.id} className="py-3">
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <span className={`w-1.5 h-1.5 rounded-sm ${dot}`} aria-hidden="true" />
                      <span className="font-semibold text-slate-700">{alert.severity}</span>
                      <span aria-hidden="true">·</span>
                      <span>{alert.region}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeTime(alert.issuedAt)}</span>
                    </div>
                    <p className="text-sm font-medium text-[#1F2937] mt-1">{alert.title}</p>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{alert.message}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
