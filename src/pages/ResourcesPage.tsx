import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, Sparkles, Edit3, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type {
  AvailabilityStatus,
  Incident,
  Resource,
  ResourceCategory,
  ResourceRecommendation,
} from '../types/domain';
import {
  AvailabilityLabel,
  DecisionSupportNote,
  EmptyState,
  Modal,
  PageHeader,
} from '../components/ui/Primitives';
import {
  ALL_RESOURCE_CATEGORIES,
  REGION_OPTIONS,
  formatRelativeTime,
} from '../utils/format';

export function ResourcesPage() {
  const { user, subscribeWS, pushToast } = useAuth();
  const [resources, setResources] = useState<Resource[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const [matcherIncidentId, setMatcherIncidentId] = useState('');
  const [recommendations, setRecommendations] = useState<ResourceRecommendation[]>([]);
  const [matchingLoading, setMatchingLoading] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Resource | null>(null);
  const [form, setForm] = useState({
    name: '',
    category: 'Medical Teams' as ResourceCategory,
    quantity: 1,
    unit: 'teams',
    locationText: '',
    region: 'Central Hyderabad',
    latitude: 17.4065,
    longitude: 78.498,
    organizationName: '',
    availabilityStatus: 'Available' as AvailabilityStatus,
    contactChannel: '',
  });

  const canManage = user?.role === 'admin' || user?.role === 'ngo' || user?.role === 'responder';

  const loadData = useCallback(async () => {
    try {
      const [resRes, incRes] = await Promise.all([api.getResources(), api.getIncidents({ scope: 'map' })]);
      setResources(resRes.resources);
      setIncidents(incRes.incidents.filter((i) => i.status !== 'Resolved'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    return subscribeWS((msg) => {
      if (
        msg.type === 'resource:created' ||
        msg.type === 'resource:updated' ||
        msg.type === 'resource:deleted' ||
        msg.type === 'assignment:created'
      ) {
        loadData();
      }
    });
  }, [subscribeWS, loadData]);

  const runMatcher = async (incidentId: string) => {
    setMatcherIncidentId(incidentId);
    if (!incidentId) {
      setRecommendations([]);
      return;
    }
    setMatchingLoading(true);
    try {
      const res = await api.getResourceRecommendations(incidentId);
      setRecommendations(res.recommendations);
    } finally {
      setMatchingLoading(false);
    }
  };

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      category: 'Medical Teams',
      quantity: 1,
      unit: 'teams',
      locationText: '',
      region: user?.region || 'Central Hyderabad',
      latitude: 17.4065,
      longitude: 78.498,
      organizationName: user?.organization || '',
      availabilityStatus: 'Available',
      contactChannel: '',
    });
    setModalOpen(true);
  };

  const openEdit = (r: Resource) => {
    setEditing(r);
    setForm({
      name: r.name,
      category: r.category,
      quantity: r.quantity,
      unit: r.unit,
      locationText: r.locationText,
      region: r.region,
      latitude: r.latitude,
      longitude: r.longitude,
      organizationName: r.organizationName,
      availabilityStatus: r.availabilityStatus,
      contactChannel: r.contactChannel,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await api.updateResource(editing.id, form);
        pushToast(`Updated resource ${form.name}`, 'success');
      } else {
        await api.createResource(form);
        pushToast(`Registered resource ${form.name}`, 'success');
      }
      setModalOpen(false);
      loadData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to save resource.', 'error');
    }
  };

  const handleDelete = async (id: string, name: string) => {
    try {
      await api.deleteResource(id);
      pushToast(`Removed ${name}`, 'info');
      loadData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to delete resource.', 'error');
    }
  };

  const handleConfirmAssign = async (rec: ResourceRecommendation) => {
    if (!matcherIncidentId) return;
    try {
      await api.createAssignment({
        incidentId: matcherIncidentId,
        resourceId: rec.resource.id,
        quantityAllocated: 1,
        notes: 'Confirmed from Smart Resource Management panel.',
      });
      pushToast(`Assigned ${rec.resource.name} to ${matcherIncidentId}`, 'success');
      loadData();
      runMatcher(matcherIncidentId);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Assignment failed.', 'error');
    }
  };

  const filtered = resources.filter((r) => {
    const matchCat = categoryFilter === 'All' || r.category === categoryFilter;
    const matchStatus = statusFilter === 'All' || r.availabilityStatus === statusFilter;
    const q = search.trim().toLowerCase();
    const matchQ =
      !q ||
      r.name.toLowerCase().includes(q) ||
      r.organizationName.toLowerCase().includes(q) ||
      r.locationText.toLowerCase().includes(q) ||
      r.region.toLowerCase().includes(q);
    return matchCat && matchStatus && matchQ;
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Smart Resource Management"
        subtitle="Inventory of teams, supplies, shelters, and transport."
        action={
          canManage && (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#101B2D] rounded-md hover:bg-[#172B4D]"
            >
              <Plus className="w-4 h-4" />
              Add Resource
            </button>
          )
        }
      />

      <DecisionSupportNote text="Matching ranks by category, availability, and distance. Admin confirmation required." />

      {/* Smart Resource Matching Bar */}
      <div className="bg-white border border-slate-200 rounded-md p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#101B2D] flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#3B82F6]" />
              Resource Matching Recommendation Engine
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select an active incident to rank potentially relevant available resources.
            </p>
          </div>
          <select
            value={matcherIncidentId}
            onChange={(e) => runMatcher(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white min-w-[260px]"
          >
            <option value="">Choose an active incident...</option>
            {incidents.map((inc) => (
              <option key={inc.id} value={inc.id}>
                {inc.id} · {inc.category} ({inc.priorityRecommendation})
              </option>
            ))}
          </select>
        </div>

        {matchingLoading && (
          <div className="mt-4 h-16 bg-slate-100 rounded animate-pulse" />
        )}

        {!matchingLoading && matcherIncidentId && recommendations.length > 0 && (
          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 border-t border-slate-100 pt-4">
            {recommendations.slice(0, 3).map((rec) => (
              <div
                key={rec.resource.id}
                className="p-3.5 bg-[#F5F7FA] border border-slate-200 rounded-md flex flex-col justify-between gap-3"
              >
                <div className="text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#101B2D] truncate">{rec.resource.name}</span>
                    <span className="font-mono text-[#1D4ED8] shrink-0">{rec.matchScore}%</span>
                  </div>
                  <p className="text-slate-600 mt-1 leading-relaxed">{rec.reason}</p>
                </div>
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => handleConfirmAssign(rec)}
                    className="w-full py-1.5 px-3 text-xs font-semibold text-white bg-[#172B4D] rounded hover:bg-[#101B2D]"
                  >
                    Confirm Allocation (1 unit)
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Resource Inventory Table */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search resource, NGO, depot..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="All">All categories</option>
            {ALL_RESOURCE_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="All">All statuses</option>
            <option value="Available">Available</option>
            <option value="Limited">Limited</option>
            <option value="Deployed">Deployed</option>
            <option value="Offline">Offline</option>
          </select>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((n) => <div key={n} className="h-10 bg-slate-100 rounded animate-pulse" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching resources found"
              description="Clear filters or register a resource."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F5F7FA] border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Resource</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4 text-right">Available Qty</th>
                  <th className="py-2.5 px-4">Location</th>
                  <th className="py-2.5 px-4">Organisation</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Updated</th>
                  {canManage && <th className="py-2.5 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F5F7FA]/80">
                    <td className="py-3 px-4 min-w-[200px]">
                      <p className="font-semibold text-[#101B2D] text-sm">{r.name}</p>
                      <p className="text-[11px] font-mono text-slate-500">{r.id}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{r.category}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#101B2D] whitespace-nowrap">
                      {r.quantity} <span className="font-sans font-normal text-slate-500">{r.unit}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-[180px] truncate">{r.locationText}</td>
                    <td className="py-3 px-4 text-slate-600 max-w-[180px] truncate">{r.organizationName}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <AvailabilityLabel status={r.availabilityStatus} />
                    </td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">{formatRelativeTime(r.lastUpdated)}</td>
                    {canManage && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEdit(r)}
                            className="p-1 text-slate-500 hover:text-[#101B2D]"
                            aria-label={`Edit ${r.name}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {user?.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() => handleDelete(r.id, r.name)}
                              className="p-1 text-slate-500 hover:text-[#EF4444]"
                              aria-label={`Delete ${r.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        title={editing ? `Edit Resource · ${editing.id}` : 'Register Relief Resource'}
        subtitle="Keep quantities and locations accurate for matching."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4 text-sm">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Resource Name *</label>
            <input
              required
              minLength={3}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as ResourceCategory })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                {ALL_RESOURCE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Availability</label>
              <select
                value={form.availabilityStatus}
                onChange={(e) => setForm({ ...form, availabilityStatus: e.target.value as AvailabilityStatus })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="Available">Available</option>
                <option value="Limited">Limited</option>
                <option value="Deployed">Deployed</option>
                <option value="Offline">Offline</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quantity</label>
              <input
                type="number"
                min={0}
                required
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
              <input
                required
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                placeholder="kits, teams, packs, beds"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Region</label>
              <select
                value={form.region}
                onChange={(e) => setForm({ ...form, region: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                {REGION_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Location Name *</label>
              <input
                required
                value={form.locationText}
                onChange={(e) => setForm({ ...form, locationText: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Latitude</label>
              <input
                type="number"
                step="0.0001"
                required
                value={form.latitude}
                onChange={(e) => setForm({ ...form, latitude: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Longitude</label>
              <input
                type="number"
                step="0.0001"
                required
                value={form.longitude}
                onChange={(e) => setForm({ ...form, longitude: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Organisation</label>
              <input
                value={form.organizationName}
                onChange={(e) => setForm({ ...form, organizationName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contact Channel</label>
              <input
                value={form.contactChannel}
                onChange={(e) => setForm({ ...form, contactChannel: e.target.value })}
                placeholder="VHF Ch / Ext"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-[#101B2D]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#101B2D] rounded-md hover:bg-[#172B4D]"
            >
              {editing ? 'Save Changes' : 'Register Resource'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
