import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  LogOut,
  Mail,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import {
  clearCachedGmailToken,
  connectGmail,
  disconnectGmail,
  getGmailAccessToken,
  initGmailAuth,
} from '../services/gmailAuth';
import type {
  AlertNotificationRecord,
  Incident,
  IncidentHistoryEntry,
  IncidentStatus,
  RescueTeamContact,
} from '../types/domain';
import {
  DecisionSupportNote,
  EmptyState,
  PageHeader,
  PriorityLabel,
  StatusLabel,
  VerificationLabel,
} from '../components/ui/Primitives';
import {
  RESPONDER_WORKFLOW_STATUSES,
  formatDateTime,
  getWorkflowStatusLabel,
  sortIncidentsByPriority,
} from '../utils/format';

interface ResponderQueuePageProps {
  initialIncidentId?: string | null;
}

const FILTER_OPTIONS = [
  'All Incidents',
  'Critical',
  'High',
  'Medium',
  'Low',
  'Medical Assistance',
  'Rescue Assistance',
  'Food and Water',
  'Shelter',
  'Other Emergencies',
] as const;

type QueueFilter = (typeof FILTER_OPTIONS)[number];

const OTHER_CATEGORIES = new Set([
  'Transportation',
  'Infrastructure Damage',
  'General Assistance',
]);

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function ResponderQueuePage({ initialIncidentId }: ResponderQueuePageProps) {
  const { user, demoMode, subscribeWS, pushToast } = useAuth();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [contact, setContact] = useState<RescueTeamContact | null>(null);
  const [alertHistory, setAlertHistory] = useState<AlertNotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeFilter, setActiveFilter] = useState<QueueFilter>('All Incidents');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(initialIncidentId ?? null);

  // Selected incident details
  const [selectedHistory, setSelectedHistory] = useState<IncidentHistoryEntry[]>([]);
  const [selectedAlerts, setSelectedAlerts] = useState<AlertNotificationRecord[]>([]);

  // Status update form
  const [nextStatus, setNextStatus] = useState<IncidentStatus>('Assigned');
  const [statusNote, setStatusNote] = useState('');
  const [sendSmsAlert, setSendSmsAlert] = useState(false);
  const [sendGmailAlert, setSendGmailAlert] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Gmail OAuth state (token lives in memory only)
  const [gmailEmail, setGmailEmail] = useState<string | null>(null);
  const [gmailToken, setGmailToken] = useState<string | null>(null);
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [sendingGmail, setSendingGmail] = useState(false);
  const [pendingGmailConfirm, setPendingGmailConfirm] = useState<{
    incident: Incident;
    subject: string;
    body: string;
    markTeamNotified: boolean;
    statusToUpdate?: IncidentStatus;
    statusNoteText?: string;
    alsoSendSms?: boolean;
  } | null>(null);

  // AI Rescue Alert Generator state
  const [alertDraft, setAlertDraft] = useState('');
  const [alertMode, setAlertMode] = useState<'gemini_live' | 'template_fallback' | null>(null);
  const [generatingAlert, setGeneratingAlert] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [alertNotice, setAlertNotice] = useState<string | null>(null);
  const [loggingAlert, setLoggingAlert] = useState(false);

  // Voice Input state (Web Speech API) for AI Rescue Alert Generator
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const voiceBaseDraftRef = useRef('');
  const sessionSpokenRef = useRef('');
  const voiceNotesRef = useRef('');
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  const stopVoiceInput = useCallback((discard = false) => {
    if (recognitionRef.current) {
      if (discard) {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
      }
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if recognition already ended
      }
      if (discard) {
        recognitionRef.current = null;
      }
    }
    setVoiceListening(false);
  }, []);

  const toggleVoiceInput = () => {
    if (voiceListening) {
      stopVoiceInput();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceNotice(
        'Voice input is not supported in this browser. Please use Chrome, Edge, or Safari, or type your message manually.'
      );
      return;
    }

    setVoiceNotice(null);
    voiceBaseDraftRef.current = alertDraft;
    sessionSpokenRef.current = '';

    try {
      const recognition = new Ctor();
      recognition.lang = 'en-IN';
      recognition.interimResults = true;
      recognition.continuous = true;

      recognition.onresult = (event) => {
        let spoken = '';
        for (let i = 0; i < event.results.length; i += 1) {
          spoken += event.results[i][0].transcript;
        }
        const cleaned = spoken.trim();
        if (!cleaned) return;
        sessionSpokenRef.current = cleaned;
        const base = voiceBaseDraftRef.current.trim();
        setAlertDraft(base ? `${base}\n\n${cleaned}` : cleaned);
      };

      recognition.onerror = (event) => {
        const code = event?.error || '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setVoiceNotice(
            'Microphone permission denied. Allow microphone access in your browser bar and try again.'
          );
        } else if (code === 'audio-capture') {
          setVoiceNotice(
            'No microphone detected on this device. Connect a microphone or type your message manually.'
          );
        } else if (code === 'network') {
          setVoiceNotice(
            'Speech recognition network error. Check your connection or type your message manually.'
          );
        } else if (code === 'no-speech') {
          setVoiceNotice('No speech detected. Click Voice Input and speak clearly.');
        } else if (code !== 'aborted') {
          setVoiceNotice('Unable to capture voice input. Please try again or type manually.');
        }
        setVoiceListening(false);
      };

      recognition.onend = () => {
        const finalSpoken = sessionSpokenRef.current.trim();
        if (finalSpoken) {
          voiceNotesRef.current = voiceNotesRef.current
            ? `${voiceNotesRef.current} ${finalSpoken}`
            : finalSpoken;
          setPreviewOpen(true);
        }
        recognitionRef.current = null;
        setVoiceListening(false);
      };

      recognitionRef.current = recognition;
      setVoiceListening(true);
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setVoiceListening(false);
      setVoiceNotice('Could not start voice recognition. Check microphone permissions and try again.');
    }
  };

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const loadQueue = useCallback(async () => {
    setError(null);
    try {
      const [incRes, contactRes, alertRes] = await Promise.all([
        api.getIncidents({ scope: 'responder_queue' }),
        api.getRescueContact(),
        api.getAlertNotifications(),
      ]);
      const sorted = sortIncidentsByPriority(incRes.incidents);
      setIncidents(sorted);
      setContact(contactRes.contact);
      setAlertHistory(alertRes.notifications);
      setSelectedId((prev) => {
        if (prev && sorted.some((i) => i.id === prev)) return prev;
        if (initialIncidentId && sorted.some((i) => i.id === initialIncidentId)) {
          return initialIncidentId;
        }
        return sorted[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Active Incident Queue.');
    } finally {
      setLoading(false);
    }
  }, [initialIncidentId]);

  const loadIncidentDetail = useCallback(async (id: string) => {
    try {
      const res = await api.getIncidentDetail(id);
      setSelectedHistory(res.history);
      setSelectedAlerts(res.alertNotifications || []);
      setNextStatus(
        RESPONDER_WORKFLOW_STATUSES.includes(res.incident.status)
          ? res.incident.status
          : 'Verified'
      );
    } catch {
      // Non-fatal detail error
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    const unsubscribe = initGmailAuth(
      ({ user: gUser, accessToken }) => {
        setGmailEmail(gUser.email || 'Connected Gmail account');
        setGmailToken(accessToken);
      },
      () => {
        setGmailEmail(null);
        setGmailToken(null);
      }
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (selectedId) {
      stopVoiceInput(true);
      voiceBaseDraftRef.current = '';
      sessionSpokenRef.current = '';
      voiceNotesRef.current = '';
      setVoiceNotice(null);
      void loadIncidentDetail(selectedId);
      setAlertDraft('');
      setAlertMode(null);
      setAlertNotice(null);
      setPreviewOpen(false);
      setSendSmsAlert(false);
      setSendGmailAlert(false);
    }
  }, [selectedId, loadIncidentDetail, stopVoiceInput]);

  useEffect(() => {
    return subscribeWS((msg) => {
      if (
        msg.type === 'incident:created' ||
        msg.type === 'incident:updated' ||
        msg.type === 'rescue_contact:updated' ||
        msg.type === 'alert_notification:created'
      ) {
        void loadQueue();
        if (selectedId && (msg.type === 'incident:updated' || msg.type === 'alert_notification:created')) {
          void loadIncidentDetail(selectedId);
        }
      }
    });
  }, [subscribeWS, loadQueue, loadIncidentDetail, selectedId]);

  const filteredIncidents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortIncidentsByPriority(
      incidents.filter((inc) => {
        if (activeFilter === 'Critical' && inc.priorityRecommendation !== 'CRITICAL') return false;
        if (activeFilter === 'High' && inc.priorityRecommendation !== 'HIGH') return false;
        if (activeFilter === 'Medium' && inc.priorityRecommendation !== 'MEDIUM') return false;
        if (activeFilter === 'Low' && inc.priorityRecommendation !== 'LOW') return false;
        if (
          ['Medical Assistance', 'Rescue Assistance', 'Food and Water', 'Shelter'].includes(
            activeFilter
          ) &&
          inc.category !== activeFilter
        ) {
          return false;
        }
        if (activeFilter === 'Other Emergencies' && !OTHER_CATEGORIES.has(inc.category)) {
          return false;
        }
        if (q) {
          const hit =
            inc.id.toLowerCase().includes(q) ||
            inc.category.toLowerCase().includes(q) ||
            inc.title.toLowerCase().includes(q) ||
            (inc.locationText || '').toLowerCase().includes(q) ||
            inc.region.toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
    );
  }, [incidents, activeFilter, search]);

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.id === selectedId) ?? null,
    [incidents, selectedId]
  );

  const canAccess = user?.role === 'responder' || user?.role === 'admin';
  if (!canAccess) {
    return (
      <div className="bg-white border border-emerald-950/10 rounded-md p-8 text-center">
        <ShieldCheck className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-base font-semibold text-[#163B2B] mt-3">
          Responder or Administrator access required
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          The Active Incident Queue and Rescue Alert Generator are restricted to authorised responders and administrators.
        </p>
      </div>
    );
  }

  const buildShortSmsMessage = (inc: Incident, extraNote?: string) => {
    const loc = inc.locationText ? `${inc.locationText} (${inc.region})` : inc.region;
    const people = inc.peopleAffected ? ` | Affected: ${inc.peopleAffected}` : '';
    const noteLine = extraNote?.trim() ? `\nNote: ${extraNote.trim()}` : '';
    return [
      `ReliefNet Alert [${inc.priorityRecommendation}] - ${inc.id}`,
      `Category: ${inc.category} (${inc.disasterType})`,
      `Location: ${loc}${people}`,
      `Problem: ${inc.description.slice(0, 260)}`,
      `Status: ${getWorkflowStatusLabel(nextStatus)}`,
      `Reported by: ${user?.name || 'Responder'}${noteLine}`,
    ].join('\n');
  };

  const openSmsComposer = (phone: string, body: string) => {
    const cleanPhone = phone.replace(/[^\d+]/g, '');
    const encoded = encodeURIComponent(body);
    const anchor = document.createElement('a');
    anchor.href = `sms:${cleanPhone}?body=${encoded}`;
    anchor.click();
  };

  const dispatchSmsAlert = async (
    inc: Incident,
    messageText: string,
    markTeamNotified = false
  ) => {
    const targetNumber = contact?.contactNumber || '9014675584';
    const res = await api.logAlertNotification(inc.id, {
      channel: 'sms',
      message: messageText,
      markTeamNotified,
    });
    if (!res.smsSentLive) {
      openSmsComposer(targetNumber, messageText);
      setAlertNotice(
        res.notice ||
          `SMS app opened pre-filled to ${targetNumber} with the incident details. Tap Send in your SMS app to deliver.`
      );
      pushToast(`SMS composer opened for ${targetNumber}`, 'info');
    } else {
      setAlertNotice(res.notice || `SMS alert sent to ${targetNumber}.`);
      pushToast(`SMS alert sent to ${targetNumber}`, 'success');
    }
  };

  const handleSendSmsFromGenerator = async () => {
    if (!selectedIncident) return;
    const messageToSend =
      alertDraft.trim() || buildShortSmsMessage(selectedIncident, statusNote);
    if (!alertDraft.trim()) {
      setAlertDraft(messageToSend);
    }
    setLoggingAlert(true);
    try {
      await dispatchSmsAlert(selectedIncident, messageToSend, false);
      await loadQueue();
      await loadIncidentDetail(selectedIncident.id);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to prepare SMS alert.', 'error');
    } finally {
      setLoggingAlert(false);
    }
  };

  const buildGmailSubject = (inc: Incident) =>
    `[ReliefNet ${inc.priorityRecommendation}] Rescue Alert: ${inc.id} — ${inc.category}`;

  const buildGmailBody = (inc: Incident, extraNote?: string) => {
    const loc = inc.locationText ? `${inc.locationText} (${inc.region})` : inc.region;
    const people = inc.peopleAffected ? `${inc.peopleAffected}` : 'Not specified';
    const noteLine = extraNote?.trim() ? `\nResponder Remark: ${extraNote.trim()}` : '';
    return [
      `RELIEFNET AI — EMERGENCY RESCUE TEAM ALERT`,
      `==========================================`,
      `Incident ID: ${inc.id}`,
      `Priority: ${inc.priorityRecommendation}`,
      `Category: ${inc.category} (${inc.disasterType})`,
      `Current Status: ${getWorkflowStatusLabel(nextStatus)}`,
      `Location: ${loc}${inc.state ? `, ${inc.state}` : ''}`,
      `People Affected: ${people}`,
      `Reported At: ${formatDateTime(inc.createdAt)}`,
      `Citizen Reporter: ${inc.reporterName}${inc.reporterPhone ? ` (${inc.reporterPhone})` : ''}`,
      ``,
      `Problem Description:`,
      `${inc.description}`,
      noteLine,
      ``,
      `Sent by: ${user?.name || 'Authorised Responder'} (${user?.organization || 'ReliefNet AI'})`,
      `Default Rescue Contact: ${contact?.contactNumber || '9014675584'} | ${contact?.email || '25eg105p17@anurag.edu.in'}`,
      ``,
      `Note: This alert was reviewed and sent by an authorised responder via ReliefNet AI.`,
    ]
      .filter((line) => line !== undefined)
      .join('\n');
  };

  const handleConnectGmail = async () => {
    setConnectingGmail(true);
    try {
      const session = await connectGmail();
      setGmailEmail(session.user.email || 'Connected Gmail account');
      setGmailToken(session.accessToken);
      pushToast(`Gmail connected (${session.user.email || 'account ready'}).`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked. Please allow pop-ups and try again.',
        'warning'
      );
    } finally {
      setConnectingGmail(false);
    }
  };

  const handleDisconnectGmail = async () => {
    await disconnectGmail();
    setGmailEmail(null);
    setGmailToken(null);
    pushToast('Gmail account disconnected.', 'info');
  };

  const handleConfirmSendGmail = async () => {
    if (!pendingGmailConfirm) return;
    const token = getGmailAccessToken() || gmailToken;
    if (!token) {
      pushToast('Please connect your Gmail account first using Sign in with Google.', 'warning');
      return;
    }

    const {
      incident: inc,
      subject,
      body,
      markTeamNotified,
      statusToUpdate,
      statusNoteText,
      alsoSendSms,
    } = pendingGmailConfirm;

    setSendingGmail(true);
    setUpdatingStatus(true);
    try {
      if (statusToUpdate) {
        await api.updateIncidentStatus(
          inc.id,
          statusToUpdate,
          statusNoteText ||
            `Status updated to ${getWorkflowStatusLabel(statusToUpdate)} with Gmail alert sent to ${contact?.email || '25eg105p17@anurag.edu.in'}.`
        );
      }

      const res = await api.logAlertNotification(
        inc.id,
        {
          channel: 'email',
          subject,
          message: body,
          markTeamNotified,
        },
        token
      );

      if (res.gmailAuthRequired) {
        clearCachedGmailToken();
        setGmailToken(null);
        setGmailEmail(null);
        setAlertNotice(
          res.notice || 'Gmail session expired. Please reconnect with Sign in with Google.'
        );
        pushToast('Gmail permission expired. Reconnect and retry.', 'warning');
        return;
      }

      if (res.emailSentLive) {
        setAlertNotice(
          res.notice ||
            `Alert email sent through Gmail to ${contact?.email || '25eg105p17@anurag.edu.in'}.`
        );
        pushToast(
          `Gmail alert sent to ${contact?.email || '25eg105p17@anurag.edu.in'}`,
          'success'
        );
        if (alsoSendSms) {
          const smsText = alertDraft.trim() || buildShortSmsMessage(inc, statusNote);
          await dispatchSmsAlert(inc, smsText, true);
        }
        setPendingGmailConfirm(null);
        setStatusNote('');
        setSendSmsAlert(false);
        setSendGmailAlert(false);
      } else {
        setAlertNotice(res.notice || 'Gmail could not send the alert. Please try again.');
        pushToast('Gmail alert failed — see notice below.', 'error');
        setPendingGmailConfirm(null);
      }

      await loadQueue();
      await loadIncidentDetail(inc.id);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to send Gmail alert.', 'error');
    } finally {
      setSendingGmail(false);
      setUpdatingStatus(false);
    }
  };

  const handleStatusUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIncident) return;

    const targetStatus: IncidentStatus =
      (sendSmsAlert || sendGmailAlert) && (nextStatus === 'Verified' || nextStatus === 'Assigned')
        ? 'Rescue Team Notified'
        : nextStatus;

    // Require explicit user confirmation before sending an email through Gmail
    if (sendGmailAlert) {
      const body = alertDraft.trim() || buildGmailBody(selectedIncident, statusNote);
      if (!alertDraft.trim()) setAlertDraft(body);
      setPendingGmailConfirm({
        incident: selectedIncident,
        subject: buildGmailSubject(selectedIncident),
        body,
        markTeamNotified: true,
        statusToUpdate: targetStatus,
        statusNoteText:
          statusNote.trim() ||
          `Status updated to ${getWorkflowStatusLabel(targetStatus)} with Gmail alert sent to ${contact?.email || '25eg105p17@anurag.edu.in'}.`,
        alsoSendSms: sendSmsAlert,
      });
      return;
    }

    setUpdatingStatus(true);
    try {
      await api.updateIncidentStatus(
        selectedIncident.id,
        targetStatus,
        statusNote.trim() ||
          (sendSmsAlert
            ? `Status updated to ${getWorkflowStatusLabel(targetStatus)} with SMS alert triggered to ${contact?.contactNumber || '9014675584'}.`
            : `Responder updated status to ${getWorkflowStatusLabel(targetStatus)}.`)
      );

      if (sendSmsAlert) {
        const smsText = alertDraft.trim() || buildShortSmsMessage(selectedIncident, statusNote);
        if (!alertDraft.trim()) setAlertDraft(smsText);
        await dispatchSmsAlert(selectedIncident, smsText, true);
      } else {
        pushToast(`Status updated to ${getWorkflowStatusLabel(targetStatus)}`, 'success');
      }

      setStatusNote('');
      setSendSmsAlert(false);
      await loadQueue();
      await loadIncidentDetail(selectedIncident.id);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Status update failed.', 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleGenerateAlert = async () => {
    if (!selectedIncident) return;
    setGeneratingAlert(true);
    setAlertNotice(null);
    try {
      const res = await api.generateRescueAlert(selectedIncident.id, demoMode);
      const voiceNote = voiceNotesRef.current.trim();
      const combinedMessage = voiceNote
        ? `${res.alert.message}\n\nField Voice Update:\n${voiceNote}`
        : res.alert.message;
      setAlertDraft(combinedMessage);
      setAlertMode(res.alert.mode);
      setContact(res.contact);
      setPreviewOpen(true);
      pushToast(
        `AI Rescue Alert prepared (${res.alert.priority} template). Review before sending.`,
        'info'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to generate alert message.', 'error');
    } finally {
      setGeneratingAlert(false);
    }
  };

  const handleCopyAlert = async () => {
    if (!selectedIncident || !alertDraft.trim()) return;
    try {
      await navigator.clipboard.writeText(alertDraft);
      await api.logAlertNotification(selectedIncident.id, {
        channel: 'copy_fallback',
        message: alertDraft,
      });
      pushToast('Rescue alert copied to clipboard and logged.', 'success');
      await loadQueue();
      await loadIncidentDetail(selectedIncident.id);
    } catch {
      pushToast('Could not access clipboard. Select and copy the text manually.', 'warning');
    }
  };

  const handleWhatsAppShare = async () => {
    if (!selectedIncident || !alertDraft.trim() || !contact) return;
    setLoggingAlert(true);
    try {
      const phoneDigits = contact.contactNumber.replace(/\D/g, '');
      const encoded = encodeURIComponent(alertDraft);
      const url = `https://wa.me/${phoneDigits}?text=${encoded}`;
      await api.logAlertNotification(selectedIncident.id, {
        channel: 'whatsapp',
        message: alertDraft,
      });
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.click();
      setAlertNotice(
        'WhatsApp share link opened with the pre-filled rescue alert message. Click "Mark as Notified" after confirming delivery with the rescue head.'
      );
      pushToast('WhatsApp share prepared and logged in notification history.', 'info');
      await loadQueue();
      await loadIncidentDetail(selectedIncident.id);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to log WhatsApp alert.', 'error');
    } finally {
      setLoggingAlert(false);
    }
  };

  const handleSendEmail = () => {
    if (!selectedIncident) return;
    const messageToSend = alertDraft.trim() || buildGmailBody(selectedIncident, statusNote);
    if (!alertDraft.trim()) {
      setAlertDraft(messageToSend);
    }
    setPendingGmailConfirm({
      incident: selectedIncident,
      subject: buildGmailSubject(selectedIncident),
      body: messageToSend,
      markTeamNotified: true,
    });
  };

  const handleMarkNotified = async () => {
    if (!selectedIncident) return;
    const messageToLog =
      alertDraft.trim() ||
      `[${selectedIncident.priorityRecommendation}] Rescue team manually notified for ${selectedIncident.id} (${selectedIncident.category}) in ${selectedIncident.locationText || selectedIncident.region}.`;
    setLoggingAlert(true);
    try {
      await api.logAlertNotification(selectedIncident.id, {
        channel: 'manual_mark',
        message: messageToLog,
        markTeamNotified: true,
      });
      pushToast(`${selectedIncident.id} marked as Rescue Team Notified`, 'success');
      setAlertNotice('Rescue Team notification recorded and incident status updated.');
      await loadQueue();
      await loadIncidentDetail(selectedIncident.id);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not mark notified.', 'error');
    } finally {
      setLoggingAlert(false);
    }
  };

  const counts = {
    total: incidents.length,
    critical: incidents.filter((i) => i.priorityRecommendation === 'CRITICAL').length,
    high: incidents.filter((i) => i.priorityRecommendation === 'HIGH').length,
    medium: incidents.filter((i) => i.priorityRecommendation === 'MEDIUM').length,
    low: incidents.filter((i) => i.priorityRecommendation === 'LOW').length,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Active Incident Queue"
        subtitle="Approved incidents ordered by priority, oldest first."
      />

      <DecisionSupportNote text="Review AI-generated alerts and confirm with the coordinator before notifying." />

      {/* Prominent Rescue Team Command Contact Card */}
      {contact && (
        <div className="bg-[#163B2B] text-white rounded-md p-5 border border-emerald-950/20">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#86EFAC]">
                <Users className="w-4 h-4" />
                Rescue Team Command Contact
              </div>
              <h2 className="text-lg font-bold tracking-tight">{contact.name}</h2>
              <p className="text-xs text-emerald-100/85">
                {contact.designation} · {contact.team}
              </p>
              <p className="text-[11px] text-emerald-200/70">Zone: {contact.region}</p>
            </div>
            <div className="flex flex-col sm:items-end gap-1.5 text-xs">
              <span className="inline-flex items-center gap-2 font-mono text-sm font-semibold text-[#86EFAC]">
                <Phone className="w-4 h-4" />
                {contact.contactNumber}
              </span>
              <span className="inline-flex items-center gap-2 text-emerald-100/90">
                <Mail className="w-3.5 h-3.5" />
                {contact.email}
              </span>
              <span className="mt-1 inline-block text-[10px] px-2 py-0.5 rounded bg-white/10 text-emerald-100 border border-white/15">
                Default SMS &amp; Gmail rescue alert contact (configurable in Admin)
              </span>
            </div>
          </div>
          <div className="mt-4 pt-3.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              {gmailEmail && gmailToken ? (
                <p className="text-[#86EFAC] flex items-center gap-2 font-medium">
                  <Mail className="w-3.5 h-3.5" />
                  Gmail connected: <span className="font-mono">{gmailEmail}</span>
                </p>
              ) : (
                <p className="text-emerald-100/80">
                  Connect your Gmail account to send rescue alert emails directly to{' '}
                  <span className="font-mono font-semibold text-white">
                    {contact.email || '25eg105p17@anurag.edu.in'}
                  </span>
                  .
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {gmailEmail && gmailToken ? (
                <button
                  type="button"
                  onClick={handleDisconnectGmail}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Disconnect Gmail
                </button>
              ) : (
                <GoogleSignInButton
                  onClick={handleConnectGmail}
                  disabled={connectingGmail}
                  label={connectingGmail ? 'Connecting…' : 'Sign in with Google'}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Priority Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'All Approved', val: counts.total, color: 'text-[#163B2B]' },
          { label: 'Critical', val: counts.critical, color: 'text-[#B91C1C]' },
          { label: 'High', val: counts.high, color: 'text-[#C2410C]' },
          { label: 'Medium', val: counts.medium, color: 'text-[#A16207]' },
          { label: 'Low', val: counts.low, color: 'text-[#15803D]' },
        ].map((item) => (
          <div
            key={item.label}
            className="bg-white border border-emerald-950/10 rounded-md px-4 py-3"
          >
            <p className="text-[11px] text-slate-500 font-medium">{item.label}</p>
            <p className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${item.color}`}>
              {item.val}
            </p>
          </div>
        ))}
      </div>

      {/* Filters & Search */}
      <div className="bg-white border border-emerald-950/10 rounded-md p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Incident ID, category, or location..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md focus:outline-none focus:border-[#15803D]"
            />
          </div>
          <span className="text-xs font-mono text-slate-500 shrink-0">
            Showing {filteredIncidents.length} of {incidents.length} approved
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setActiveFilter(opt)}
              className={`px-3 py-1.5 text-[11px] font-semibold rounded border transition-colors ${
                activeFilter === opt
                  ? 'bg-[#15803D] text-white border-[#15803D]'
                  : 'bg-white text-slate-600 border-emerald-950/15 hover:bg-[#F1F8F2]'
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Queue + Detail/Alert Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Sorted Incident List */}
        <div className="xl:col-span-6 bg-white border border-emerald-950/10 rounded-md overflow-hidden">
          <div className="px-4 py-3 bg-[#F1F8F2] border-b border-emerald-950/10 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[#163B2B]">
              Approved Incident Queue (Sorted by Priority)
            </h3>
            <span className="text-[11px] text-slate-500">Oldest first within priority</span>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-16 bg-emerald-50 rounded animate-pulse" />
              ))}
            </div>
          ) : filteredIncidents.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No approved incidents match this filter"
                description="Clear search or select All Incidents."
              />
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[820px] overflow-y-auto">
              {filteredIncidents.map((inc) => {
                const isSelected = inc.id === selectedId;
                return (
                  <button
                    key={inc.id}
                    type="button"
                    onClick={() => setSelectedId(inc.id)}
                    className={`w-full text-left p-4 transition-colors ${
                      isSelected ? 'bg-[#F1F8F2] border-l-4 border-[#15803D]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#163B2B]">{inc.id}</span>
                        <PriorityLabel priority={inc.priorityRecommendation} />
                      </div>
                      <StatusLabel status={inc.status} />
                    </div>
                    <p className="text-sm font-semibold text-[#1F2937] mt-1.5 line-clamp-1">
                      {inc.title}
                    </p>
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2">{inc.description}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      <span className="font-medium text-[#166534]">{inc.category}</span>
                      <span>·</span>
                      <span>{inc.locationText || inc.region}</span>
                      <span>·</span>
                      <span>{formatDateTime(inc.createdAt)}</span>
                      <span>·</span>
                      <VerificationLabel status={inc.verificationStatus} />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Selected Incident Details, AI Rescue Alert Generator & Status Updater */}
        <div className="xl:col-span-6 space-y-5">
          {!selectedIncident ? (
            <div className="bg-white border border-emerald-950/10 rounded-md p-8 text-center text-sm text-slate-500">
              Select an incident from the Active Incident Queue to inspect full details, generate a rescue alert, and update response progress.
            </div>
          ) : (
            <>
              {/* Incident Full Details */}
              <div className="bg-white border border-emerald-950/10 rounded-md p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#163B2B]">
                        {selectedIncident.id}
                      </span>
                      <PriorityLabel priority={selectedIncident.priorityRecommendation} />
                      <VerificationLabel status={selectedIncident.verificationStatus} />
                    </div>
                    <h3 className="text-base font-bold text-[#163B2B] mt-1">
                      {selectedIncident.title}
                    </h3>
                  </div>
                  <StatusLabel status={selectedIncident.status} />
                </div>

                <p className="text-xs text-slate-700 leading-relaxed">
                  {selectedIncident.description}
                </p>

                {selectedIncident.photoDataUrl && (
                  <img
                    src={selectedIncident.photoDataUrl}
                    alt={`Emergency evidence for ${selectedIncident.id}`}
                    className="w-full max-h-52 object-cover rounded border border-emerald-950/10"
                  />
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#F1F8F2] p-3.5 rounded-md border border-emerald-950/10">
                  <div>
                    <p className="text-[11px] text-slate-500">Citizen Reporter</p>
                    <p className="font-semibold text-[#163B2B]">{selectedIncident.reporterName}</p>
                    <p className="font-mono text-[11px] text-slate-600">
                      {selectedIncident.reporterPhone || 'No phone provided'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Location &amp; Region</p>
                    <p className="font-semibold text-[#163B2B]">
                      {selectedIncident.locationText || 'Landmark pending'}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {selectedIncident.region}
                      {selectedIncident.state ? `, ${selectedIncident.state}` : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Category &amp; Reported Time</p>
                    <p className="font-semibold text-[#163B2B]">{selectedIncident.category}</p>
                    <p className="text-[11px] text-slate-600">
                      {formatDateTime(selectedIncident.createdAt)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">AI Priority Recommendation</p>
                    <p className="font-semibold text-[#163B2B]">
                      {selectedIncident.priorityRecommendation} (
                      {Math.round((selectedIncident.aiAnalysis?.confidence || 0.7) * 100)}% conf.)
                    </p>
                    <p className="text-[11px] text-slate-600 line-clamp-2">
                      {selectedIncident.priorityReasoning}
                    </p>
                  </div>
                </div>

                {/* Status Progression Form */}
                <form onSubmit={handleStatusUpdate} className="pt-2 border-t border-slate-100 space-y-3">
                  <p className="text-xs font-semibold text-[#163B2B]">
                    Update Rescue Response Status
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={nextStatus}
                      onChange={(e) => setNextStatus(e.target.value as IncidentStatus)}
                      className="text-xs border border-emerald-950/20 rounded-md px-3 py-2 bg-white"
                    >
                      {RESPONDER_WORKFLOW_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {getWorkflowStatusLabel(st)}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={statusNote}
                      onChange={(e) => setStatusNote(e.target.value)}
                      placeholder="Optional status remark / field update"
                      className="text-xs border border-emerald-950/20 rounded-md px-3 py-2"
                    />
                  </div>
                  <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#F1F8F2] border border-emerald-950/15 cursor-pointer hover:border-[#15803D] transition-colors">
                    <input
                      type="checkbox"
                      checked={sendSmsAlert}
                      onChange={(e) => setSendSmsAlert(e.target.checked)}
                      className="mt-0.5 rounded accent-[#15803D]"
                    />
                    <div className="text-xs leading-snug">
                      <span className="font-semibold text-[#163B2B] inline-flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5 text-[#15803D]" />
                        Send Alert to Rescue Team (SMS)
                      </span>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        Target:{' '}
                        <span className="font-mono font-semibold text-[#166534]">
                          {contact?.contactNumber || '9014675584'}
                        </span>
                      </p>
                    </div>
                  </label>
                  <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#F1F8F2] border border-emerald-950/15 cursor-pointer hover:border-[#15803D] transition-colors">
                    <input
                      type="checkbox"
                      checked={sendGmailAlert}
                      onChange={(e) => setSendGmailAlert(e.target.checked)}
                      className="mt-0.5 rounded accent-[#15803D]"
                    />
                    <div className="text-xs leading-snug">
                      <span className="font-semibold text-[#163B2B] inline-flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-[#15803D]" />
                        Send Alert to Rescue Team (Gmail)
                      </span>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        Target:{' '}
                        <span className="font-mono font-semibold text-[#166534]">
                          {contact?.email || '25eg105p17@anurag.edu.in'}
                        </span>{' '}
                        (confirmation required)
                      </p>
                    </div>
                  </label>
                  <button
                    type="submit"
                    disabled={updatingStatus}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {updatingStatus
                      ? 'Updating…'
                      : sendGmailAlert && sendSmsAlert
                        ? 'Update Status, Send Gmail & SMS'
                        : sendGmailAlert
                          ? `Update Status & Send Gmail Alert`
                          : sendSmsAlert
                            ? `Update Status & Send SMS to ${contact?.contactNumber || '9014675584'}`
                            : 'Update Status & Notify'}
                  </button>
                </form>
              </div>

              {/* AI RESCUE ALERT GENERATOR */}
              <div className="bg-white border border-emerald-950/15 rounded-md p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-emerald-950/10">
                  <div>
                    <h3 className="text-sm font-bold text-[#163B2B] flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#15803D]" />
                      AI Rescue Alert Generator
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Draft priority alert messages for review.
                    </p>
                  </div>
                  {alertMode && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#F1F8F2] border border-emerald-950/15 text-[#166534]">
                      {alertMode === 'gemini_live' ? 'GEMINI LIVE' : 'TEMPLATE FALLBACK'}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleGenerateAlert}
                    disabled={generatingAlert}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#163B2B] hover:bg-[#15803D] rounded-md disabled:opacity-60"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#86EFAC]" />
                    {generatingAlert ? 'Generating…' : 'Generate AI Alert'}
                  </button>
                  <button
                    type="button"
                    disabled={!alertDraft.trim()}
                    onClick={() => setPreviewOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#163B2B] bg-white border border-emerald-950/20 rounded-md hover:bg-[#F1F8F2] disabled:opacity-40"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Preview Message
                  </button>
                  <button
                    type="button"
                    disabled={!alertDraft.trim()}
                    onClick={handleCopyAlert}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#163B2B] bg-white border border-emerald-950/20 rounded-md hover:bg-[#F1F8F2] disabled:opacity-40"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy Message
                  </button>
                  <button
                    type="button"
                    disabled={loggingAlert}
                    onClick={handleSendSmsFromGenerator}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-40"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Send SMS
                  </button>
                  <button
                    type="button"
                    disabled={!alertDraft.trim() || loggingAlert}
                    onClick={handleWhatsAppShare}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-40"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Share via WhatsApp
                  </button>
                  <button
                    type="button"
                    disabled={loggingAlert || sendingGmail}
                    onClick={handleSendEmail}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#166534] hover:bg-[#163B2B] rounded-md disabled:opacity-40"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Send via Gmail
                  </button>
                  <button
                    type="button"
                    disabled={loggingAlert}
                    onClick={handleMarkNotified}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#C2410C] hover:bg-[#9A3412] rounded-md disabled:opacity-40"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Mark as Notified
                  </button>
                </div>

                {alertNotice && (
                  <div className="p-3 rounded-md bg-orange-50 border border-orange-200 text-xs text-[#C2410C]">
                    {alertNotice}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="block text-[11px] font-semibold text-slate-600">
                      Editable Rescue Alert Message (review carefully before sharing)
                    </label>
                    <button
                      type="button"
                      onClick={toggleVoiceInput}
                      title={
                        voiceListening
                          ? 'Stop voice recording'
                          : 'Speak the current emergency situation'
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                        voiceListening
                          ? 'bg-[#EF4444] text-white border-[#EF4444] hover:bg-[#DC2626]'
                          : 'bg-white text-[#163B2B] border-emerald-950/20 hover:bg-[#F1F8F2]'
                      }`}
                    >
                      {voiceListening ? (
                        <>
                          <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                          <MicOff className="w-3.5 h-3.5" />
                          Stop Recording
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5 text-[#15803D]" />
                          Voice Input
                        </>
                      )}
                    </button>
                  </div>

                  {voiceListening && (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-red-50 border border-red-200 text-[11px] text-[#B91C1C]">
                      <span className="w-2 h-2 rounded-full bg-[#EF4444] animate-pulse shrink-0" />
                      <span>
                        Listening… speak the current emergency situation clearly. Click{' '}
                        <strong>Stop Recording</strong> when finished.
                      </span>
                    </div>
                  )}

                  {(voiceNotice || !speechSupported) && !voiceListening && (
                    <div className="px-3 py-2 rounded-md bg-orange-50 border border-orange-200 text-[11px] text-[#C2410C]">
                      {voiceNotice ||
                        'Voice input is not supported in this browser. Please use Chrome, Edge, or Safari, or type your message manually.'}
                    </div>
                  )}

                  <textarea
                    rows={previewOpen ? 12 : 6}
                    value={alertDraft}
                    onChange={(e) => {
                      const next = e.target.value;
                      setAlertDraft(next);
                      if (!next.trim()) {
                        voiceNotesRef.current = '';
                      }
                    }}
                    placeholder="Click Voice Input to describe the emergency situation, type manually, or click Generate AI Alert…"
                    className="w-full p-3 text-xs font-mono bg-[#F1F8F2] border border-emerald-950/20 rounded-md leading-relaxed focus:outline-none focus:border-[#15803D]"
                  />
                </div>

                {/* Alert Notification History for Selected Incident */}
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs font-semibold text-[#163B2B] mb-2">
                    Notification History ({selectedAlerts.length} for {selectedIncident.id})
                  </p>
                  {selectedAlerts.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No rescue alerts logged yet for this incident.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-44 overflow-y-auto">
                      {selectedAlerts.map((n) => (
                        <div
                          key={n.id}
                          className="p-2.5 bg-[#F1F8F2] border border-emerald-950/10 rounded text-[11px]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#163B2B]">
                              {n.recipientName} · {n.channel.replace('_', ' ')}
                            </span>
                            <span
                              className={`font-mono font-semibold ${
                                n.deliveryStatus === 'Email Service Not Configured' ||
                                n.deliveryStatus === 'Gmail Send Failed'
                                  ? 'text-[#C2410C]'
                                  : 'text-[#15803D]'
                              }`}
                            >
                              {n.deliveryStatus}
                            </span>
                          </div>
                          <p className="text-slate-500 mt-0.5">
                            Sent by {n.sentByName} · {formatDateTime(n.createdAt)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Incident Timeline History */}
              <div className="bg-white border border-emerald-950/10 rounded-md p-5">
                <h3 className="text-xs font-semibold text-[#163B2B] flex items-center gap-1.5 pb-2 border-b border-slate-100">
                  <Clock className="w-3.5 h-3.5 text-[#15803D]" />
                  Status &amp; Verification History
                </h3>
                {selectedHistory.length === 0 ? (
                  <p className="text-xs text-slate-500 mt-3">No history entries recorded yet.</p>
                ) : (
                  <div className="mt-3 space-y-2.5 max-h-56 overflow-y-auto">
                    {selectedHistory.map((h) => (
                      <div key={h.id} className="text-xs border-l-2 border-[#86EFAC] pl-3 py-0.5">
                        <p className="font-semibold text-[#163B2B]">
                          {h.previousStatus} → {h.newStatus}
                        </p>
                        <p className="text-slate-600 mt-0.5">{h.note}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {h.updatedByName} · {formatDateTime(h.timestamp)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Global Notification Log Table */}
      <div className="bg-white border border-emerald-950/10 rounded-md overflow-hidden">
        <div className="px-4 py-3 bg-[#F1F8F2] border-b border-emerald-950/10">
          <h3 className="text-xs font-semibold text-[#163B2B]">
            Recent Rescue Alert Notification Log ({alertHistory.length})
          </h3>
        </div>
        {alertHistory.length === 0 ? (
          <p className="p-5 text-xs text-slate-500">
            No rescue alert notifications have been sent or copied yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                  <th className="py-2 px-4">Incident ID</th>
                  <th className="py-2 px-4">Recipient</th>
                  <th className="py-2 px-4">Channel</th>
                  <th className="py-2 px-4">Status</th>
                  <th className="py-2 px-4">Sent By</th>
                  <th className="py-2 px-4">Date &amp; Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {alertHistory.slice(0, 12).map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#163B2B]">
                      {row.incidentId}
                    </td>
                    <td className="py-2.5 px-4">{row.recipientName}</td>
                    <td className="py-2.5 px-4 capitalize">{row.channel.replace('_', ' ')}</td>
                    <td
                      className={`py-2.5 px-4 font-medium ${
                        row.deliveryStatus === 'Email Service Not Configured' ||
                        row.deliveryStatus === 'Gmail Send Failed'
                          ? 'text-[#C2410C]'
                          : 'text-[#15803D]'
                      }`}
                    >
                      {row.deliveryStatus}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{row.sentByName}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-500">
                      {formatDateTime(row.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Explicit Confirmation Modal before sending Gmail Alert */}
      {pendingGmailConfirm && (
        <div
          className="fixed inset-0 z-[1100] bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gmail-confirm-title"
        >
          <div className="bg-white rounded-md border border-emerald-950/15 shadow-xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-3.5 bg-[#163B2B] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#86EFAC]" />
                <h3 id="gmail-confirm-title" className="text-sm font-bold">
                  Confirm Gmail Rescue Alert
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingGmailConfirm(null)}
                disabled={sendingGmail}
                className="text-emerald-100/80 hover:text-white disabled:opacity-50"
                aria-label="Close confirmation dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-600 leading-relaxed">
                {pendingGmailConfirm.statusToUpdate
                  ? `This will update ${pendingGmailConfirm.incident.id} to "${getWorkflowStatusLabel(pendingGmailConfirm.statusToUpdate)}" and send an email through your Gmail account to the rescue team.`
                  : `This will send an emergency alert email for ${pendingGmailConfirm.incident.id} through your Gmail account.`}
              </p>

              <div className="bg-[#F1F8F2] border border-emerald-950/10 rounded-md p-3 space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-slate-500 w-16 shrink-0">To:</span>
                  <span className="font-mono font-semibold text-[#163B2B]">
                    {contact?.email || '25eg105p17@anurag.edu.in'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-slate-500 w-16 shrink-0">From:</span>
                  <span className="font-mono text-[#166534]">
                    {gmailEmail && gmailToken ? gmailEmail : 'Not connected yet'}
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="text-slate-500 w-16 shrink-0">Subject:</span>
                  <span className="font-semibold text-[#1F2937]">
                    {pendingGmailConfirm.subject}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Email Body (editable before sending)
                </label>
                <textarea
                  rows={8}
                  value={pendingGmailConfirm.body}
                  onChange={(e) =>
                    setPendingGmailConfirm((prev) =>
                      prev ? { ...prev, body: e.target.value } : null
                    )
                  }
                  className="w-full p-2.5 text-[11px] font-mono bg-white border border-emerald-950/20 rounded-md leading-relaxed focus:outline-none focus:border-[#15803D]"
                />
              </div>

              {!gmailToken && (
                <div className="p-3 rounded-md bg-orange-50 border border-orange-200 space-y-2.5">
                  <p className="text-[#C2410C] font-medium">
                    Connect your Gmail account first to send this alert email directly.
                  </p>
                  <GoogleSignInButton
                    onClick={handleConnectGmail}
                    disabled={connectingGmail}
                    label={connectingGmail ? 'Connecting…' : 'Sign in with Google'}
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPendingGmailConfirm(null)}
                  disabled={sendingGmail}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSendGmail}
                  disabled={sendingGmail || !gmailToken || pendingGmailConfirm.body.trim().length < 10}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-50"
                >
                  <Mail className="w-3.5 h-3.5" />
                  {sendingGmail ? 'Sending via Gmail…' : 'Confirm & Send via Gmail'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
