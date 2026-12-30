import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, Phone, RotateCcw, Save, Shield, XCircle } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type {
  AuditLog,
  DisasterType,
  EmergencyCategory,
  Incident,
  PriorityLevel,
  RescueTeamContact,
  SystemConfig,
  UserPublic,
  UserRole,
} from '../types/domain';
import { DecisionSupportNote, EmptyState, PageHeader, PriorityLabel } from '../components/ui/Primitives';
import { ALL_EMERGENCY_CATEGORIES, REGION_OPTIONS, formatDateTime } from '../utils/format';

export function AdminPage() {
  const { user, setDemoModeFlag, subscribeWS, pushToast } = useAuth();
  const [tab, setTab] = useState<'pending' | 'contact' | 'users' | 'audit' | 'alerts' | 'config'>('pending');
  const [pendingRequests, setPendingRequests] = useState<Incident[]>([]);
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [contactForm, setContactForm] = useState<RescueTeamContact | null>(null);
  const [savingContact, setSavingContact] = useState(false);

  // Per-request admin review controls
  const [priorityOverrides, setPriorityOverrides] = useState<Record<string, PriorityLevel>>({});
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, EmergencyCategory>>({});
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const [alertForm, setAlertForm] = useState({
    title: '',
    region: 'Central Hyderabad',
    severity: 'WARNING' as 'CRITICAL' | 'WARNING' | 'INFO',
    disasterType: 'Flood' as DisasterType,
    message: '',
  });

  const loadAll = useCallback(async () => {
    if (user?.role !== 'admin') return;
    const [pRes, uRes, lRes, cRes, rcRes] = await Promise.all([
      api.getIncidents({ scope: 'pending_admin' }),
      api.getAdminUsers(),
      api.getAuditLogs(),
      api.getConfig(),
      api.getRescueContact(),
    ]);
    setPendingRequests(pRes.incidents);
    setUsers(uRes.users);
    setLogs(lRes.logs);
    setConfig(cRes.config);
    setContactForm(rcRes.contact);
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    return subscribeWS((msg) => {
      if (msg.type === 'audit:created') {
        setLogs((prev) => [msg.payload, ...prev.slice(0, 200)]);
      } else if (msg.type === 'config:updated') {
        setConfig(msg.payload);
      } else if (msg.type === 'incident:created' || msg.type === 'incident:updated') {
        void loadAll();
      } else if (msg.type === 'rescue_contact:updated') {
        setContactForm(msg.payload);
      }
    });
  }, [subscribeWS, loadAll]);

  if (user?.role !== 'admin') {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-8 text-center">
        <Shield className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-base font-semibold text-[#101B2D] mt-3">Administrator access required</h2>
        <p className="text-sm text-slate-500 mt-1">
          Sign in with an Administrator account to manage users, configuration, alerts, and audit logs.
        </p>
      </div>
    );
  }

  const handleUserUpdate = async (id: string, payload: { role?: UserRole; active?: boolean }) => {
    try {
      await api.updateAdminUser(id, payload);
      pushToast('User permissions updated', 'success');
      loadAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handlePublishAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createAlert(alertForm);
      pushToast('Demonstration disaster alert broadcast', 'success');
      setAlertForm({
        title: '',
        region: 'Central Hyderabad',
        severity: 'WARNING',
        disasterType: 'Flood',
        message: '',
      });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Alert failed.', 'error');
    }
  };

  const handleSaveConfig = async (patch: Partial<SystemConfig>) => {
    try {
      const res = await api.updateConfig({
        demoMode: patch.demoMode,
        duplicateSimilarityThreshold: patch.duplicateSimilarityThreshold,
        maxDistanceDuplicateKm: patch.maxDistanceDuplicateKm,
      });
      setConfig(res.config);
      setDemoModeFlag(res.config.demoMode);
      pushToast('System configuration saved', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    }
  };

  const handleResetDemo = async () => {
    try {
      await api.resetDemoData();
      pushToast('Demonstration dataset reset to baseline', 'info');
      loadAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Reset failed.', 'error');
    }
  };

  const handleApproveRequest = async (inc: Incident) => {
    setActionBusyId(inc.id);
    try {
      await api.approveIncident(inc.id, {
        overridePriority: priorityOverrides[inc.id] || inc.priorityRecommendation,
        overrideCategory: categoryOverrides[inc.id] || inc.category,
      });
      pushToast(`Request ${inc.id} approved and forwarded to Active Incident Queue.`, 'success');
      await loadAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Approval failed.', 'error');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRejectRequest = async (incId: string) => {
    if (rejectReason.trim().length < 5) {
      pushToast('Please provide a rejection reason (at least 5 characters).', 'warning');
      return;
    }
    setActionBusyId(incId);
    try {
      await api.rejectIncident(incId, rejectReason.trim());
      setRejectingId(null);
      setRejectReason('');
      pushToast(`Request ${incId} rejected. Citizen has been notified.`, 'info');
      await loadAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Rejection failed.', 'error');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleSaveRescueContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactForm) return;
    setSavingContact(true);
    try {
      const res = await api.updateRescueContact({
        name: contactForm.name,
        designation: contactForm.designation,
        contactNumber: contactForm.contactNumber,
        email: contactForm.email,
        team: contactForm.team,
        region: contactForm.region,
      });
      setContactForm(res.contact);
      pushToast('Rescue Team Command Contact updated across Responder dashboards.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update contact.', 'error');
    } finally {
      setSavingContact(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin Dashboard & Request Approvals"
        subtitle="Approvals, rescue coordinator contact, users, and audit logs."
      />

      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-emerald-950/10 rounded-md">
        {(
          [
            { id: 'pending', label: `Pending Requests (${pendingRequests.length})` },
            { id: 'contact', label: 'Rescue Team Contact' },
            { id: 'users', label: `Users (${users.length})` },
            { id: 'audit', label: `Audit Logs (${logs.length})` },
            { id: 'alerts', label: 'Broadcast Alert' },
            { id: 'config', label: 'Configuration' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded transition-colors ${
              tab === item.id ? 'bg-white text-[#163B2B] shadow-sm' : 'text-slate-600 hover:text-[#163B2B]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'pending' && (
        <div className="space-y-4">
          <DecisionSupportNote text="Approved requests enter the responder queue. Rejected requests require a reason." />
          {pendingRequests.length === 0 ? (
            <div className="bg-white border border-emerald-950/10 rounded-md p-6">
              <EmptyState
                title="No pending emergency requests"
                description="All submitted requests have been reviewed."
              />
            </div>
          ) : (
            <div className="space-y-4">
              {pendingRequests.map((inc) => (
                <div
                  key={inc.id}
                  className="bg-white border border-emerald-950/15 rounded-md p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#163B2B]">{inc.id}</span>
                        <PriorityLabel priority={inc.priorityRecommendation} />
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[#A16207]">
                          {inc.verificationStatus === 'Flagged' ? 'Flagged (Check Duplicate)' : 'Pending Admin Review'}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-[#163B2B] mt-1">{inc.title}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Reported by <strong>{inc.reporterName}</strong>
                        {inc.reporterPhone ? ` (${inc.reporterPhone})` : ''} · {formatDateTime(inc.createdAt)}
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-[#166534] bg-[#F1F8F2] border border-emerald-950/10 px-2.5 py-1 rounded">
                      {inc.disasterType} · {inc.region}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    <div className="md:col-span-8 space-y-3">
                      <p className="text-xs text-slate-700 leading-relaxed">{inc.description}</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#F1F8F2] p-3 rounded border border-emerald-950/10">
                        <div>
                          <p className="text-[11px] text-slate-500">Location / Landmark</p>
                          <p className="font-medium text-[#163B2B]">{inc.locationText || 'Not specified'}</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500">People Affected</p>
                          <p className="font-medium text-[#163B2B]">
                            {inc.peopleAffected ?? 'Not specified'}
                          </p>
                        </div>
                        <div className="sm:col-span-2">
                          <p className="text-[11px] text-slate-500">AI Classification &amp; Reasoning</p>
                          <p className="text-slate-700 mt-0.5">{inc.priorityReasoning}</p>
                        </div>
                      </div>
                    </div>

                    {inc.photoDataUrl && (
                      <div className="md:col-span-4">
                        <p className="text-[11px] font-medium text-slate-500 mb-1">Uploaded Photo</p>
                        <img
                          src={inc.photoDataUrl}
                          alt={`Attachment for ${inc.id}`}
                          className="w-full h-36 object-cover rounded border border-emerald-950/15"
                        />
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-end justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                          Confirm Category
                        </label>
                        <select
                          value={categoryOverrides[inc.id] || inc.category}
                          onChange={(e) =>
                            setCategoryOverrides((prev) => ({
                              ...prev,
                              [inc.id]: e.target.value as EmergencyCategory,
                            }))
                          }
                          className="text-xs border border-emerald-950/20 rounded px-2.5 py-1.5 bg-white"
                        >
                          {ALL_EMERGENCY_CATEGORIES.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                          Confirm Priority
                        </label>
                        <select
                          value={priorityOverrides[inc.id] || inc.priorityRecommendation}
                          onChange={(e) =>
                            setPriorityOverrides((prev) => ({
                              ...prev,
                              [inc.id]: e.target.value as PriorityLevel,
                            }))
                          }
                          className="text-xs border border-emerald-950/20 rounded px-2.5 py-1.5 bg-white"
                        >
                          <option value="CRITICAL">CRITICAL</option>
                          <option value="HIGH">HIGH</option>
                          <option value="MEDIUM">MEDIUM</option>
                          <option value="LOW">LOW</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={actionBusyId === inc.id}
                        onClick={() => handleApproveRequest(inc)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve Request
                      </button>
                      <button
                        type="button"
                        disabled={actionBusyId === inc.id}
                        onClick={() => {
                          setRejectingId(rejectingId === inc.id ? null : inc.id);
                          setRejectReason('');
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#B91C1C] bg-red-50 hover:bg-red-100 border border-red-200 rounded-md disabled:opacity-60"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject Request
                      </button>
                    </div>
                  </div>

                  {rejectingId === inc.id && (
                    <div className="p-3.5 rounded-md bg-red-50 border border-red-200 space-y-2.5">
                      <label className="block text-xs font-semibold text-[#B91C1C]">
                        Mandatory Rejection Reason (shared with the citizen)
                      </label>
                      <textarea
                        rows={2}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="e.g., Duplicate report already verified under INC-1001, or insufficient location details to verify."
                        className="w-full px-3 py-2 text-xs bg-white border border-red-200 rounded-md"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={actionBusyId === inc.id}
                          onClick={() => handleRejectRequest(inc.id)}
                          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-red-800 rounded-md"
                        >
                          Confirm Rejection
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingId(null);
                            setRejectReason('');
                          }}
                          className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'contact' && contactForm && (
        <div className="max-w-2xl bg-white border border-emerald-950/10 rounded-md p-6 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <Phone className="w-4 h-4 text-[#15803D]" />
            <div>
              <h2 className="text-sm font-bold text-[#163B2B]">
                Default Rescue Team Head Contact Information
              </h2>
              <p className="text-xs text-slate-500">
                Shown prominently on the Responder Dashboard and pre-filled into AI Rescue Alerts. Use fictional demonstration contacts in demo environments.
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveRescueContact} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Coordinator Name</label>
                <input
                  required
                  value={contactForm.name}
                  onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Designation</label>
                <input
                  required
                  value={contactForm.designation}
                  onChange={(e) => setContactForm({ ...contactForm, designation: e.target.value })}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Contact Number</label>
                <input
                  required
                  value={contactForm.contactNumber}
                  onChange={(e) => setContactForm({ ...contactForm, contactNumber: e.target.value })}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md text-sm font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Email Address</label>
                <input
                  required
                  type="email"
                  value={contactForm.email}
                  onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Team Name</label>
                <input
                  required
                  value={contactForm.team}
                  onChange={(e) => setContactForm({ ...contactForm, team: e.target.value })}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Operational Zone / Region</label>
                <input
                  required
                  value={contactForm.region}
                  onChange={(e) => setContactForm({ ...contactForm, region: e.target.value })}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md text-sm"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <span className="text-[11px] text-slate-500">
                Last updated by {contactForm.updatedByName} · {formatDateTime(contactForm.updatedAt)}
              </span>
              <button
                type="submit"
                disabled={savingContact}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                {savingContact ? 'Saving…' : 'Save Contact Information'}
              </button>
            </div>
          </form>
        </div>
      )}

      {tab === 'users' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F5F7FA] border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4">User</th>
                  <th className="py-2.5 px-4">Organisation</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Account Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-[#F5F7FA]/70">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-[#101B2D] text-sm">{u.name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{u.organization}</td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        onChange={(e) => handleUserUpdate(u.id, { role: e.target.value as UserRole })}
                        className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                      >
                        <option value="citizen">Citizen</option>
                        <option value="responder">Responder</option>
                        <option value="ngo">NGO</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <span className={u.active ? 'text-[#15803D] font-medium' : 'text-slate-400'}>
                        {u.active ? 'Active' : 'Deactivated'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {u.id !== user.id && (
                        <button
                          type="button"
                          onClick={() => handleUserUpdate(u.id, { active: !u.active })}
                          className="text-xs font-semibold text-[#172B4D] hover:text-[#3B82F6]"
                        >
                          {u.active ? 'Deactivate' : 'Reactivate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F1F8F2] border-b border-emerald-950/10 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Target</th>
                  <th className="py-2.5 px-4">Previous State</th>
                  <th className="py-2.5 px-4">Updated State</th>
                  <th className="py-2.5 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                      {formatDateTime(l.timestamp)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className="font-medium text-[#163B2B]">{l.actorName}</span>{' '}
                      <span className="text-slate-400">({l.actorRole})</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-[#15803D]">{l.action}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{l.targetId}</td>
                    <td className="py-2.5 px-4 text-slate-500 font-mono text-[11px]">
                      {l.previousState || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-[#166534] font-mono text-[11px]">
                      {l.updatedState || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{l.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'alerts' && (
        <div className="max-w-2xl bg-white border border-slate-200 rounded-md p-6">
          <h2 className="text-sm font-semibold text-[#101B2D] flex items-center gap-2 mb-4">
            <Bell className="w-4 h-4 text-[#EF4444]" />
            Broadcast Demonstration Disaster Alert
          </h2>
          <form onSubmit={handlePublishAlert} className="space-y-4 text-sm">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Alert Title *</label>
              <input
                required
                minLength={5}
                value={alertForm.title}
                onChange={(e) => setAlertForm({ ...alertForm, title: e.target.value })}
                placeholder="e.g., Simulated heavy rainfall advisory"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Region</label>
                <select
                  value={alertForm.region}
                  onChange={(e) => setAlertForm({ ...alertForm, region: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {REGION_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Severity</label>
                <select
                  value={alertForm.severity}
                  onChange={(e) =>
                    setAlertForm({ ...alertForm, severity: e.target.value as 'CRITICAL' | 'WARNING' | 'INFO' })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="WARNING">WARNING</option>
                  <option value="INFO">INFO</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Hazard Type</label>
                <select
                  value={alertForm.disasterType}
                  onChange={(e) => setAlertForm({ ...alertForm, disasterType: e.target.value as DisasterType })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="Flood">Flood</option>
                  <option value="Cyclone">Cyclone</option>
                  <option value="Earthquake">Earthquake</option>
                  <option value="Landslide">Landslide</option>
                  <option value="Wildfire">Wildfire</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Advisory Message *</label>
              <textarea
                required
                minLength={10}
                rows={3}
                value={alertForm.message}
                onChange={(e) => setAlertForm({ ...alertForm, message: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#EF4444] hover:bg-[#DC2626] rounded-md"
            >
              Publish Alert to Connected Dashboards
            </button>
          </form>
        </div>
      )}

      {tab === 'config' && config && (
        <div className="max-w-2xl bg-white border border-slate-200 rounded-md p-6 space-y-5">
          <DecisionSupportNote text="API keys are managed strictly on the server." />

          <div className="space-y-4 text-sm">
            <label className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4 cursor-pointer">
              <div>
                <p className="font-semibold text-[#101B2D]">Demonstration Mode</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Uses clearly labelled sample data and local NLP classification fallback.
                </p>
              </div>
              <input
                type="checkbox"
                checked={config.demoMode}
                onChange={(e) => handleSaveConfig({ demoMode: e.target.checked })}
                className="w-4 h-4"
              />
            </label>

            <div className="border-b border-slate-100 pb-4">
              <div className="flex justify-between text-xs font-medium text-slate-700">
                <span>Duplicate Similarity Threshold</span>
                <span className="font-mono">{Math.round(config.duplicateSimilarityThreshold * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={0.9}
                step={0.02}
                value={config.duplicateSimilarityThreshold}
                onChange={(e) =>
                  setConfig({ ...config, duplicateSimilarityThreshold: Number(e.target.value) })
                }
                onMouseUp={() =>
                  handleSaveConfig({ duplicateSimilarityThreshold: config.duplicateSimilarityThreshold })
                }
                onTouchEnd={() =>
                  handleSaveConfig({ duplicateSimilarityThreshold: config.duplicateSimilarityThreshold })
                }
                className="w-full mt-2"
              />
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs text-slate-600 border-b border-slate-100 pb-4">
              <div>
                <p className="text-slate-400">Server AI Key Status</p>
                <p className="font-semibold text-[#101B2D] mt-0.5">
                  {config.aiLiveAvailable ? `Configured (${config.aiModel})` : 'Using local NLP fallback'}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Voice Speech-to-Text</p>
                <p className="font-semibold text-[#101B2D] mt-0.5">Not configured</p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <div>
                <p className="text-sm font-semibold text-[#101B2D]">Reset Demonstration Dataset</p>
                <p className="text-xs text-slate-500">Restore original seeded incidents, resources, and duplicate flags.</p>
              </div>
              <button
                type="button"
                onClick={handleResetDemo}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#101B2D] bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Demo Data
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
