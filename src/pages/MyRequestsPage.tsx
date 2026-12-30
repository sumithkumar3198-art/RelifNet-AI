import React, { useCallback, useEffect, useState } from 'react';
import { Check, Clock, FileWarning, UserCheck, XCircle } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { Incident, IncidentHistoryEntry } from '../types/domain';
import type { AppRoute } from '../layouts/DashboardLayout';
import {
  EmptyState,
  PageHeader,
  PriorityLabel,
  StatusLabel,
  VerificationLabel,
} from '../components/ui/Primitives';
import { formatDateTime, getWorkflowStatusLabel } from '../utils/format';

interface MyRequestsPageProps {
  onNavigate: (route: AppRoute, context?: { incidentId?: string }) => void;
}

const TRACKER_STEPS = [
  'Request Submitted',
  'Administrator Verified',
  'Responder Assigned',
  'Rescue Team Notified',
  'Response in Progress',
  'Assistance Provided',
  'Resolved',
] as const;

function getCompletedStepCount(inc: Incident): number {
  if (inc.status === 'Rejected') return 1;
  switch (inc.status) {
    case 'Resolved':
      return 7;
    case 'Assistance Provided':
      return 6;
    case 'In Progress':
      return 5;
    case 'Rescue Team Notified':
      return 4;
    case 'Assigned':
      return 3;
    case 'Verified':
      return inc.assignedResponderId ? 3 : 2;
    case 'Reported':
    case 'Under Verification':
    default:
      return inc.verificationStatus === 'Verified' ? 2 : 1;
  }
}

