import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  GitMerge,
  ImagePlus,
  MapPin,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  enqueueOfflineReport,
  listOfflineReports,
  removeOfflineReport,
  type OfflineQueuedReport,
} from '../utils/offlineDb';
import type {
  AIAnalysisResult,
  DisasterType,
  DuplicateReport,
  EmergencyCategory,
  Incident,
  SupportedLanguage,
} from '../types/domain';
import type { AppRoute } from '../layouts/DashboardLayout';
import { DecisionSupportNote, PageHeader, PriorityLabel } from '../components/ui/Primitives';
import { IncidentMapView } from '../components/maps/IncidentMapView';
import {
  ALL_EMERGENCY_CATEGORIES,
  ALL_STATES,
  REGION_OPTIONS,
  STATE_DISTRICTS,
  formatDateTime,
} from '../utils/format';

interface EmergencyReportPageProps {
  onNavigate: (route: AppRoute, context?: { incidentId?: string }) => void;
}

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

const SAMPLE_PROMPTS: Record<SupportedLanguage, { title: string; text: string; disaster: DisasterType }> = {
  en: {
    title: 'Flooded home needing drinking water and medical assistance',
    text: 'I am stranded in a flooded area with my family. We need drinking water and medical assistance.',
    disaster: 'Flood',
  },
  hi: {
    title: 'बाढ़ में फंसा परिवार — दवा और पीने के पानी की जरूरत',
    text: 'हम बाढ़ के पानी में अपने परिवार के साथ फंसे हुए हैं। हमें पीने का पानी और तत्काल चिकित्सा सहायता चाहिए।',
    disaster: 'Flood',
  },
  te: {
    title: 'వరద నీటిలో చిక్కుకున్న కుటుంబం — మంచినీరు మరియు వైద్య సహాయం కావాలి',
    text: 'మేము వరద ప్రభావిత ప్రాంతంలో కుటుంబంతో చిక్కుకున్నాము. మాకు మంచినీరు మరియు వైద్య సహాయం అత్యవసరంగా కావాలి.',
    disaster: 'Flood',
  },
};

