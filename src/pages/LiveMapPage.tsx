import React, { useCallback, useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { AffectedZone, Incident, ReliefCenter, Resource } from '../types/domain';
import type { AppRoute } from '../layouts/DashboardLayout';
import { IncidentMapView } from '../components/maps/IncidentMapView';
import {
  AvailabilityLabel,
  DecisionSupportNote,
  PageHeader,
  PriorityLabel,
  StatusLabel,
  VerificationLabel,
} from '../components/ui/Primitives';
import { ALL_EMERGENCY_CATEGORIES, formatRelativeTime } from '../utils/format';

interface LiveMapPageProps {
  onNavigate: (route: AppRoute, context?: { incidentId?: string }) => void;
}

export function LiveMapPage({ onNavigate }: LiveMapPageProps) {
  const { user, subscribeWS } = useAuth();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [reliefCenters, setReliefCenters] = useState<ReliefCenter[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [affectedZones, setAffectedZones] = useState<AffectedZone[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [showIncidents, setShowIncidents] = useState(true);
  const [showCenters, setShowCenters] = useState(true);
  const [showResources, setShowResources] = useState(true);
  const [showZones, setShowZones] = useState(true);

  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
  const [selectedResource, setSelectedResource] = useState<Resource | null>(null);
  const [selectedCenter, setSelectedCenter] = useState<ReliefCenter | null>(null);

  const loadLayers = useCallback(async () => {
    try {
      const res = await api.getMapLayers();
      setIncidents(res.incidents);
      setReliefCenters(res.reliefCenters);
      setResources(res.resources);
      setAffectedZones(res.affectedZones);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLayers();
  }, [loadLayers]);

  useEffect(() => {
    return subscribeWS((msg) => {
      if (
        msg.type === 'incident:created' ||
        msg.type === 'incident:updated' ||
        msg.type === 'resource:created' ||
        msg.type === 'resource:updated'
      ) {
        loadLayers();
      }
    });
  }, [subscribeWS, loadLayers]);

  const filteredIncidents = incidents.filter((inc) => {
    const matchesCat = categoryFilter === 'All' || inc.category === categoryFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      inc.id.toLowerCase().includes(q) ||
      inc.title.toLowerCase().includes(q) ||
      (inc.locationText || '').toLowerCase().includes(q) ||
      inc.region.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  const clearSelection = () => {
    setSelectedIncident(null);
    setSelectedResource(null);
    setSelectedCenter(null);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Live Incident Map"
        subtitle="Geospatial view of incidents, relief centres, resources, and hazard zones."
      />

      <DecisionSupportNote text="DEMONSTRATION DATA: Plotted locations are fictional sample records, not live emergencies." />

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search incident ID, road, area..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30"
          >
            <option value="All">All categories</option>
            {ALL_EMERGENCY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showIncidents}
              onChange={(e) => setShowIncidents(e.target.checked)}
            />
            Incidents ({filteredIncidents.length})
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showCenters}
              onChange={(e) => setShowCenters(e.target.checked)}
            />
            Relief centres ({reliefCenters.length})
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showResources}
              onChange={(e) => setShowResources(e.target.checked)}
            />
            Resources ({resources.length})
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showZones}
              onChange={(e) => setShowZones(e.target.checked)}
            />
            Affected zones
          </label>
        </div>
      </div>

      {/* Map + Side Detail Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className={selectedIncident || selectedResource || selectedCenter ? 'lg:col-span-8' : 'lg:col-span-12'}>
          {loading ? (
            <div className="h-[560px] bg-slate-100 border border-slate-200 rounded-md animate-pulse" />
          ) : (
            <IncidentMapView
              incidents={filteredIncidents}
              reliefCenters={reliefCenters}
              resources={resources}
              affectedZones={affectedZones}
              showIncidents={showIncidents}
              showCenters={showCenters}
              showResources={showResources}
              showZones={showZones}
              selectedIncidentId={selectedIncident?.id}
              onSelectIncident={(inc) => {
                setSelectedResource(null);
                setSelectedCenter(null);
                setSelectedIncident(inc);
              }}
              onSelectResource={(res) => {
                setSelectedIncident(null);
                setSelectedCenter(null);
                setSelectedResource(res);
              }}
              onSelectCenter={(ctr) => {
                setSelectedIncident(null);
                setSelectedResource(null);
                setSelectedCenter(ctr);
              }}
            />
          )}

          {/* Map Legend */}
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444]" /> Medical / Rescue
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6]" /> Food & Water
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" /> Shelter
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#101B2D]" /> Relief Centre / Command
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rotate-45 bg-[#22C55E]" /> Available Resource
            </span>
          </div>
        </div>

        {(selectedIncident || selectedResource || selectedCenter) && (
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-5">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <p className="text-[11px] font-mono text-slate-500">
                  {selectedIncident?.id || selectedResource?.id || selectedCenter?.id}
                </p>
                <h2 className="text-sm font-semibold text-[#101B2D] mt-0.5">
                  {selectedIncident?.title || selectedResource?.name || selectedCenter?.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={clearSelection}
                className="p-1 text-slate-400 hover:text-[#101B2D]"
                aria-label="Close details panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedIncident && (
              <div className="mt-4 space-y-3 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <PriorityLabel priority={selectedIncident.priorityRecommendation} />
                  <VerificationLabel status={selectedIncident.verificationStatus} />
                  <StatusLabel status={selectedIncident.status} />
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {selectedIncident.description}
                </p>
                <div className="border-t border-slate-100 pt-3 space-y-1.5 text-xs text-slate-600">
                  <p><strong>Category:</strong> {selectedIncident.category}</p>
                  <p><strong>Location:</strong> {selectedIncident.locationText || 'Not specified'}</p>
                  <p><strong>Region:</strong> {selectedIncident.region}</p>
                  <p><strong>People affected:</strong> {selectedIncident.peopleAffected ?? 'Unknown'}</p>
                  <p><strong>Reported:</strong> {formatRelativeTime(selectedIncident.createdAt)}</p>
                  <p><strong>Assigned:</strong> {selectedIncident.assignedResponderName || 'Unassigned'}</p>
                </div>
                <div className="pt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('ai-analysis', { incidentId: selectedIncident.id })}
                    className="px-3 py-1.5 text-xs font-semibold text-[#101B2D] bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    Inspect AI Analysis
                  </button>
                  {user?.role !== 'citizen' && (
                    <button
                      type="button"
                      onClick={() => onNavigate('coordination', { incidentId: selectedIncident.id })}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#101B2D] rounded-md hover:bg-[#172B4D]"
                    >
                      Coordinate Response
                    </button>
                  )}
                </div>
              </div>
            )}

            {selectedResource && (
              <div className="mt-4 space-y-3 text-xs text-slate-600">
                <AvailabilityLabel status={selectedResource.availabilityStatus} />
                <p><strong>Category:</strong> {selectedResource.category}</p>
                <p><strong>Quantity:</strong> <span className="font-mono">{selectedResource.quantity}</span> {selectedResource.unit}</p>
                <p><strong>Organisation:</strong> {selectedResource.organizationName}</p>
                <p><strong>Location:</strong> {selectedResource.locationText}</p>
                <p><strong>Contact:</strong> {selectedResource.contactChannel}</p>
                <button
                  type="button"
                  onClick={() => onNavigate('resources')}
                  className="mt-2 px-3 py-1.5 text-xs font-semibold text-white bg-[#172B4D] rounded-md"
                >
                  Open Resource Manager
                </button>
              </div>
            )}

            {selectedCenter && (
              <div className="mt-4 space-y-2 text-xs text-slate-600">
                <p><strong>Type:</strong> {selectedCenter.type}</p>
                <p><strong>Status:</strong> {selectedCenter.status}</p>
                <p><strong>Region:</strong> {selectedCenter.region}</p>
                <p>
                  <strong>Occupancy:</strong>{' '}
                  <span className="font-mono tabular-nums">
                    {selectedCenter.occupancy} / {selectedCenter.capacity}
                  </span>
                </p>
                <p><strong>Contact:</strong> <span className="font-mono">{selectedCenter.contact}</span></p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
