import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, GitMerge, Search, ShieldCheck, Truck } from 'lucide-react';
import { api, type EnrichedDuplicate } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type {
  Assignment,
  ConflictFlag,
  Incident,
  IncidentCluster,
  IncidentHistoryEntry,
  IncidentStatus,
  ResourceRecommendation,
} from '../types/domain';
import {
  DecisionSupportNote,
  EmptyState,
  Modal,
  PageHeader,
  PriorityLabel,
  StatusLabel,
  VerificationLabel,
} from '../components/ui/Primitives';
import {
  ALL_EMERGENCY_CATEGORIES,
  ALL_INCIDENT_STATUSES,
  formatDateTime,
  formatRelativeTime,
} from '../utils/format';

interface CoordinationPageProps {
  initialIncidentId?: string | null;
}

export function CoordinationPage({ initialIncidentId }: CoordinationPageProps) {
  const { user, subscribeWS, pushToast } = useAuth();
  const [tab, setTab] = useState<'incidents' | 'duplicates' | 'intelligence' | 'assignments'>('incidents');
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [duplicates, setDuplicates] = useState<EnrichedDuplicate[]>([]);
  const [clusters, setClusters] = useState<IncidentCluster[]>([]);
  const [conflicts, setConflicts] = useState<ConflictFlag[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');

  const [activeIncidentId, setActiveIncidentId] = useState<string | null>(initialIncidentId || null);
  const [detail, setDetail] = useState<{
    incident: Incident;
    history: IncidentHistoryEntry[];
    assignments: Assignment[];
  } | null>(null);
  const [recommendations, setRecommendations] = useState<ResourceRecommendation[]>([]);
  const [actionNote, setActionNote] = useState('');
  const [statusDraft, setStatusDraft] = useState<IncidentStatus>('Verified');

  const loadAll = useCallback(async () => {
    try {
      const [incRes, asnRes] = await Promise.all([api.getIncidents(), api.getAssignments()]);
      setIncidents(incRes.incidents);
      setAssignments(asnRes.assignments);
      if (user?.role === 'admin' || user?.role === 'responder') {
        const dupRes = await api.getDuplicates();
        setDuplicates(dupRes.duplicates);
      }
      if (user?.role === 'admin' || user?.role === 'responder' || user?.role === 'ngo') {
        const intelRes = await api.getIntelligenceClusters().catch(() => null);
        if (intelRes) {
          setClusters(intelRes.clusters);
          setConflicts(intelRes.conflicts);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    return subscribeWS((msg) => {
      if (
        msg.type === 'incident:created' ||
        msg.type === 'incident:updated' ||
        msg.type === 'assignment:created' ||
        msg.type === 'duplicate:created' ||
        msg.type === 'duplicate:updated'
      ) {
        loadAll();
      }
    });
  }, [subscribeWS, loadAll]);

  const openIncident = useCallback(async (id: string) => {
    setActiveIncidentId(id);
    setActionNote('');
    try {
      const [det, rec] = await Promise.all([
        api.getIncidentDetail(id),
        api.getResourceRecommendations(id),
      ]);
      setDetail({ incident: det.incident, history: det.history, assignments: det.assignments });
      setStatusDraft(det.incident.status);
      setRecommendations(rec.recommendations);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to load incident details.', 'error');
    }
  }, [pushToast]);

  useEffect(() => {
    if (initialIncidentId) {
      openIncident(initialIncidentId);
    }
  }, [initialIncidentId, openIncident]);

  const handleVerify = async (decision: 'Verified' | 'Flagged' | 'Rejected') => {
    if (!detail) return;
    try {
      await api.verifyIncident(detail.incident.id, {
        verificationStatus: decision,
        note: actionNote.trim() || `Marked as ${decision} by authorised administrator.`,
      });
      pushToast(`Incident ${detail.incident.id} marked ${decision}`, 'success');
      await openIncident(detail.incident.id);
      loadAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Verification failed.', 'error');
    }
  };

  const handleStatusUpdate = async () => {
    if (!detail) return;
    try {
      await api.updateIncidentStatus(
        detail.incident.id,
        statusDraft,
        actionNote.trim() || `Updated status to ${statusDraft}.`
      );
      pushToast(`Status updated to ${statusDraft}`, 'success');
      await openIncident(detail.incident.id);
      loadAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  };

  const handleAssignResource = async (rec: ResourceRecommendation) => {
    if (!detail) return;
    try {
      await api.createAssignment({
        incidentId: detail.incident.id,
        resourceId: rec.resource.id,
        quantityAllocated: 1,
        notes: actionNote.trim() || `Authorised allocation via smart resource recommendation.`,
      });
      pushToast(`Assigned ${rec.resource.name} to ${detail.incident.id}`, 'success');
      await openIncident(detail.incident.id);
      loadAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Assignment failed.', 'error');
    }
  };

  const handleReviewDuplicate = async (
    dupId: string,
    reviewStatus: 'Confirmed Duplicate' | 'Dismissed'
  ) => {
    try {
      await api.reviewDuplicate(dupId, reviewStatus);
      pushToast(`Duplicate flag marked ${reviewStatus} (reports preserved)`, 'success');
      loadAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to review duplicate.', 'error');
    }
  };

  const filteredIncidents = incidents.filter((inc) => {
    const matchesStatus = statusFilter === 'All' || inc.status === statusFilter;
    const matchesCat = categoryFilter === 'All' || inc.category === categoryFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      inc.id.toLowerCase().includes(q) ||
      inc.title.toLowerCase().includes(q) ||
      (inc.locationText || '').toLowerCase().includes(q) ||
      inc.region.toLowerCase().includes(q);
    return matchesStatus && matchesCat && matchesSearch;
  });

  const pendingDupesCount = duplicates.filter((d) => d.reviewStatus === 'Pending Review').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rescue Coordination & Incident Management"
        subtitle="Verify incidents, review duplicates, and assign resources."
      />

      <DecisionSupportNote text="Duplicates are preserved for review. Allocations require admin confirmation." />

      {/* Segmented Tabs */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
        <button
          type="button"
          onClick={() => setTab('incidents')}
          className={`px-4 py-1.5 text-xs font-semibold rounded transition-colors ${
            tab === 'incidents' ? 'bg-white text-[#101B2D] shadow-sm' : 'text-slate-600 hover:text-[#101B2D]'
          }`}
        >
          Incidents ({incidents.length})
        </button>
        {(user?.role === 'admin' || user?.role === 'responder') && (
          <button
            type="button"
            onClick={() => setTab('duplicates')}
            className={`px-4 py-1.5 text-xs font-semibold rounded transition-colors ${
              tab === 'duplicates' ? 'bg-white text-[#101B2D] shadow-sm' : 'text-slate-600 hover:text-[#101B2D]'
            }`}
          >
            Duplicate Review ({pendingDupesCount} pending)
          </button>
        )}
        <button
          type="button"
          onClick={() => setTab('intelligence')}
          className={`px-4 py-1.5 text-xs font-semibold rounded transition-colors ${
            tab === 'intelligence' ? 'bg-white text-[#163B2B] shadow-sm' : 'text-slate-600 hover:text-[#163B2B]'
          }`}
        >
          Clusters &amp; Conflicts ({clusters.length + conflicts.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('assignments')}
          className={`px-4 py-1.5 text-xs font-semibold rounded transition-colors ${
            tab === 'assignments' ? 'bg-white text-[#163B2B] shadow-sm' : 'text-slate-600 hover:text-[#163B2B]'
          }`}
        >
          Assignments ({assignments.length})
        </button>
      </div>

      {/* Incidents Tab */}
      {tab === 'incidents' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by ID, title, area..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="All">All categories</option>
              {ALL_EMERGENCY_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="All">All statuses</option>
              {ALL_INCIDENT_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4].map((n) => <div key={n} className="h-11 bg-slate-100 rounded animate-pulse" />)}
            </div>
          ) : filteredIncidents.length === 0 ? (
            <div className="p-6">
              <EmptyState title="No matching incidents" description="Adjust category, status, or search filters." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F5F7FA] border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 px-4">ID</th>
                    <th className="py-2.5 px-4">Category & Summary</th>
                    <th className="py-2.5 px-4">Location</th>
                    <th className="py-2.5 px-4">Priority Rec.</th>
                    <th className="py-2.5 px-4">Verification</th>
                    <th className="py-2.5 px-4">Responder</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredIncidents.map((inc) => (
                    <tr key={inc.id} className="hover:bg-[#F5F7FA]/80">
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">{inc.id}</td>
                      <td className="py-3 px-4 min-w-[220px]">
                        <p className="font-semibold text-[#101B2D] text-sm line-clamp-1">{inc.title}</p>
                        <p className="text-slate-500 mt-0.5">{inc.category} · {formatRelativeTime(inc.createdAt)}</p>
                      </td>
                      <td className="py-3 px-4 text-slate-600 max-w-[170px] truncate">
                        {inc.locationText || 'Not specified'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <PriorityLabel priority={inc.priorityRecommendation} />
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <VerificationLabel status={inc.verificationStatus} />
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {inc.assignedResponderName || 'Unassigned'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusLabel status={inc.status} />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openIncident(inc.id)}
                          className="font-semibold text-[#172B4D] hover:text-[#3B82F6]"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Duplicates Tab */}
      {tab === 'duplicates' && (
        <div className="space-y-4">
          {duplicates.length === 0 ? (
            <EmptyState
              title="No potential duplicate pairs flagged"
              description="New reports are checked by similarity, category, proximity, and time."
            />
          ) : (
            duplicates.map((dup) => (
              <div key={dup.id} className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <GitMerge className="w-4 h-4 text-[#F59E0B]" />
                    <span className="text-sm font-semibold text-[#101B2D]">
                      {dup.incidentId} &amp; {dup.potentialDuplicateId}
                    </span>
                    <span className="text-xs font-mono text-[#B45309] tabular-nums">
                      {Math.round(dup.similarityScore * 100)}% overlap
                    </span>
                  </div>
                  <span className="text-xs font-medium text-slate-600">{dup.reviewStatus}</span>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">{dup.reason}</p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  {[dup.primaryIncident, dup.matchedIncident].map((item, idx) =>
                    item ? (
                      <div key={item.id} className="p-3.5 bg-[#F5F7FA] border border-slate-200 rounded-md">
                        <p className="font-mono text-slate-500">
                          Report {idx + 1}: {item.id} · {formatRelativeTime(item.createdAt)}
                        </p>
                        <p className="font-semibold text-[#101B2D] text-sm mt-1">{item.title}</p>
                        <p className="text-slate-600 mt-1 leading-relaxed">{item.description}</p>
                        <p className="text-slate-500 mt-2">
                          Location: {item.locationText || 'Not specified'}
                        </p>
                      </div>
                    ) : null
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="text-xs text-slate-500 font-mono">
                    Text similarity: {Math.round(dup.textSimilarity * 100)}% · Distance:{' '}
                    {dup.distanceKm !== null ? `${dup.distanceKm} km` : 'Unknown'} · Δt:{' '}
                    {dup.timeDeltaMinutes} min
                  </div>
                  {user?.role === 'admin' && dup.reviewStatus === 'Pending Review' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleReviewDuplicate(dup.id, 'Dismissed')}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                      >
                        Keep Separate
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReviewDuplicate(dup.id, 'Confirmed Duplicate')}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-[#F59E0B] hover:bg-[#D97706] rounded-md"
                      >
                        Confirm Duplicate Link
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Incident Intelligence Tab: Clusters & Conflicts */}
      {tab === 'intelligence' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-4">
            <h2 className="text-sm font-semibold text-[#163B2B]">Regional Incident Clusters ({clusters.length})</h2>
            {clusters.length === 0 ? (
              <EmptyState title="No multi-incident clusters formed" description="Clusters form when two or more reports share a region." />
            ) : (
              clusters.map((cl) => (
                <div key={cl.clusterId} className="bg-white border border-emerald-950/10 rounded-md p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-slate-500">{cl.clusterId} · {cl.state}</span>
                    <span className="font-mono font-semibold text-[#15803D]">{cl.count} reports</span>
                  </div>
                  <p className="text-sm font-semibold text-[#163B2B] mt-1">{cl.label}</p>
                  <p className="text-xs text-slate-600 mt-1">
                    Dominant category: <strong>{cl.dominantCategory}</strong> · Critical: <span className="font-mono">{cl.criticalCount}</span>
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 mt-2">
                    Incidents: {cl.incidentIds.join(', ')}
                  </p>
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-6 space-y-4">
            <h2 className="text-sm font-semibold text-[#163B2B]">Conflicting Report Flags ({conflicts.length})</h2>
            {conflicts.length === 0 ? (
              <EmptyState title="No conflicting reports detected" description="Severity, count, and category conflicts appear here for review." />
            ) : (
              conflicts.map((cf) => (
                <div key={cf.id} className="bg-white border border-orange-200 rounded-md p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#C2410C]">{cf.conflictType}</span>
                    <span className="text-slate-500">{cf.reviewStatus}</span>
                  </div>
                  <p className="text-sm font-semibold text-[#1F2937] mt-1">{cf.summary}</p>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{cf.details}</p>
                  <p className="text-[11px] font-mono text-slate-500 mt-2">
                    Pairs: {cf.incidentAId} ↔ {cf.incidentBId}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Assignments Tab */}
      {tab === 'assignments' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          {assignments.length === 0 ? (
            <div className="p-6">
              <EmptyState title="No resource assignments yet" description="Verify an incident and confirm a resource to assign." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F5F7FA] border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 px-4">ID</th>
                    <th className="py-2.5 px-4">Incident</th>
                    <th className="py-2.5 px-4">Resource Allocated</th>
                    <th className="py-2.5 px-4">Qty</th>
                    <th className="py-2.5 px-4">Authorised By</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {assignments.map((a) => (
                    <tr key={a.id} className="hover:bg-[#F5F7FA]/70">
                      <td className="py-3 px-4 font-mono text-slate-600">{a.id}</td>
                      <td className="py-3 px-4">
                        <p className="font-mono text-slate-500">{a.incidentId}</p>
                        <p className="font-medium text-[#101B2D] line-clamp-1">{a.incidentTitle}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-[#101B2D]">{a.resourceName}</p>
                        <p className="text-slate-500">{a.resourceCategory}</p>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">{a.quantityAllocated}</td>
                      <td className="py-3 px-4 text-slate-600">{a.assignedByName}</td>
                      <td className="py-3 px-4 font-medium text-[#172B4D]">{a.assignmentStatus}</td>
                      <td className="py-3 px-4 text-slate-500 whitespace-nowrap">{formatDateTime(a.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Incident Detail / Workflow Modal */}
      <Modal
        open={Boolean(activeIncidentId && detail)}
        title={detail ? `${detail.incident.id} — ${detail.incident.title}` : 'Incident Details'}
        subtitle={detail ? `${detail.incident.category} · ${detail.incident.region}` : undefined}
        onClose={() => {
          setActiveIncidentId(null);
          setDetail(null);
        }}
        maxWidth="max-w-3xl"
      >
        {detail && (
          <div className="space-y-6 text-sm">
            <div className="flex flex-wrap items-center gap-4">
              <PriorityLabel priority={detail.incident.priorityRecommendation} />
              <VerificationLabel status={detail.incident.verificationStatus} />
              <StatusLabel status={detail.incident.status} />
            </div>

            <div className="space-y-2">
              <p className="text-slate-700 leading-relaxed">{detail.incident.description}</p>
              <p className="text-xs text-slate-500">
                <strong>AI reasoning:</strong> {detail.incident.priorityReasoning}
              </p>
              <p className="text-xs text-slate-500">
                <strong>Location:</strong> {detail.incident.locationText || 'Not specified'} ·{' '}
                <strong>Affected:</strong> {detail.incident.peopleAffected ?? 'Unknown'} ·{' '}
                <strong>Reporter:</strong> {detail.incident.reporterName}
              </p>
            </div>

            {/* Admin / Responder Action Controls */}
            {(user?.role === 'admin' || user?.role === 'responder') && (
              <div className="border-t border-slate-200 pt-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Action Note (Logged in Audit &amp; Incident History)
                  </label>
                  <input
                    type="text"
                    value={actionNote}
                    onChange={(e) => setActionNote(e.target.value)}
                    placeholder="Add verification or field dispatch note..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {user.role === 'admin' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleVerify('Verified')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#22C55E] hover:bg-[#16A34A] rounded-md"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        Verify Report
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerify('Flagged')}
                        className="px-3 py-2 text-xs font-semibold text-[#B45309] bg-amber-50 border border-amber-200 rounded-md"
                      >
                        Flag for Review
                      </button>
                    </>
                  )}

                  <div className="flex items-center gap-2 ml-auto">
                    <select
                      value={statusDraft}
                      onChange={(e) => setStatusDraft(e.target.value as IncidentStatus)}
                      className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      {ALL_INCIDENT_STATUSES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleStatusUpdate}
                      className="px-3 py-2 text-xs font-semibold text-white bg-[#101B2D] rounded-md hover:bg-[#172B4D]"
                    >
                      Update Status
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Smart Resource Recommendations */}
            <div className="border-t border-slate-200 pt-4">
              <h3 className="text-xs font-semibold text-[#101B2D] flex items-center gap-1.5 mb-3">
                <Truck className="w-4 h-4 text-[#3B82F6]" />
                Smart Resource Matching Recommendations
              </h3>
              <div className="space-y-2">
                {recommendations.slice(0, 4).map((rec) => (
                  <div
                    key={rec.resource.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-[#F5F7FA] border border-slate-200 rounded-md"
                  >
                    <div className="text-xs">
                      <p className="font-semibold text-[#101B2D]">
                        {rec.resource.name}{' '}
                        <span className="font-mono font-normal text-slate-500">
                          · {rec.matchScore}% match
                        </span>
                      </p>
                      <p className="text-slate-600 mt-0.5">{rec.reason}</p>
                    </div>
                    {user?.role === 'admin' && (
                      <button
                        type="button"
                        onClick={() => handleAssignResource(rec)}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-[#172B4D] rounded-md hover:bg-[#101B2D] whitespace-nowrap shrink-0"
                      >
                        Confirm Assignment
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Incident History Timeline */}
            <div className="border-t border-slate-200 pt-4">
              <h3 className="text-xs font-semibold text-[#101B2D] mb-3">Status &amp; Verification History</h3>
              <div className="space-y-3">
                {detail.history.length === 0 ? (
                  <p className="text-xs text-slate-500">No history events recorded yet.</p>
                ) : (
                  detail.history.map((h) => (
                    <div key={h.id} className="flex items-start gap-2.5 text-xs">
                      <CheckCircle2 className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[#101B2D] font-medium">
                          {h.previousStatus} → {h.newStatus}{' '}
                          <span className="font-normal text-slate-500">
                            · {h.updatedByName} · {formatDateTime(h.timestamp)}
                          </span>
                        </p>
                        <p className="text-slate-600 mt-0.5">{h.note}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