const SPEECH_LANG_MAP: Record<SupportedLanguage, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  te: 'te-IN',
};

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function EmergencyReportPage({ onNavigate }: EmergencyReportPageProps) {
  const { user, demoMode, isOnline, pushToast, refreshOfflineCount, syncOfflineQueue } = useAuth();

  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [disasterType, setDisasterType] = useState<DisasterType>('Flood');
  const [requestedCategory, setRequestedCategory] = useState<EmergencyCategory | ''>('');
  const [stateName, setStateName] = useState<string>('Telangana');
  const [districtName, setDistrictName] = useState<string>('Hyderabad');
  const [locationText, setLocationText] = useState('');
  const [region, setRegion] = useState('Central Hyderabad');
  const [peopleAffected, setPeopleAffected] = useState('');
  const [reporterPhone, setReporterPhone] = useState(user?.phone || '');
  const [contactNote, setContactNote] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState<string>('');
  const [pickedCoords, setPickedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [showMapPicker, setShowMapPicker] = useState(false);

  // Voice assistant state (device microphone via getUserMedia + MediaRecorder + live SpeechRecognition)
  const speechSupported =
    Boolean(getSpeechRecognitionCtor()) ||
    (typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia));
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechTranscriptRef = useRef<string>('');
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [micLabel, setMicLabel] = useState<string>('');
  const [voiceDraft, setVoiceDraft] = useState<string>('');
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  // Offline queue state
  const [saveOfflineMode, setSaveOfflineMode] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedReport[]>([]);
  const [syncingQueue, setSyncingQueue] = useState(false);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewResult, setPreviewResult] = useState<AIAnalysisResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{
    incident: Incident;
    duplicates: DuplicateReport[];
    deduplicated?: boolean;
  } | null>(null);

  const loadQueue = useCallback(async () => {
    try {
      const items = await listOfflineReports();
      setOfflineQueue(items);
    } catch {
      // IndexedDB unavailable
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const releaseMicResources = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore already-stopped recognition
    }
    recognitionRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setMicLabel('');
  }, []);

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore teardown error
        }
      }
      releaseMicResources();
    };
  }, [releaseMicResources]);

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          const idx = reader.result.indexOf(',');
          resolve(idx >= 0 ? reader.result.slice(idx + 1) : reader.result);
        } else {
          reject(new Error('Could not read recorded audio.'));
        }
      };
      reader.onerror = () => reject(new Error('Failed to encode recorded audio.'));
      reader.readAsDataURL(blob);
    });

  const stopVoiceRecording = () => {
    setListening(false);
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      releaseMicResources();
    }
  };

  const toggleVoiceRecording = async () => {
    if (listening) {
      stopVoiceRecording();
      return;
    }

    setVoiceNotice(null);
    speechTranscriptRef.current = '';
    audioChunksRef.current = [];

    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceNotice(
        'Microphone API is unavailable in this browser context. Open over HTTPS or type your report manually.'
      );
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setVoiceNotice(
          'Microphone permission denied. Allow microphone access in your browser bar and try again.'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setVoiceNotice(
          'No microphone detected on this device. Connect a microphone or type your report below.'
        );
      } else if (errName === 'NotReadableError') {
        setVoiceNotice(
          'Microphone is busy in another app. Close other audio apps and try again.'
        );
      } else {
        setVoiceNotice('Could not connect to the device microphone. Please check browser permissions.');
      }
      return;
    }

    mediaStreamRef.current = stream;
    const activeTrack = stream.getAudioTracks()[0];
    setMicLabel(activeTrack?.label || 'Device Microphone');
    setListening(true);

    // 1. Start live SpeechRecognition if exposed by the browser for immediate interim text
    const Ctor = getSpeechRecognitionCtor();
    if (Ctor) {
      try {
        const recognition = new Ctor();
        recognition.lang = SPEECH_LANG_MAP[language];
        recognition.interimResults = true;
        recognition.continuous = true;
        recognition.onresult = (event) => {
          let transcript = '';
          for (let i = 0; i < event.results.length; i += 1) {
            transcript += event.results[i][0].transcript;
          }
          const cleaned = transcript.trim();
          if (cleaned) {
            speechTranscriptRef.current = cleaned;
            setVoiceDraft(cleaned);
          }
        };
        recognition.onerror = () => {
          // MediaRecorder + server transcription handles fallback smoothly on stop
        };
        recognitionRef.current = recognition;
        recognition.start();
      } catch {
        // Proceed with MediaRecorder alone
      }
    }

    // 2. Record raw microphone audio via MediaRecorder for reliable cross-browser transcription
    if (typeof MediaRecorder !== 'undefined') {
      try {
        const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : MediaRecorder.isTypeSupported('audio/mp4')
              ? 'audio/mp4'
              : MediaRecorder.isTypeSupported('audio/ogg')
                ? 'audio/ogg'
                : '';

        const recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            audioChunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = () => {
          const finalMime = (recorder.mimeType || preferredMime || 'audio/webm')
            .split(';')[0]
            .trim();
          const chunks = audioChunksRef.current;
          audioChunksRef.current = [];
          mediaRecorderRef.current = null;
          releaseMicResources();

          if (speechTranscriptRef.current.trim()) {
            return;
          }

          if (chunks.length === 0) {
            setVoiceNotice('No audio captured. Speak clearly and try again.');
            return;
          }

          const blob = new Blob(chunks, { type: finalMime });
          if (blob.size < 400) {
            setVoiceNotice('Recording was too short. Speak for at least a second and try again.');
            return;
          }

          const supportedMime = [
            'audio/webm',
            'audio/mp4',
            'audio/ogg',
            'audio/wav',
            'audio/mp3',
            'audio/mpeg',
            'audio/x-m4a',
          ].includes(finalMime)
            ? finalMime
            : 'audio/webm';

          setTranscribing(true);
          void (async () => {
            try {
              const audioBase64 = await blobToBase64(blob);
              const res = await api.transcribeAudio({
                audioBase64,
                mimeType: supportedMime,
                language,
              });
              if (res.transcript) {
                setVoiceDraft(res.transcript);
              } else {
                setVoiceNotice('Could not detect speech in the recording. Please try again.');
              }
            } catch (err) {
              setVoiceNotice(
                err instanceof Error
                  ? err.message
                  : 'Audio transcription unavailable. Please type your report below.'
              );
            } finally {
              setTranscribing(false);
            }
          })();
        };

        mediaRecorderRef.current = recorder;
        recorder.start(250);
      } catch {
        if (!Ctor) {
          releaseMicResources();
          setListening(false);
          setVoiceNotice('Audio recording is not supported in this browser.');
        }
      }
    }
  };

  const applyVoiceDraft = () => {
    if (!voiceDraft.trim()) return;
    setDescription((prev) => (prev ? `${prev} ${voiceDraft.trim()}` : voiceDraft.trim()));
    if (!title.trim()) {
      setTitle(voiceDraft.trim().slice(0, 72));
    }
    setVoiceDraft('');
    pushToast('Transcript inserted into draft. Confirm all details before submitting.', 'info');
  };

  const applySample = (lang: SupportedLanguage) => {
    setLanguage(lang);
    setTitle(SAMPLE_PROMPTS[lang].title);
    setDescription(SAMPLE_PROMPTS[lang].text);
    setDisasterType(SAMPLE_PROMPTS[lang].disaster);
    setPreviewResult(null);
  };

  const handlePreviewAI = async () => {
    if (description.trim().length < 5) {
      setError('Enter a brief emergency description before running AI pre-analysis.');
      return;
    }
    setError(null);
    setPreviewLoading(true);
    try {
      const res = await api.analyzeText({
        text: `${title ? `${title}. ` : ''}${description}`,
        locationText: locationText.trim() || null,
        disasterType,
        peopleAffected: peopleAffected ? Number(peopleAffected) : null,
        language,
        preferDemoMode: demoMode,
      });
      setPreviewResult(res.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run AI pre-analysis.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const queueLocally = async () => {
    const clientRequestId = `offline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await enqueueOfflineReport({
      clientRequestId,
      title: title.trim(),
      description: description.trim(),
      disasterType,
      locationText: locationText.trim() || null,
      state: stateName,
      district: districtName,
      region,
      latitude: pickedCoords?.lat ?? null,
      longitude: pickedCoords?.lng ?? null,
      peopleAffected: peopleAffected ? Number(peopleAffected) : null,
      language,
      contactNote: contactNote.trim(),
      originalTimestamp: new Date().toISOString(),
    });
    await refreshOfflineCount();
    await loadQueue();
    setTitle('');
    setDescription('');
    setLocationText('');
    setPeopleAffected('');
    setPickedCoords(null);
    setPreviewResult(null);
    pushToast('Saved locally to IndexedDB offline queue. Will sync when online.', 'warning');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (!isOnline || saveOfflineMode) {
        await queueLocally();
        return;
      }

      const res = await api.createIncident({
        title,
        description,
        disasterType,
        requestedCategory: requestedCategory || undefined,
        locationText: locationText.trim() || null,
        state: stateName,
        district: districtName,
        region,
        latitude: pickedCoords?.lat ?? null,
        longitude: pickedCoords?.lng ?? null,
        peopleAffected: peopleAffected ? Number(peopleAffected) : null,
        language,
        reporterPhone: reporterPhone.trim() || undefined,
        photoDataUrl: photoDataUrl || undefined,
        contactNote,
        preferDemoMode: demoMode,
      });
      setSubmitted({
        incident: res.incident,
        duplicates: res.potentialDuplicates,
        deduplicated: res.deduplicated,
      });
      pushToast(`Emergency report ${res.incident.id} submitted`, 'success');
    } catch {
      // Network failure fallback -> offer automatic offline queuing
      try {
        await queueLocally();
      } catch (qErr) {
        setError(qErr instanceof Error ? qErr.message : 'Failed to submit or queue report.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualSync = async () => {
    setSyncingQueue(true);
    await syncOfflineQueue();
    await loadQueue();
    setSyncingQueue(false);
  };

  const handleRemoveQueued = async (id: string) => {
    await removeOfflineReport(id);
    await refreshOfflineCount();
    await loadQueue();
  };

  if (submitted) {
    const inc = submitted.incident;
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="bg-white border border-emerald-950/10 rounded-md p-6">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-[#15803D] shrink-0 mt-0.5" />
            <div>
              <h1 className="text-xl font-semibold text-[#163B2B]">
                Emergency request submitted — Pending Admin Review
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Reference ID: <span className="font-mono font-semibold text-[#163B2B]">{inc.id}</span> · {inc.state || stateName} · Status: <strong>Pending Admin Review</strong> · Verification: {inc.verificationStatus}
              </p>
              <p className="text-xs text-slate-500 mt-1.5">
                An administrator will verify your request before forwarding it to the Active Incident Queue and coordinating responders.
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-emerald-950/10 pt-5 text-sm">
            <div>
              <p className="text-xs text-slate-500">Emergency Category</p>
              <p className="font-semibold text-[#163B2B] mt-0.5">{inc.category}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">AI Priority Recommendation</p>
              <div className="mt-1">
                <PriorityLabel priority={inc.priorityRecommendation} />
              </div>
            </div>
            <div>
              <p className="text-xs text-slate-500">Analysis Engine</p>
              <p className="font-mono text-xs text-slate-700 mt-1">
                {inc.aiAnalysis.analysis_mode === 'gemini_live' ? 'Gemini Live' : 'Demo NLP Fallback'}
              </p>
            </div>
          </div>

          <p className="text-xs text-slate-600 mt-4 leading-relaxed">{inc.priorityReasoning}</p>

          {submitted.duplicates.length > 0 && (
            <div className="mt-4 p-3.5 bg-orange-50 border border-orange-200 rounded-md flex items-start gap-2.5 text-xs text-[#C2410C]">
              <GitMerge className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {submitted.duplicates.length} potential duplicate report(s) flagged ({submitted.duplicates.map((d) => d.potentialDuplicateId).join(', ')}). Your report is preserved for administrator review.
              </span>
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onNavigate('my-requests')}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#15803D] rounded-md hover:bg-[#166534]"
            >
              Track in My Emergency Requests
            </button>
            <button
              type="button"
              onClick={() => onNavigate('ai-analysis', { incidentId: inc.id })}
              className="px-4 py-2 text-xs font-semibold text-[#163B2B] bg-white border border-emerald-950/20 rounded-md hover:bg-emerald-50"
            >
              View AI Analysis Details
            </button>
            <button
              type="button"
              onClick={() => {
                setSubmitted(null);
                setTitle('');
                setDescription('');
                setRequestedCategory('');
                setLocationText('');
                setPeopleAffected('');
                setPhotoDataUrl(null);
                setPhotoName('');
                setPickedCoords(null);
                setPreviewResult(null);
              }}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-[#163B2B]"
            >
              Submit Another Report
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Emergency Reporting & Voice Assistant"
        subtitle="Text or voice intake in English, Hindi, or Telugu with offline sync."
      />

      <DecisionSupportNote text="In a life-threatening emergency, call local services directly. Review AI fields before submitting." />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-emerald-950/10 rounded-md p-6 space-y-5"
        >
          {/* Language & Voice Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-1 p-1 bg-[#F1F8F2] rounded-md border border-emerald-950/10">
              {(
                [
                  { code: 'en', label: 'English' },
                  { code: 'hi', label: 'हिन्दी' },
                  { code: 'te', label: 'తెలుగు' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => setLanguage(opt.code)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                    language === opt.code
                      ? 'bg-[#15803D] text-white'
                      : 'text-slate-600 hover:text-[#163B2B]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={transcribing}
                onClick={() => void toggleVoiceRecording()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors disabled:opacity-60 ${
                  listening
                    ? 'bg-[#EF4444] text-white border-[#EF4444]'
                    : 'bg-white text-[#163B2B] border-emerald-950/20 hover:bg-emerald-50'
                }`}
              >
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-[#15803D]" />}
                {transcribing
                  ? 'Transcribing…'
                  : listening
                    ? 'Stop Listening'
                    : 'Voice Input'}
              </button>
              <button
                type="button"
                onClick={() => applySample(language)}
                className="text-xs font-semibold text-[#15803D] hover:underline"
              >
                Load sample
              </button>
            </div>
          </div>

          {/* Voice Transcript Review Bar */}
          {(listening || transcribing || voiceDraft || voiceNotice || !speechSupported) && (
            <div className="p-3.5 rounded-md bg-[#F1F8F2] border border-emerald-950/15 space-y-2 text-xs">
              {listening && !voiceDraft && (
                <p className="text-[#15803D] font-medium">
                  Microphone connected ({micLabel || 'Active'}). Speak now, then click Stop Listening.
                </p>
              )}
              {transcribing && (
                <p className="text-[#166534] font-medium">Transcribing recorded audio…</p>
              )}
              {voiceDraft ? (
                <>
                  <p className="font-semibold text-[#163B2B]">Voice Transcript Preview (confirm before using):</p>
                  <p className="text-slate-700 leading-relaxed">{voiceDraft}</p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={applyVoiceDraft}
                      className="px-3 py-1.5 bg-[#15803D] text-white font-semibold rounded"
                    >
                      Use Transcript in Report
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoiceDraft('')}
                      className="px-2 py-1.5 text-slate-600 hover:text-slate-900"
                    >
                      Discard
                    </button>
                  </div>
                </>
              ) : (
                !listening &&
                !transcribing && (
                  <p className="text-slate-600">
                    {voiceNotice || 'Click Voice Input to connect your device microphone.'}
                  </p>
                )
              )}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Request Title *</label>
              <input
                type="text"
                required
                minLength={5}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Short summary of the emergency need"
                className="w-full px-3 py-2 text-sm border border-emerald-950/15 rounded-md focus:outline-none focus:border-[#15803D]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
              <select
                value={stateName}
                onChange={(e) => {
                  const nextState = e.target.value;
                  setStateName(nextState);
                  setDistrictName(STATE_DISTRICTS[nextState]?.[0] || 'Hyderabad');
                }}
                className="w-full px-3 py-2 text-sm border border-emerald-950/15 rounded-md bg-white"
              >
                {ALL_STATES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">District</label>
              <select
                value={districtName}
                onChange={(e) => setDistrictName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-emerald-950/15 rounded-md bg-white"
              >
                {(STATE_DISTRICTS[stateName] || ['Hyderabad']).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Disaster Type *</label>
              <select
                value={disasterType}
                onChange={(e) => setDisasterType(e.target.value as DisasterType)}
                className="w-full px-3 py-2 text-sm border border-emerald-950/15 rounded-md bg-white"
              >
                <option value="Flood">Flood</option>
                <option value="Cyclone">Cyclone</option>
                <option value="Earthquake">Earthquake</option>
                <option value="Landslide">Landslide</option>
                <option value="Wildfire">Wildfire</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sector / Region</label>
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-emerald-950/15 rounded-md bg-white"
              >
                {REGION_OPTIONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Emergency Description *
            </label>
            <textarea
              required
              minLength={10}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the situation, required assistance, medical needs, and visible landmarks..."
              className="w-full px-3 py-2 text-sm border border-emerald-950/15 rounded-md focus:outline-none focus:border-[#15803D]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Location / Landmark (Optional — never invented)
              </label>
              <input
                type="text"
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder="e.g., Near Uppal Depot Main Road"
                className="w-full px-3 py-2 text-sm border border-emerald-950/15 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Number of People Affected (Optional)
              </label>
              <input
                type="number"
                min={1}
                max={5000}
                value={peopleAffected}
                onChange={(e) => setPeopleAffected(e.target.value)}
                placeholder="Leave blank if unknown"
                className="w-full px-3 py-2 text-sm border border-emerald-950/15 rounded-md"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-700">
                Pin Exact Coordinates on Map (Optional)
              </label>
              <button
                type="button"
                onClick={() => setShowMapPicker((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] hover:underline"
              >
                <MapPin className="w-3.5 h-3.5" />
                {showMapPicker ? 'Hide map picker' : 'Pick on OpenStreetMap'}
              </button>
            </div>
            {pickedCoords && (
              <div className="flex items-center justify-between px-3 py-1.5 bg-[#F1F8F2] border border-emerald-950/15 rounded text-xs font-mono text-slate-700 mb-2">
                <span>Lat: {pickedCoords.lat} · Lng: {pickedCoords.lng}</span>
                <button type="button" onClick={() => setPickedCoords(null)} className="text-slate-500 hover:text-red-600 font-sans">
                  Clear
                </button>
              </div>
            )}
            {showMapPicker && (
              <IncidentMapView
                pickMode
                pickedCoords={pickedCoords}
                onPickCoords={(lat, lng) => setPickedCoords({ lat, lng })}
                showIncidents={false}
                showCenters={false}
                showResources={false}
                showZones={false}
                heightClass="h-[250px]"
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Emergency Category (Optional — AI auto-classifies)
              </label>
              <select
                value={requestedCategory}
                onChange={(e) => setRequestedCategory(e.target.value as EmergencyCategory | '')}
                className="w-full px-3 py-2 text-sm border border-emerald-950/15 rounded-md bg-white"
              >
                <option value="">Auto-detect via AI</option>
                {ALL_EMERGENCY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Contact Phone Number (Restricted to Admin &amp; Responders)
              </label>
              <input
                type="tel"
                value={reporterPhone}
                onChange={(e) => setReporterPhone(e.target.value)}
                placeholder="e.g., +91 98480 00000"
                className="w-full px-3 py-2 text-sm border border-emerald-950/15 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Access / Contact Note (Optional)
            </label>
            <input
              type="text"
              value={contactNote}
              onChange={(e) => setContactNote(e.target.value)}
              placeholder="e.g., Floor level, boat access, alternate contact"
              className="w-full px-3 py-2 text-sm border border-emerald-950/15 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Attach Photograph (Optional · PNG, JPEG, or WebP up to 1.5 MB)
            </label>
            {photoDataUrl ? (
              <div className="flex items-start gap-3 p-3 bg-[#F1F8F2] border border-emerald-950/15 rounded-md">
                <img
                  src={photoDataUrl}
                  alt="Attached emergency preview"
                  className="w-24 h-20 object-cover rounded border border-emerald-950/10"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-[#163B2B] truncate">{photoName || 'Attached photo'}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Visible only to reviewing administrators and authorised responders.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoDataUrl(null);
                      setPhotoName('');
                    }}
                    className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#B91C1C] hover:underline"
                  >
                    <X className="w-3 h-3" />
                    Remove photo
                  </button>
                </div>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-2 px-4 py-3 border border-dashed border-emerald-950/25 rounded-md bg-[#F1F8F2]/60 hover:bg-[#F1F8F2] cursor-pointer text-xs font-medium text-[#163B2B]">
                <ImagePlus className="w-4 h-4 text-[#15803D]" />
                <span>Upload photo from device</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
                      setError('Please select a PNG, JPEG, or WebP image file.');
                      return;
                    }
                    if (file.size > 1_500_000) {
                      setError('Photograph must be smaller than 1.5 MB.');
                      return;
                    }
                    setError(null);
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result === 'string') {
                        setPhotoDataUrl(reader.result);
                        setPhotoName(file.name);
                      }
                    };
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
            )}
          </div>

          {/* Offline Queue Toggle */}
          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={saveOfflineMode || !isOnline}
              disabled={!isOnline}
              onChange={(e) => setSaveOfflineMode(e.target.checked)}
              className="rounded accent-[#15803D]"
            />
            <WifiOff className="w-3.5 h-3.5 text-[#C2410C]" />
            <span>
              {!isOnline
                ? 'Browser offline — report will be stored locally in IndexedDB and synced later.'
                : 'Queue offline for testing (stores in IndexedDB with deduplication ID until synced).'}
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={previewLoading || !isOnline}
              onClick={handlePreviewAI}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#163B2B] bg-white border border-emerald-950/20 rounded-md hover:bg-emerald-50 disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4 text-[#15803D]" />
              {previewLoading ? 'Analysing…' : 'Preview AI Analysis'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#15803D] rounded-md hover:bg-[#166534] disabled:opacity-60"
            >
              <Send className="w-4 h-4" />
              {submitting
                ? 'Saving…'
                : !isOnline || saveOfflineMode
                  ? 'Queue Report Offline'
                  : 'Submit Emergency Report'}
            </button>
          </div>
        </form>

        {/* Right Column: AI Pre-Analysis + Offline Queue */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-emerald-950/10 rounded-md p-6">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-emerald-950/10">
              <h2 className="text-sm font-semibold text-[#163B2B]">AI Triage Preview</h2>
              <span className="text-[11px] font-mono text-slate-500">
                {previewResult
                  ? previewResult.analysis_mode === 'gemini_live'
                    ? 'GEMINI LIVE'
                    : 'DEMO FALLBACK'
                  : 'READY'}
              </span>
            </div>

            {!previewResult ? (
              <p className="text-sm text-slate-500 mt-4 leading-relaxed">
                Click <strong>Preview AI Analysis</strong> to inspect recommended category, priority, extracted location, and missing details before submitting.
              </p>
            ) : (
              <div className="mt-4 space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <p className="text-xs text-slate-500">Category Rec.</p>
                    <p className="font-semibold text-[#163B2B] mt-0.5">{previewResult.category}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Priority Rec.</p>
                    <div className="mt-1">
                      <PriorityLabel priority={previewResult.priority_recommendation} />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Extracted Location</p>
                    <p className="font-mono text-xs text-slate-800 mt-0.5">
                      {previewResult.location ?? 'null (not provided)'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Confidence</p>
                    <p className="font-mono text-xs text-[#15803D] mt-0.5 tabular-nums">
                      {Math.round(previewResult.confidence * 100)}%
                    </p>
                  </div>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">{previewResult.priority_reasoning}</p>
                {previewResult.missing_information.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-[#C2410C]">Missing Information to Clarify</p>
                    <ul className="mt-1 space-y-1 text-xs text-slate-600 list-disc pl-4">
                      {previewResult.missing_information.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Offline Emergency Queue Panel */}
          <div className="bg-white border border-emerald-950/10 rounded-md p-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-[#163B2B] flex items-center gap-2">
                <WifiOff className="w-4 h-4 text-[#C2410C]" />
                Offline Sync Queue ({offlineQueue.length})
              </h2>
              {offlineQueue.length > 0 && (
                <button
                  type="button"
                  onClick={handleManualSync}
                  disabled={!isOnline || syncingQueue}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] hover:underline disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingQueue ? 'animate-spin' : ''}`} />
                  Sync Now
                </button>
              )}
            </div>

            {offlineQueue.length === 0 ? (
              <p className="text-xs text-slate-500 mt-3 leading-relaxed">
                No queued reports waiting. When offline, submitted emergency requests are stored securely in IndexedDB with their original timestamp and deduplication ID.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100 text-xs">
                {offlineQueue.map((item) => (
                  <div key={item.clientRequestId} className="py-2.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#1F2937] truncate">{item.title}</p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {item.syncStatus.toUpperCase()} · {formatDateTime(item.originalTimestamp)}
                      </p>
                      {item.lastError && <p className="text-[11px] text-[#B91C1C] mt-0.5">{item.lastError}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveQueued(item.clientRequestId)}
                      className="p-1 text-slate-400 hover:text-[#B91C1C]"
                      title="Remove queued report"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
