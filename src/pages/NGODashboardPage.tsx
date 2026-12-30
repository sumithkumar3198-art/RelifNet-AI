import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  BrainCircuit,
  HandHeart,
  Lock,
  MapPin,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type {
  AICommandSummary,
  AnalyticsSummary,
  Assignment,
  DisasterAlert,
  Incident,
  ReliefCenter,
  Resource,
  ResourceCategory,
  SimulationState,
  Volunteer,
} from '../types/domain';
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
import { BudgetPlanningPanel } from '../components/ngo/BudgetPlanningPanel';
import {
  ALL_RESOURCE_CATEGORIES,
  REGION_OPTIONS,
  formatDateTime,
  formatRelativeTime,
  sortIncidentsByPriority,
} from '../utils/format';

type NgoTab = 'overview' | 'incidents' | 'resources' | 'volunteers' | 'budget' | 'analytics';

export function NGODashboardPage() {
  const { user, subscribeWS, pushToast } = useAuth();
  const [tab, setTab] = useState<NgoTab>('overview');
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [centers, setCenters] = useState<ReliefCenter[]>([]);
  const [alerts, setAlerts] = useState<DisasterAlert[]>([]);
  const [aiSummary, setAiSummary] = useState<AICommandSummary | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [simulation, setSimulation] = useState<SimulationState | null>(null);
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [loading, setLoading] = useState(true);

  const [incidentSearch, setIncidentSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('ALL');

  // Register Resource mini-form
  const [showAddRes, setShowAddRes] = useState(false);
  const [resForm, setResForm] = useState({
    name: '',
    category: 'Food Supplies' as ResourceCategory,
    quantity: 50,
    unit: 'kits',
    locationText: '',
    region: 'Central Hyderabad',
    availabilityStatus: 'Available' as Resource['availabilityStatus'],
  });

  // Register Volunteer mini-form
  const [showAddVol, setShowAddVol] = useState(false);
  const [volForm, setVolForm] = useState({
    name: '',
    email: '',
    phone: '',
    skills: '',
    region: 'Central Hyderabad',
    status: 'Available' as Volunteer['status'],
  });

  const loadData = useCallback(async () => {
    try {
      const [
        incRes,
        resRes,
        asnRes,
        mapRes,
        alertRes,
        aiRes,
        anaRes,
        simRes,
        volRes,
      ] = await Promise.all([
        api.getIncidents({ scope: 'ngo_approved' }),
        api.getResources(),
        api.getAssignments(),
        api.getMapLayers(),
        api.getAlerts(),
        api.getIntelligenceSummary().catch(() => null),
        api.getAnalyticsSummary().catch(() => null),
        api.getSimulation().catch(() => null),
        api.getVolunteers().catch(() => null),
      ]);
      setIncidents(sortIncidentsByPriority(incRes.incidents));
      setResources(resRes.resources);
      setAssignments(asnRes.assignments);
      setCenters(mapRes.reliefCenters);
      setAlerts(alertRes.alerts);
      if (aiRes) setAiSummary(aiRes.summary);
      if (anaRes) setAnalytics(anaRes.summary);
      if (simRes) setSimulation(simRes.simulation);
      if (volRes) setVolunteers(volRes.volunteers);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to load NGO coordination view.', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    return subscribeWS((msg) => {
      if (
        msg.type === 'incident:updated' ||
        msg.type === 'resource:created' ||
        msg.type === 'resource:updated' ||
        msg.type === 'assignment:created' ||
        msg.type === 'assignment:updated' ||
        msg.type === 'alert:created' ||
        msg.type === 'volunteer:created' ||
        msg.type === 'volunteer:updated' ||
        msg.type === 'simulation:updated'
      ) {
        void loadData();
      }
    });
  }, [subscribeWS, loadData]);

  const filteredIncidents = useMemo(() => {
    const q = incidentSearch.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (priorityFilter !== 'ALL' && inc.priorityRecommendation !== priorityFilter) return false;
      if (q) {
        return (
          inc.id.toLowerCase().includes(q) ||
          inc.category.toLowerCase().includes(q) ||
          inc.title.toLowerCase().includes(q) ||
          (inc.locationText || '').toLowerCase().includes(q) ||
          inc.region.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [incidents, incidentSearch, priorityFilter]);

  if (user?.role !== 'ngo' && user?.role !== 'admin') {
    return (
      <div className="bg-white border border-emerald-950/10 rounded-md p-8 text-center">
        <HandHeart className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-base font-semibold text-[#163B2B] mt-3">
          NGO or Administrator access required
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          The NGO Coordination Dashboard is available to Relief Organisations and Administrators.
        </p>
      </div>
    );
  }

  const handleRegisterResource = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createResource({
        ...resForm,
        latitude: 17.395,
        longitude: 78.485,
        organizationName: user.organization,
      });
      setShowAddRes(false);
      setResForm({
        name: '',
        category: 'Food Supplies',
        quantity: 50,
        unit: 'kits',
        locationText: '',
        region: 'Central Hyderabad',
        availabilityStatus: 'Available',
      });
      pushToast('NGO relief resource registered.', 'success');
      await loadData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not register resource.', 'error');
    }
  };

  const handleRegisterVolunteer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createVolunteer(volForm);
      setShowAddVol(false);
      setVolForm({
        name: '',
        email: '',
        phone: '',
        skills: '',
        region: 'Central Hyderabad',
        status: 'Available',
      });
      pushToast('Volunteer registered.', 'success');
      await loadData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not register volunteer.', 'error');
    }
  };

  const handleVolunteerStatus = async (id: string, status: Volunteer['status']) => {
    try {
      await api.updateVolunteer(id, { status });
      pushToast(`Volunteer status set to ${status}.`, 'success');
      await loadData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update volunteer.', 'error');
    }
  };

  const handleAssignmentStatus = async (
    id: string,
    assignmentStatus: Assignment['assignmentStatus']
  ) => {
    try {
      await api.updateAssignmentStatus(id, assignmentStatus);
      pushToast(`Relief activity marked ${assignmentStatus}.`, 'success');
      await loadData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update activity status.', 'error');
    }
  };

  const shortages = aiSummary?.shortages.filter((s) => s.deficitUnits > 0) || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="NGO Coordination Dashboard"
        subtitle={`${user.organization} · Resources, volunteers, and regional overview.`}
      />

      <div className="p-3.5 rounded-md bg-[#F1F8F2] border border-emerald-950/15 flex items-start gap-2.5 text-xs text-[#163B2B]">
        <Lock className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
        <span>
          <strong>Role Access Safeguard:</strong> NGOs have full operational visibility of approved incidents, shortages, alerts, and analytics. Confidential citizen phone numbers are automatically redacted, and approval/rejection/deletion of citizen requests remains strictly restricted to Administrators.
        </span>
      </div>

      {/* Navigation Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-emerald-950/10 rounded-md">
        {(
          [
            { id: 'overview', label: 'Overview & Alerts' },
            { id: 'incidents', label: `Approved Incidents (${incidents.length})` },
            { id: 'resources', label: `Resources & Centers (${resources.length})` },
            { id: 'volunteers', label: `Volunteers (${volunteers.length})` },
            { id: 'budget', label: 'Budget Planning' },
            { id: 'analytics', label: 'Regional Analytics' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded transition-colors ${
              tab === t.id ? 'bg-white text-[#163B2B] shadow-sm' : 'text-slate-600 hover:text-[#163B2B]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-28 bg-white border border-emerald-950/10 rounded-md animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <StatMetric
                  label="Approved Active Incidents"
                  value={incidents.filter((i) => i.status !== 'Resolved').length}
                  sublabel={`${incidents.filter((i) => i.priorityRecommendation === 'CRITICAL').length} critical priority`}
                />
                <StatMetric
                  label="Resource Shortages"
                  value={shortages.length}
                  tone={shortages.length > 0 ? 'warning' : 'success'}
                  sublabel={shortages.length > 0 ? 'Categories in deficit' : 'Supply balanced'}
                />
                <StatMetric
                  label="Relief Centres"
                  value={centers.length}
                  sublabel="Active staging & shelter nodes"
                />
                <StatMetric
                  label="Registered Volunteers"
                  value={volunteers.length}
                  tone="success"
                  sublabel={`${volunteers.filter((v) => v.status === 'Available').length} available`}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* AI Situation Summary */}
                <div className="lg:col-span-7 bg-[#163B2B] text-white rounded-md p-5 space-y-3">
                  <div className="flex items-center justify-between text-xs text-[#86EFAC]">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <BrainCircuit className="w-4 h-4" />
                      AI Situation Summary (Approved Operational Data)
                    </span>
                    <span className="font-mono text-[10px]">
                      {aiSummary?.mode === 'gemini_live' ? 'GEMINI LIVE' : 'GROUNDED LOCAL'}
                    </span>
                  </div>
                  <p className="text-sm text-emerald-50/90 leading-relaxed">
                    {aiSummary?.executiveSummary || 'Operational summary unavailable right now.'}
                  </p>
                  {shortages.length > 0 && (
                    <div className="pt-3 border-t border-white/15 space-y-1.5 text-xs">
                      <p className="font-semibold text-[#86EFAC]">Current Resource Shortages:</p>
                      {shortages.map((s) => (
                        <div key={s.category} className="flex items-center justify-between text-emerald-100/90">
                          <span>{s.category} ({s.affectedRegions.join(', ')})</span>
                          <span className="font-mono text-orange-300">Deficit: {s.deficitUnits}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {simulation && (
                    <div className="pt-3 border-t border-white/15 text-xs text-amber-200">
                      Active Digital Twin Simulation: <strong>{simulation.params.disasterType}</strong> in {simulation.regionLabel} (Step {simulation.step}/{simulation.maxSteps} · synthetic drill data).
                    </div>
                  )}
                </div>

                {/* Active Alerts */}
                <div className="lg:col-span-5 bg-white border border-emerald-950/10 rounded-md p-5">
                  <h3 className="text-sm font-bold text-[#163B2B] flex items-center gap-2 pb-3 border-b border-slate-100">
                    <AlertTriangle className="w-4 h-4 text-[#F97316]" />
                    Approved Disaster Alerts ({alerts.length})
                  </h3>
                  <div className="divide-y divide-slate-100 mt-1 max-h-64 overflow-y-auto">
                    {alerts.map((a) => (
                      <div key={a.id} className="py-2.5 text-xs">
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className="font-semibold text-[#C2410C]">{a.severity} · {a.region}</span>
                          <span>{formatRelativeTime(a.issuedAt)}</span>
                        </div>
                        <p className="font-semibold text-[#163B2B] mt-0.5">{a.title}</p>
                        <p className="text-slate-600 mt-0.5">{a.message}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Operational Map Preview */}
              <div className="bg-white border border-emerald-950/10 rounded-md overflow-hidden">
                <div className="px-5 py-3 border-b border-emerald-950/10 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#15803D]" />
                  <h3 className="text-sm font-semibold text-[#163B2B]">
                    Live Approved Incidents, Relief Centres &amp; Resource Locations
                  </h3>
                </div>
                <IncidentMapView
                  incidents={incidents}
                  reliefCenters={centers}
                  resources={resources}
                  heightClass="h-[320px]"
                  showIncidents
                  showCenters
                  showResources
                />
              </div>
            </div>
          )}

          {tab === 'incidents' && (
            <div className="space-y-4">
              <div className="bg-white border border-emerald-950/10 rounded-md p-4 flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={incidentSearch}
                    onChange={(e) => setIncidentSearch(e.target.value)}
                    placeholder="Search approved incidents by ID, category, or location..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md"
                  />
                </div>
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="text-xs border border-emerald-950/15 rounded-md px-3 py-2 bg-white"
                >
                  <option value="ALL">All Priorities</option>
                  <option value="CRITICAL">Critical</option>
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="LOW">Low</option>
                </select>
              </div>

              <div className="bg-white border border-emerald-950/10 rounded-md overflow-hidden">
                <div className="px-4 py-2.5 bg-[#F1F8F2] border-b border-emerald-950/10 flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#163B2B]">
                    Administrator-Approved Relief Requirements (Read-Only)
                  </span>
                  <span className="text-[11px] text-slate-500">Phone numbers redacted for privacy</span>
                </div>
                {filteredIncidents.length === 0 ? (
                  <div className="p-6">
                    <EmptyState
                      title="No approved incidents found"
                      description="Clear filters or await administrator approval."
                    />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                          <th className="py-2.5 px-4">ID &amp; Request</th>
                          <th className="py-2.5 px-4">Category &amp; Location</th>
                          <th className="py-2.5 px-4">Priority</th>
                          <th className="py-2.5 px-4">Verification</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4">Reported</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredIncidents.map((inc) => (
                          <tr key={inc.id} className="hover:bg-[#F1F8F2]/50">
                            <td className="py-3 px-4 max-w-xs">
                              <span className="font-mono font-bold text-[#163B2B]">{inc.id}</span>
                              <p className="font-medium text-[#1F2937] mt-0.5">{inc.title}</p>
                              <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                                {inc.description}
                              </p>
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-semibold text-[#166534]">{inc.category}</p>
                              <p className="text-slate-600">{inc.locationText || inc.region}</p>
                              <p className="text-[11px] text-slate-400">
                                Contact: Restricted to Admin/Responders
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
                            <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                              {formatDateTime(inc.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'resources' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-[#163B2B] flex items-center gap-2">
                  <Boxes className="w-4 h-4 text-[#15803D]" />
                  Relief Resource Inventory &amp; Assigned Activities
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAddRes((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Register Resource
                </button>
              </div>

              {showAddRes && (
                <form
                  onSubmit={handleRegisterResource}
                  className="bg-white border border-emerald-950/15 rounded-md p-5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
                >
                  <input
                    required
                    placeholder="Resource name"
                    value={resForm.name}
                    onChange={(e) => setResForm({ ...resForm, name: e.target.value })}
                    className="px-3 py-2 border border-emerald-950/20 rounded-md"
                  />
                  <select
                    value={resForm.category}
                    onChange={(e) =>
                      setResForm({ ...resForm, category: e.target.value as ResourceCategory })
                    }
                    className="px-3 py-2 border border-emerald-950/20 rounded-md bg-white"
                  >
                    {ALL_RESOURCE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={1}
                      required
                      value={resForm.quantity}
                      onChange={(e) => setResForm({ ...resForm, quantity: Number(e.target.value) })}
                      className="w-24 px-3 py-2 border border-emerald-950/20 rounded-md"
                    />
                    <input
                      required
                      placeholder="Unit"
                      value={resForm.unit}
                      onChange={(e) => setResForm({ ...resForm, unit: e.target.value })}
                      className="flex-1 px-3 py-2 border border-emerald-950/20 rounded-md"
                    />
                  </div>
                  <input
                    required
                    placeholder="Storage / distribution location"
                    value={resForm.locationText}
                    onChange={(e) => setResForm({ ...resForm, locationText: e.target.value })}
                    className="px-3 py-2 border border-emerald-950/20 rounded-md"
                  />
                  <select
                    value={resForm.region}
                    onChange={(e) => setResForm({ ...resForm, region: e.target.value })}
                    className="px-3 py-2 border border-emerald-950/20 rounded-md bg-white"
                  >
                    {REGION_OPTIONS.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="px-4 py-2 font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md"
                  >
                    Save Resource
                  </button>
                </form>
              )}

              {/* Assigned Relief Activities (NGO can update activity status) */}
              <div className="bg-white border border-emerald-950/10 rounded-md overflow-hidden">
                <div className="px-4 py-2.5 bg-[#F1F8F2] border-b border-emerald-950/10 text-xs font-semibold text-[#163B2B]">
                  Assigned Relief Activities ({assignments.length})
                </div>
                {assignments.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500">No relief assignments recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                          <th className="py-2 px-4">Incident</th>
                          <th className="py-2 px-4">Allocated Resource</th>
                          <th className="py-2 px-4">Qty</th>
                          <th className="py-2 px-4">Activity Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {assignments.map((a) => (
                          <tr key={a.id}>
                            <td className="py-2.5 px-4">
                              <span className="font-mono font-semibold text-[#163B2B]">
                                {a.incidentId}
                              </span>
                              <p className="text-slate-600">{a.incidentTitle}</p>
                            </td>
                            <td className="py-2.5 px-4">{a.resourceName}</td>
                            <td className="py-2.5 px-4 font-mono">{a.quantityAllocated}</td>
                            <td className="py-2.5 px-4">
                              <select
                                value={a.assignmentStatus}
                                onChange={(e) =>
                                  handleAssignmentStatus(
                                    a.id,
                                    e.target.value as Assignment['assignmentStatus']
                                  )
                                }
                                className="px-2 py-1 text-xs border border-emerald-950/20 rounded bg-white"
                              >
                                <option value="Confirmed">Confirmed</option>
                                <option value="En Route">En Route</option>
                                <option value="On Site">On Site</option>
                                <option value="Completed">Completed</option>
                                <option value="Cancelled">Cancelled</option>
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Nearby Relief Centres */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {centers.map((c) => (
                  <div
                    key={c.id}
                    className="bg-white border border-emerald-950/10 rounded-md p-4 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#166534]">{c.type}</span>
                      <span className="font-mono text-[11px] text-slate-500">{c.status}</span>
                    </div>
                    <p className="text-sm font-bold text-[#163B2B]">{c.name}</p>
                    <p className="text-slate-600">{c.region}</p>
                    <p className="font-mono text-[11px] text-slate-500">
                      Occupancy: {c.occupancy} / {c.capacity} · {c.contact}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'volunteers' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-[#163B2B] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#15803D]" />
                  NGO Volunteer Roster ({volunteers.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAddVol((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Register Volunteer
                </button>
              </div>

              {showAddVol && (
                <form
                  onSubmit={handleRegisterVolunteer}
                  className="bg-white border border-emerald-950/15 rounded-md p-5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
                >
                  <input
                    required
                    placeholder="Full name"
                    value={volForm.name}
                    onChange={(e) => setVolForm({ ...volForm, name: e.target.value })}
                    className="px-3 py-2 border border-emerald-950/20 rounded-md"
                  />
                  <input
                    required
                    type="email"
                    placeholder="Email address"
                    value={volForm.email}
                    onChange={(e) => setVolForm({ ...volForm, email: e.target.value })}
                    className="px-3 py-2 border border-emerald-950/20 rounded-md"
                  />
                  <input
                    required
                    placeholder="Phone (demo)"
                    value={volForm.phone}
                    onChange={(e) => setVolForm({ ...volForm, phone: e.target.value })}
                    className="px-3 py-2 border border-emerald-950/20 rounded-md"
                  />
                  <input
                    required
                    placeholder="Skills (e.g., First Aid, Boat Ops)"
                    value={volForm.skills}
                    onChange={(e) => setVolForm({ ...volForm, skills: e.target.value })}
                    className="px-3 py-2 border border-emerald-950/20 rounded-md"
                  />
                  <select
                    value={volForm.region}
                    onChange={(e) => setVolForm({ ...volForm, region: e.target.value })}
                    className="px-3 py-2 border border-emerald-950/20 rounded-md bg-white"
                  >
                    {REGION_OPTIONS.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="px-4 py-2 font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md"
                  >
                    Save Volunteer
                  </button>
                </form>
              )}

              <div className="bg-white border border-emerald-950/10 rounded-md overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-[#F1F8F2] border-b border-emerald-950/10 text-[11px] text-slate-600">
                        <th className="py-2.5 px-4">Volunteer</th>
                        <th className="py-2.5 px-4">Skills</th>
                        <th className="py-2.5 px-4">Zone</th>
                        <th className="py-2.5 px-4">Organisation</th>
                        <th className="py-2.5 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {volunteers.map((v) => (
                        <tr key={v.id}>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#163B2B]">{v.name}</p>
                            <p className="text-[11px] text-slate-500 font-mono">{v.email} · {v.phone}</p>
                          </td>
                          <td className="py-3 px-4 text-slate-700">{v.skills}</td>
                          <td className="py-3 px-4 text-slate-600">{v.region}</td>
                          <td className="py-3 px-4 text-slate-600">{v.organizationName}</td>
                          <td className="py-3 px-4">
                            <select
                              value={v.status}
                              onChange={(e) =>
                                handleVolunteerStatus(v.id, e.target.value as Volunteer['status'])
                              }
                              className="px-2 py-1 text-xs border border-emerald-950/20 rounded bg-white"
                            >
                              <option value="Available">Available</option>
                              <option value="Deployed">Deployed</option>
                              <option value="On Standby">On Standby</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'budget' && (
            <BudgetPlanningPanel incidents={incidents} resources={resources} />
          )}

          {tab === 'analytics' && analytics && (
            <div className="space-y-6">
              <DecisionSupportNote text="Summary of approved requests and active NGO supply capacity." />
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-emerald-950/10 rounded-md p-5">
                  <h3 className="text-sm font-bold text-[#163B2B] flex items-center gap-2 mb-4">
                    <BarChart3 className="w-4 h-4 text-[#15803D]" />
                    Incidents by Region
                  </h3>
                  <div className="h-[260px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.byRegion} layout="vertical" margin={{ left: 20 }}>
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                        <YAxis type="category" dataKey="region" width={120} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" name="Total" fill="#15803D" radius={[0, 4, 4, 0]} />
                        <Bar dataKey="resolved" name="Resolved" fill="#86EFAC" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="bg-white border border-emerald-950/10 rounded-md p-5">
                  <h3 className="text-sm font-bold text-[#163B2B] flex items-center gap-2 mb-4">
                    <Boxes className="w-4 h-4 text-[#15803D]" />
                    Available vs Deployed Resource Units
                  </h3>
                  <div className="h-[260px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.resourcesByCategory} margin={{ left: -12 }}>
                        <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="available" name="Available" fill="#15803D" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="deployed" name="Deployed" fill="#F97316" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