export function MyRequestsPage({ onNavigate }: MyRequestsPageProps) {
  const { user, subscribeWS } = useAuth();
  const [requests, setRequests] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [historyById, setHistoryById] = useState<Record<string, IncidentHistoryEntry[]>>({});

  const loadRequests = useCallback(async () => {
    try {
      const res = await api.getIncidents();
      const own = user?.role === 'admin'
        ? res.incidents
        : res.incidents.filter((i) => i.reportedBy === user?.id);
      setRequests(own);
      if (own.length > 0 && !expandedId) {
        setExpandedId(own[0].id);
      }
    } catch {
      // Handled gracefully
    } finally {
      setLoading(false);
    }
  }, [user, expandedId]);

  const loadHistory = useCallback(async (id: string) => {
    try {
      const res = await api.getIncidentDetail(id);
      setHistoryById((prev) => ({ ...prev, [id]: res.history }));
    } catch {
      // Ignore transient error
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    if (expandedId) {
      void loadHistory(expandedId);
    }
  }, [expandedId, loadHistory]);

  useEffect(() => {
    return subscribeWS((msg) => {
      if (msg.type === 'incident:created' || msg.type === 'incident:updated') {
        void loadRequests();
        if (expandedId && msg.payload.id === expandedId) {
          void loadHistory(expandedId);
        }
      }
    });
  }, [subscribeWS, loadRequests, loadHistory, expandedId]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Emergency Requests"
        subtitle="Status tracking for your submitted emergency requests."
        action={
          <button
            type="button"
            onClick={() => onNavigate('report')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md"
          >
            <FileWarning className="w-3.5 h-3.5" />
            Submit New Request
          </button>
        }
      />

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((n) => (
            <div key={n} className="h-44 bg-white border border-emerald-950/10 rounded-md animate-pulse" />
          ))}
        </div>
      ) : requests.length === 0 ? (
        <div className="bg-white border border-emerald-950/10 rounded-md p-8">
          <EmptyState
            title="No emergency requests submitted yet"
            description="Submitted requests and progress updates appear here."
            action={
              <button
                type="button"
                onClick={() => onNavigate('report')}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#15803D] rounded-md"
              >
                Report Emergency
              </button>
            }
          />
        </div>
      ) : (
        <div className="space-y-5">
          {requests.map((inc) => {
            const completed = getCompletedStepCount(inc);
            const isRejected = inc.status === 'Rejected';
            const isExpanded = expandedId === inc.id;
            const history = historyById[inc.id] || [];

            return (
              <div
                key={inc.id}
                className="bg-white border border-emerald-950/15 rounded-md overflow-hidden"
              >
                <div className="p-5 space-y-4">
                  {/* Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#163B2B]">{inc.id}</span>
                        <PriorityLabel priority={inc.priorityRecommendation} />
                        <VerificationLabel status={inc.verificationStatus} />
                      </div>
                      <h2 className="text-base font-bold text-[#163B2B] mt-1">{inc.title}</h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {inc.category} · Submitted {formatDateTime(inc.createdAt)} ·{' '}
                        {inc.locationText || inc.region}
                      </p>
                    </div>
                    <div className="text-right">
                      <StatusLabel status={inc.status} />
                      <p className="text-[11px] text-slate-500 mt-1">
                        {getWorkflowStatusLabel(inc.status)}
                      </p>
                    </div>
                  </div>

                  {/* Rejection Banner if Rejected */}
                  {isRejected && (
                    <div className="p-3.5 rounded-md bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-[#B91C1C]">
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Request Not Approved by Administrator</p>
                        <p className="mt-0.5">
                          Reason: {inc.rejectionReason || 'No reason provided.'}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Visual 7-Step Progress Tracker */}
                  {!isRejected && (
                    <div className="pt-2 pb-1">
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                        {TRACKER_STEPS.map((label, idx) => {
                          const stepNum = idx + 1;
                          const done = stepNum <= completed;
                          const isCurrent = stepNum === completed;
                          return (
                            <div
                              key={label}
                              className={`p-2.5 rounded-md border text-center transition-colors ${
                                done
                                  ? isCurrent
                                    ? 'bg-[#163B2B] border-[#163B2B] text-white'
                                    : 'bg-[#F1F8F2] border-[#15803D]/40 text-[#163B2B]'
                                  : 'bg-slate-50 border-slate-200 text-slate-400'
                              }`}
                            >
                              <div
                                className={`w-6 h-6 mx-auto rounded-full flex items-center justify-center text-[11px] font-bold mb-1.5 ${
                                  done
                                    ? isCurrent
                                      ? 'bg-[#86EFAC] text-[#163B2B]'
                                      : 'bg-[#15803D] text-white'
                                    : 'bg-slate-200 text-slate-500'
                                }`}
                              >
                                {done ? <Check className="w-3.5 h-3.5" /> : stepNum}
                              </div>
                              <p className="text-[10px] font-semibold leading-tight">{label}</p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Summary Metadata Row */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
                    <div className="flex flex-wrap items-center gap-4 text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-[#15803D]" />
                        Responder:{' '}
                        <strong className="text-[#163B2B]">
                          {inc.assignedResponderName || 'Awaiting assignment'}
                        </strong>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-[#15803D]" />
                        Latest update: {formatDateTime(inc.updatedAt)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : inc.id)}
                      className="text-xs font-semibold text-[#15803D] hover:underline"
                    >
                      {isExpanded ? 'Hide Timeline' : 'View Full Timeline'}
                    </button>
                  </div>
                </div>

                {/* Expanded Timeline */}
                {isExpanded && (
                  <div className="bg-[#F1F8F2] border-t border-emerald-950/10 px-5 py-4 space-y-2.5">
                    <p className="text-xs font-semibold text-[#163B2B]">Status Update History</p>
                    {history.length === 0 ? (
                      <p className="text-xs text-slate-500">Loading timeline…</p>
                    ) : (
                      history.map((h) => (
                        <div key={h.id} className="text-xs border-l-2 border-[#15803D] pl-3 py-0.5">
                          <p className="font-semibold text-[#163B2B]">
                            {h.previousStatus} → {h.newStatus}
                          </p>
                          <p className="text-slate-600 mt-0.5">{h.note}</p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {h.updatedByName} · {formatDateTime(h.timestamp)}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
