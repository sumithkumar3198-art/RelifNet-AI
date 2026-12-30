import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Compass, MapPin, MessageSquare, Send, ShieldCheck, UserCircle } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type {
  Incident,
  MissionMessage,
  MissionStatus,
  ResponderTrackingPoint,
} from '../types/domain';
import { IncidentMapView } from '../components/maps/IncidentMapView';
import { PageHeader, PriorityLabel } from '../components/ui/Primitives';
import {
  ALL_MISSION_STATUSES,
  formatDateTime,
  getMissionStatusMeta,
} from '../utils/format';

export function MissionControlPage() {
  const { user, pushToast, subscribeWS } = useAuth();
  const [missions, setMissions] = useState<Incident[]>([]);
  const [messages, setMessages] = useState<MissionMessage[]>([]);
  const [tracking, setTracking] = useState<ResponderTrackingPoint[]>([]);
  const [selectedMissionId, setSelectedMissionId] = useState<string>('');
  const [noteInput, setNoteInput] = useState('');
  const [msgInput, setMsgInput] = useState('');
  const [busy, setBusy] = useState(false);

  const loadMissions = useCallback(async () => {
    try {
      const res = await api.getMissions();
      setMissions(res.missions);
      setMessages(res.messages);
      setTracking(res.tracking);
      if (!selectedMissionId && res.missions.length > 0) {
        setSelectedMissionId(res.missions[0].id);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to load missions.', 'error');
    }
  }, [pushToast, selectedMissionId]);

  useEffect(() => {
    void loadMissions();
  }, [loadMissions]);

  useEffect(() => {
    return subscribeWS((msg) => {
      if (msg.type === 'mission:message') {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.payload.id)) return prev;
          return [...prev, msg.payload];
        });
      }
      if (msg.type === 'incident:updated' || msg.type === 'assignment:created') {
        void loadMissions();
      }
    });
  }, [loadMissions, subscribeWS]);

  const selectedMission = missions.find((m) => m.id === selectedMissionId) || missions[0] || null;

  const missionMessages = useMemo(() => {
    if (!selectedMission) return [];
    return messages.filter((m) => m.incidentId === selectedMission.id);
  }, [messages, selectedMission]);

  const myTracking = useMemo(() => {
    if (!user) return null;
    return tracking.find((t) => t.responderId === user.id) || null;
  }, [tracking, user]);

  const handleStatusChange = async (missionStatus: MissionStatus) => {
    if (!selectedMission) return;
    setBusy(true);
    try {
      const res = await api.updateMissionStatus(
        selectedMission.id,
        missionStatus,
        noteInput.trim() || undefined
      );
      setMissions((prev) => prev.map((m) => (m.id === res.incident.id ? res.incident : m)));
      setNoteInput('');
      pushToast(`Mission ${selectedMission.id} updated to ${missionStatus}.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not update mission status.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMission || !msgInput.trim()) return;
    try {
      const res = await api.sendMissionMessage(selectedMission.id, msgInput.trim());
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setMsgInput('');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Message failed.', 'error');
    }
  };

  const handleToggleConsent = async () => {
    if (!user) return;
    const nextConsent = !(myTracking?.consentGiven ?? false);
    try {
      const res = await api.updateMyTracking({
        consentGiven: nextConsent,
        status: nextConsent ? myTracking?.status || 'Available' : 'Off Duty',
      });
      setTracking((prev) => {
        const idx = prev.findIndex((t) => t.responderId === res.tracking.responderId);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = res.tracking;
          return next;
        }
        return [res.tracking, ...prev];
      });
      pushToast(
        nextConsent
          ? 'Simulated location sharing enabled (with explicit consent).'
          : 'Location sharing disabled.',
        'info'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Tracking preference update failed.', 'error');
    }
  };

  if (!user) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Responder Mission Control"
        subtitle="Six-stage mission tracking, coordinator chat, and location consent."
      />

      {/* Responder Profile & Consent Bar */}
      <div className="bg-white border border-emerald-950/10 rounded-md p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <UserCircle className="w-10 h-10 text-[#15803D]" />
          <div>
            <p className="text-sm font-semibold text-[#163B2B]">{user.name}</p>
            <p className="text-xs text-slate-500">
              {user.organization} · {user.region}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <ShieldCheck className="w-4 h-4 text-[#15803D]" />
            Tracking Mode: <strong>Simulated Demo</strong>
          </span>
          <button
            type="button"
            onClick={handleToggleConsent}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors ${
              myTracking?.consentGiven
                ? 'bg-[#15803D] text-white border-[#15803D]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {myTracking?.consentGiven ? 'Consent Active · Pause Sharing' : 'Enable Consented Tracking'}
          </button>
        </div>
      </div>

      {/* Main Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Mission Queue */}
        <div className="lg:col-span-4 bg-white border border-emerald-950/10 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-emerald-950/10 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#163B2B] flex items-center gap-1.5">
              <Compass className="w-4 h-4 text-[#15803D]" />
              Missions ({missions.length})
            </h2>
          </div>
          <div className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
            {missions.map((m) => {
              const active = selectedMission?.id === m.id;
              const stage = m.missionStatus || 'Assigned';
              const meta = getMissionStatusMeta(stage);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMissionId(m.id)}
                  className={`w-full p-4 text-left transition-colors ${
                    active ? 'bg-emerald-50' : 'hover:bg-[#F1F8F2]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-slate-500">{m.id}</span>
                    <PriorityLabel priority={m.priorityRecommendation} />
                  </div>
                  <p className="text-sm font-semibold text-[#1F2937] mt-1 line-clamp-1">{m.title}</p>
                  <div className="mt-1.5 flex items-center justify-between text-[11px]">
                    <span className="text-slate-500 truncate">{m.region}</span>
                    <span className={`inline-flex items-center gap-1 font-medium ${meta.textColor}`}>
                      <span className={`w-1.5 h-1.5 rounded-sm ${meta.markerColor}`} />
                      {stage}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mission Detail + 6-Stage Stepper + Live Messaging */}
        <div className="lg:col-span-8 space-y-6">
          {selectedMission ? (
            <>
              <div className="bg-white border border-emerald-950/10 rounded-md p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-slate-500">
                      {selectedMission.id} · {selectedMission.state || 'Telangana'} ·{' '}
                      {selectedMission.category}
                    </p>
                    <h2 className="text-lg font-semibold text-[#163B2B] mt-0.5">
                      {selectedMission.title}
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">{selectedMission.description}</p>
                  </div>
                  <PriorityLabel priority={selectedMission.priorityRecommendation} />
                </div>

                {/* 6-Stage Mission Status Progression */}
                <div className="mt-5 pt-4 border-t border-slate-100">
                  <p className="text-xs font-semibold text-[#163B2B] mb-3">
                    Mission Progress Stage
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {ALL_MISSION_STATUSES.map((stage) => {
                      const current = (selectedMission.missionStatus || 'Assigned') === stage;
                      return (
                        <button
                          key={stage}
                          type="button"
                          disabled={busy}
                          onClick={() => handleStatusChange(stage)}
                          className={`px-2 py-2 text-[11px] font-semibold rounded-md border transition-colors ${
                            current
                              ? 'bg-[#15803D] text-white border-[#15803D]'
                              : 'bg-[#F1F8F2] text-slate-700 border-emerald-950/10 hover:border-[#15803D]'
                          }`}
                        >
                          {stage}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Optional handoff note attached to next status update…"
                    className="mt-3 w-full text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md px-3 py-2 text-[#1F2937]"
                  />
                </div>
              </div>

              {/* Map + Live Messaging Split */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className="bg-white border border-emerald-950/10 rounded-md overflow-hidden">
                  <div className="px-4 py-3 border-b border-emerald-950/10 flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#163B2B] inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#15803D]" />
                      Mission Location & Simulated Team Position
                    </span>
                  </div>
                  <IncidentMapView
                    incidents={[selectedMission]}
                    reliefCenters={[]}
                    resources={[]}
                    affectedZones={[]}
                    heightClass="h-[260px]"
                    showIncidents
                    showZones={false}
                    showCenters={false}
                    showResources={false}
                  />
                </div>

                <div className="bg-white border border-emerald-950/10 rounded-md flex flex-col h-[304px]">
                  <div className="px-4 py-3 border-b border-emerald-950/10 flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#163B2B] inline-flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-[#15803D]" />
                      Live Coordinator Channel
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">WebSocket</span>
                  </div>
                  <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
                    {missionMessages.length === 0 ? (
                      <p className="text-xs text-slate-400">No messages on this mission yet.</p>
                    ) : (
                      missionMessages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-md px-3 py-2 text-xs ${
                            m.senderId === user.id
                              ? 'bg-[#163B2B] text-white ml-6'
                              : 'bg-[#F1F8F2] text-[#1F2937] mr-6 border border-emerald-950/10'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px] opacity-75">
                            <span className="font-semibold">{m.senderName}</span>
                            <span>{formatDateTime(m.timestamp)}</span>
                          </div>
                          <p className="mt-1">{m.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={handleSendMessage} className="p-2.5 border-t border-emerald-950/10 flex gap-2">
                    <input
                      type="text"
                      value={msgInput}
                      onChange={(e) => setMsgInput(e.target.value)}
                      placeholder="Send field update…"
                      className="flex-1 text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md px-3 py-2 text-[#1F2937]"
                    />
                    <button
                      type="submit"
                      disabled={!msgInput.trim()}
                      className="px-3 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-50"
                      aria-label="Send message"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white border border-emerald-950/10 rounded-md p-6 text-sm text-slate-500">
              No active missions available yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
