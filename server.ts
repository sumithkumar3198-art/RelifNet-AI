import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  analyzeEmergencyReport,
  detectDuplicatesForIncident,
  generateRescueAlertMessage,
  isGeminiLiveAvailable,
  recommendResourcesForIncident,
  transcribeAudioClip,
} from './server/ai.ts';
import {
  SIMULATION_REGIONS,
  answerAICommandQuestion,
  buildIncidentClustersAndConflicts,
  buildPredictiveAnalytics,
  createSimulationState,
  generateAICommandSummary,
  generateOptimizationPlan,
} from './server/intelligence.ts';
import {
  createId,
  hashPassword,
  rateLimit,
  requireAuth,
  requireRole,
  sanitizeCsvCell,
  signJwt,
  verifyPassword,
  type AuthedRequest,
} from './server/security.ts';
import {
  DEMO_ACCOUNTS_PUBLIC,
  getStore,
  resetDemoStore,
  saveStore,
  toPublicUser,
} from './server/store.ts';
import {
  buildCsvExport,
  buildSupplyRows,
  computeSummaryStats,
  ensureExcelRecords,
  getExcelFilePath,
  upsertIncidentInExcelDb,
  writeExcelFolder,
} from './server/excelDb.ts';
import type {
  AlertChannel,
  AlertNotificationRecord,
  AnalyticsSummary,
  AppNotification,
  Assignment,
  AuditLog,
  DisasterAlert,
  ExcelDatabaseRecord,
  Incident,
  IncidentHistoryEntry,
  IncidentStatus,
  MissionMessage,
  MissionStatus,
  PriorityLevel,
  Resource,
  UserRole,
  Volunteer,
  WSMessage,
} from './src/types/domain.ts';

const PORT = Number(process.env.PORT || 3000);
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '6mb' }));

// Security headers (iframe-safe for AI Studio preview)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function sendWsMessage(message: WSMessage): void {
  const payload = JSON.stringify(message);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  });
}

let suppressExcelAutoSync = false;

function broadcast(message: WSMessage): void {
  sendWsMessage(message);

  if (suppressExcelAutoSync) return;

  try {
    if (message.type === 'incident:created' || message.type === 'incident:updated') {
      const store = getStore();
      upsertIncidentInExcelDb(store, message.payload);
      saveStore();
      writeExcelFolder(store);
      sendWsMessage({
        type: 'excel_db:updated',
        payload: { count: (store.excelRecords || []).length, updatedAt: new Date().toISOString() },
      });
    } else if (message.type === 'assignment:created' || message.type === 'assignment:updated') {
      const store = getStore();
      const linked = store.incidents.find((i) => i.id === message.payload.incidentId);
      if (linked) {
        upsertIncidentInExcelDb(store, linked);
        saveStore();
        writeExcelFolder(store);
        sendWsMessage({
          type: 'excel_db:updated',
          payload: { count: (store.excelRecords || []).length, updatedAt: new Date().toISOString() },
        });
      }
    }
  } catch (err) {
    console.warn(
      '[ReliefNet ExcelDB] Auto-sync failed:',
      err instanceof Error ? err.message : 'Unknown error'
    );
  }
}

wss.on('connection', (ws) => {
  const hello: WSMessage = {
    type: 'connected',
    clientCount: wss.clients.size,
    timestamp: new Date().toISOString(),
  };
  ws.send(JSON.stringify(hello));
  ws.on('error', () => {
    // Graceful ignore for client disconnects
  });
});

function appendAudit(
  actor: { id: string; name: string; role: 'citizen' | 'responder' | 'ngo' | 'admin' },
  action: string,
  targetType: string,
  targetId: string,
  details: string,
  previousState?: string | null,
  updatedState?: string | null
): AuditLog {
  const store = getStore();
  const entry: AuditLog = {
    id: createId('AUD'),
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action,
    targetType,
    targetId,
    details,
    previousState: previousState ?? null,
    updatedState: updatedState ?? null,
    timestamp: new Date().toISOString(),
  };
  store.auditLogs.unshift(entry);
  if (store.auditLogs.length > 300) store.auditLogs = store.auditLogs.slice(0, 300);
  saveStore();
  broadcast({ type: 'audit:created', payload: entry });
  return entry;
}

function appendHistory(
  incidentId: string,
  previousStatus: string,
  newStatus: string,
  actionType: IncidentHistoryEntry['actionType'],
  note: string,
  actor: { id: string; name: string }
): void {
  const store = getStore();
  store.incidentHistory.unshift({
    id: createId('HIS'),
    incidentId,
    previousStatus,
    newStatus,
    actionType,
    note,
    updatedBy: actor.id,
    updatedByName: actor.name,
    timestamp: new Date().toISOString(),
  });
}

function createAppNotification(params: {
  targetRole: UserRole | 'all';
  targetUserId?: string | null;
  incidentId?: string | null;
  title: string;
  message: string;
  type: AppNotification['type'];
}): AppNotification {
  const store = getStore();
  const notif: AppNotification = {
    id: createId('NTF'),
    targetRole: params.targetRole,
    targetUserId: params.targetUserId ?? null,
    incidentId: params.incidentId ?? null,
    title: params.title,
    message: params.message,
    type: params.type,
    readBy: [],
    createdAt: new Date().toISOString(),
  };
  store.appNotifications.unshift(notif);
  if (store.appNotifications.length > 250) {
    store.appNotifications = store.appNotifications.slice(0, 250);
  }
  broadcast({ type: 'notification:created', payload: notif });
  return notif;
}

const PRIORITY_SORT_RANK: Record<PriorityLevel, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

function sortByPriorityAndAge(items: Incident[]): Incident[] {
  return [...items].sort((a, b) => {
    const pa = PRIORITY_SORT_RANK[a.priorityRecommendation] ?? 99;
    const pb = PRIORITY_SORT_RANK[b.priorityRecommendation] ?? 99;
    if (pa !== pb) return pa - pb;
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });
}

// Strictly redact confidential citizen phone numbers for NGOs and non-owning citizens
function serializeIncidentForRole(
  inc: Incident,
  auth: { sub: string; role: UserRole }
): Incident {
  if (auth.role === 'ngo') {
    return {
      ...inc,
      reporterPhone: undefined,
      contactNote: inc.contactNote ? 'Contact restricted to authorised responders/admins.' : '',
    };
  }
  if (auth.role === 'citizen' && inc.reportedBy !== auth.sub) {
    return {
      ...inc,
      reporterPhone: undefined,
      contactNote: '',
      reporterName: 'Verified Citizen',
    };
  }
  return inc;
}

const OTHER_EMERGENCY_CATEGORIES = new Set([
  'Transportation',
  'Infrastructure Damage',
  'General Assistance',
]);

function matchesCategoryFilter(category: string, filter: string): boolean {
  if (!filter || filter === 'All' || filter === 'All Incidents') return true;
  if (filter === 'Other Emergencies') return OTHER_EMERGENCY_CATEGORIES.has(category);
  return category === filter;
}

// ---------- Health & Public ----------
app.get('/api/health', (_req, res) => {
  const store = getStore();
  res.json({
    ok: true,
    demoMode: store.config.demoMode,
    aiLiveAvailable: isGeminiLiveAvailable(),
    wsClients: wss.clients.size,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/auth/demo-accounts', (_req, res) => {
  res.json({ accounts: DEMO_ACCOUNTS_PUBLIC });
});

// ---------- Auth ----------
const loginSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(4).max(128),
});

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  password: z.string().min(6).max(128),
  role: z.enum(['citizen', 'responder', 'ngo']),
  organization: z.string().trim().max(120).optional(),
  region: z.string().trim().max(80).optional(),
  preferredLanguage: z.enum(['en', 'hi', 'te']).optional(),
});

app.post(
  '/api/auth/login',
  rateLimit({ windowMs: 60_000, max: 30, keyPrefix: 'login' }),
  (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid email and password.' });
      return;
    }
    const store = getStore();
    const user = store.users.find(
      (u) => u.email.toLowerCase() === parsed.data.email.trim().toLowerCase()
    );
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (!user.active) {
      res.status(403).json({ error: 'This account is deactivated. Contact an administrator.' });
      return;
    }
    const token = signJwt(user);
    res.json({ token, user: toPublicUser(user) });
  }
);

app.post(
  '/api/auth/register',
  rateLimit({ windowMs: 60_000, max: 20, keyPrefix: 'register' }),
  (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please check registration fields. Name, valid email, and password (6+ chars) are required.',
      });
      return;
    }
    const store = getStore();
    const normalizedEmail = parsed.data.email.toLowerCase();
    if (store.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const newUser = {
      id: createId('USR'),
      name: parsed.data.name,
      email: normalizedEmail,
      passwordHash: hashPassword(parsed.data.password),
      role: parsed.data.role,
      organization: parsed.data.organization || `${parsed.data.role.toUpperCase()} Participant`,
      phone: '',
      region: parsed.data.region || 'Central Hyderabad',
      preferredLanguage: parsed.data.preferredLanguage || 'en',
      alertsEnabled: true,
      active: true,
      createdAt: new Date().toISOString(),
    };
    store.users.push(newUser);
    saveStore();
    appendAudit(
      { id: newUser.id, name: newUser.name, role: newUser.role },
      'USER_REGISTERED',
      'user',
      newUser.id,
      `Self-registered as ${newUser.role}.`
    );
    const token = signJwt(newUser);
    res.status(201).json({ token, user: toPublicUser(newUser) });
  }
);

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const user = store.users.find((u) => u.id === req.auth!.sub);
  if (!user) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }
  res.json({ user: toPublicUser(user) });
});

app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(80).optional(),
    phone: z.string().trim().max(24).optional(),
    region: z.string().trim().max(80).optional(),
    organization: z.string().trim().max(120).optional(),
    preferredLanguage: z.enum(['en', 'hi', 'te']).optional(),
    alertsEnabled: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile fields.' });
    return;
  }
  const store = getStore();
  const user = store.users.find((u) => u.id === req.auth!.sub);
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  Object.assign(user, parsed.data);
  saveStore();
  res.json({ user: toPublicUser(user) });
});

app.post('/api/profile/password', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    currentPassword: z.string().min(4).max(128),
    newPassword: z.string().min(6).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'New password must be at least 6 characters.' });
    return;
  }
  const store = getStore();
  const user = store.users.find((u) => u.id === req.auth!.sub);
  if (!user || !verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }
  user.passwordHash = hashPassword(parsed.data.newPassword);
  saveStore();
  appendAudit(
    { id: user.id, name: user.name, role: user.role },
    'PASSWORD_CHANGED',
    'user',
    user.id,
    'User updated account password.'
  );
  res.json({ ok: true });
});

// ---------- Public Alerts & Map Preview ----------
app.get('/api/alerts', (_req, res) => {
  const store = getStore();
  res.json({ alerts: store.disasterAlerts.filter((a) => a.active) });
});

app.post('/api/alerts', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const schema = z.object({
    title: z.string().trim().min(5).max(140),
    region: z.string().trim().min(2).max(80),
    severity: z.enum(['CRITICAL', 'WARNING', 'INFO']),
    disasterType: z.enum(['Flood', 'Cyclone', 'Earthquake', 'Landslide', 'Wildfire', 'Other']),
    message: z.string().trim().min(10).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid alert details.' });
    return;
  }
  const store = getStore();
  const alert: DisasterAlert = {
    id: createId('ALT'),
    ...parsed.data,
    issuedBy: req.auth!.name,
    issuedAt: new Date().toISOString(),
    active: true,
  };
  store.disasterAlerts.unshift(alert);
  saveStore();
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'ALERT_ISSUED',
    'alert',
    alert.id,
    `Issued ${alert.severity} alert for ${alert.region}.`
  );
  broadcast({ type: 'alert:created', payload: alert });
  res.status(201).json({ alert });
});

app.get('/api/map/layers', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const visibleIncidents =
    req.auth!.role === 'ngo' || req.auth!.role === 'citizen'
      ? store.incidents.filter((i) => i.verificationStatus === 'Verified' || i.reportedBy === req.auth!.sub)
      : store.incidents;
  res.json({
    incidents: visibleIncidents.map((i) => serializeIncidentForRole(i, req.auth!)),
    reliefCenters: store.reliefCenters,
    resources: store.resources,
    affectedZones: store.affectedZones,
    isDemoData: store.config.demoMode,
  });
});

// Public read-only summary for landing page preview visual (no PII)
app.get('/api/public/overview', (_req, res) => {
  const store = getStore();
  res.json({
    demoMode: store.config.demoMode,
    aiLiveAvailable: isGeminiLiveAvailable(),
    counts: {
      totalReports: store.incidents.length,
      activeIncidents: store.incidents.filter((i) => i.status !== 'Resolved').length,
      resolvedIncidents: store.incidents.filter((i) => i.status === 'Resolved').length,
      availableResources: store.resources.filter((r) => r.availabilityStatus === 'Available').length,
      reliefCenters: store.reliefCenters.length,
    },
    zones: store.affectedZones,
    sampleMarkers: store.incidents.slice(0, 6).map((i) => ({
      id: i.id,
      category: i.category,
      priority: i.priorityRecommendation,
      region: i.region,
      lat: i.latitude,
      lng: i.longitude,
      status: i.status,
    })),
  });
});

// ---------- AI Analysis Workbench ----------
const analyzeSchema = z.object({
  text: z.string().trim().min(5).max(2000),
  locationText: z.string().trim().max(160).nullable().optional(),
  disasterType: z.enum(['Flood', 'Cyclone', 'Earthquake', 'Landslide', 'Wildfire', 'Other']).optional(),
  peopleAffected: z.number().int().min(1).max(5000).nullable().optional(),
  language: z.enum(['en', 'hi', 'te']).optional(),
  preferDemoMode: z.boolean().optional(),
});

app.post(
  '/api/ai/analyze',
  requireAuth,
  rateLimit({ windowMs: 60_000, max: 30, keyPrefix: 'ai' }),
  async (req: AuthedRequest, res) => {
    const parsed = analyzeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter at least 5 characters describing the emergency.' });
      return;
    }
    try {
      const result = await analyzeEmergencyReport(parsed.data);
      res.json({ analysis: result });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to complete AI analysis.',
      });
    }
  }
);

const transcribeSchema = z.object({
  audioBase64: z.string().min(40).max(6_500_000),
  mimeType: z.enum([
    'audio/webm',
    'audio/mp4',
    'audio/ogg',
    'audio/wav',
    'audio/mp3',
    'audio/mpeg',
    'audio/x-m4a',
  ]),
  language: z.enum(['en', 'hi', 'te']).optional(),
});

app.post(
  '/api/ai/transcribe',
  requireAuth,
  rateLimit({ windowMs: 60_000, max: 20, keyPrefix: 'ai-transcribe' }),
  async (req: AuthedRequest, res) => {
    const parsed = transcribeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid audio clip payload.' });
      return;
    }
    try {
      const result = await transcribeAudioClip(parsed.data);
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Audio transcription failed.',
      });
    }
  }
);

// ---------- Incidents ----------
app.get('/api/incidents', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  let items = [...store.incidents];
  const scope = typeof req.query.scope === 'string' ? req.query.scope : '';

  if (scope === 'pending_admin') {
    if (req.auth!.role !== 'admin') {
      res.status(403).json({ error: 'Only administrators can review pending citizen requests.' });
      return;
    }
    items = items.filter((i) => i.verificationStatus === 'Pending' || i.verificationStatus === 'Flagged');
    items = sortByPriorityAndAge(items);
  } else if (scope === 'responder_queue') {
    if (req.auth!.role !== 'responder' && req.auth!.role !== 'admin') {
      res.status(403).json({ error: 'Access restricted to emergency responders and administrators.' });
      return;
    }
    // ALL administrator-approved incidents sorted CRITICAL -> HIGH -> MEDIUM -> LOW, oldest first
    items = items.filter((i) => i.verificationStatus === 'Verified');
    items = sortByPriorityAndAge(items);
  } else if (scope === 'ngo_approved') {
    items = items.filter((i) => i.verificationStatus === 'Verified');
    items = sortByPriorityAndAge(items);
  } else if (req.auth!.role === 'citizen' && scope !== 'map') {
    items = items.filter((i) => i.reportedBy === req.auth!.sub);
  } else if (req.auth!.role === 'ngo') {
    // NGOs see all administrator-approved incidents (never unapproved/rejected citizen submissions)
    items = items.filter((i) => i.verificationStatus === 'Verified');
    items = sortByPriorityAndAge(items);
  } else if (req.auth!.role === 'responder' && req.query.mine === 'true') {
    items = items.filter((i) => i.assignedResponderId === req.auth!.sub);
  }

  const category = typeof req.query.category === 'string' ? req.query.category : '';
  const priority = typeof req.query.priority === 'string' ? req.query.priority : '';
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  if (category) items = items.filter((i) => matchesCategoryFilter(i.category, category));
  if (priority && priority !== 'All' && priority !== 'All Incidents') {
    items = items.filter((i) => i.priorityRecommendation === priority.toUpperCase());
  }
  if (status && status !== 'All') items = items.filter((i) => i.status === status);
  if (search) {
    items = items.filter(
      (i) =>
        i.id.toLowerCase().includes(search) ||
        i.title.toLowerCase().includes(search) ||
        i.category.toLowerCase().includes(search) ||
        i.description.toLowerCase().includes(search) ||
        (i.locationText || '').toLowerCase().includes(search) ||
        i.region.toLowerCase().includes(search)
    );
  }

  res.json({ incidents: items.map((i) => serializeIncidentForRole(i, req.auth!)) });
});

app.get('/api/incidents/:id', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const incident = store.incidents.find((i) => i.id === req.params.id);
  if (!incident) {
    res.status(404).json({ error: 'Incident not found.' });
    return;
  }
  if (req.auth!.role === 'citizen' && incident.reportedBy !== req.auth!.sub) {
    res.status(403).json({ error: 'Citizens can only inspect their own submitted emergency requests.' });
    return;
  }
  if (req.auth!.role === 'ngo' && incident.verificationStatus !== 'Verified') {
    res.status(403).json({ error: 'NGOs can only view administrator-approved incidents.' });
    return;
  }
  const history = store.incidentHistory.filter((h) => h.incidentId === incident.id);
  const duplicates =
    req.auth!.role === 'admin' || req.auth!.role === 'responder'
      ? store.duplicateReports.filter(
          (d) => d.incidentId === incident.id || d.potentialDuplicateId === incident.id
        )
      : [];
  const assignments = store.assignments.filter((a) => a.incidentId === incident.id);
  const alertNotifications =
    req.auth!.role === 'admin' || req.auth!.role === 'responder'
      ? store.alertNotifications.filter((n) => n.incidentId === incident.id)
      : [];
  res.json({
    incident: serializeIncidentForRole(incident, req.auth!),
    history,
    duplicates,
    assignments,
    alertNotifications,
  });
});

app.get('/api/incidents/:id/history', requireAuth, (req, res) => {
  const store = getStore();
  res.json({
    history: store.incidentHistory.filter((h) => h.incidentId === req.params.id),
  });
});

const createIncidentSchema = z.object({
  clientRequestId: z.string().trim().min(4).max(120).optional(),
  originalTimestamp: z.string().trim().max(64).optional(),
  title: z.string().trim().min(5).max(160),
  description: z.string().trim().min(10).max(2000),
  disasterType: z.enum(['Flood', 'Cyclone', 'Earthquake', 'Landslide', 'Wildfire', 'Other']),
  requestedCategory: z
    .enum([
      'Medical Assistance',
      'Food and Water',
      'Rescue Assistance',
      'Shelter',
      'Transportation',
      'Infrastructure Damage',
      'General Assistance',
    ])
    .optional(),
  locationText: z.string().trim().max(180).nullable().optional(),
  state: z.string().trim().max(80).optional(),
  district: z.string().trim().max(80).optional(),
  region: z.string().trim().max(80).optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  peopleAffected: z.number().int().min(1).max(5000).nullable().optional(),
  language: z.enum(['en', 'hi', 'te']).optional(),
  contactNote: z.string().trim().max(300).optional(),
  reporterPhone: z.string().trim().max(30).optional(),
  photoDataUrl: z
    .string()
    .max(2_200_000)
    .refine(
      (val) => /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(val),
      'Photo must be a valid PNG, JPEG, or WebP image.'
    )
    .nullable()
    .optional(),
  preferDemoMode: z.boolean().optional(),
});

app.post(
  '/api/incidents',
  requireAuth,
  rateLimit({ windowMs: 60_000, max: 30, keyPrefix: 'incident-create' }),
  async (req: AuthedRequest, res) => {
    const parsed = createIncidentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete the required title and emergency description fields.' });
      return;
    }
    const store = getStore();

    // Idempotency / deduplication for Offline Emergency Mode retries
    if (parsed.data.clientRequestId) {
      const existing = store.incidents.find(
        (inc) => inc.clientRequestId && inc.clientRequestId === parsed.data.clientRequestId
      );
      if (existing) {
        res.status(200).json({
          incident: existing,
          potentialDuplicates: [],
          deduplicated: true,
        });
        return;
      }
    }

    const analysis = await analyzeEmergencyReport({
      text: `${parsed.data.title}. ${parsed.data.description}`,
      locationText: parsed.data.locationText || null,
      disasterType: parsed.data.disasterType,
      peopleAffected: parsed.data.peopleAffected ?? null,
      language: parsed.data.language || 'en',
      preferDemoMode: parsed.data.preferDemoMode,
    });

    const now = new Date().toISOString();
    const parsedOriginal =
      parsed.data.originalTimestamp && !Number.isNaN(Date.parse(parsed.data.originalTimestamp))
        ? new Date(parsed.data.originalTimestamp).toISOString()
        : now;

    const reporterRecord = store.users.find((u) => u.id === req.auth!.sub);
    const chosenCategory = parsed.data.requestedCategory || analysis.category;

    const newIncident: Incident = {
      id: createId('INC'),
      clientRequestId: parsed.data.clientRequestId || null,
      title: parsed.data.title,
      description: parsed.data.description,
      disasterType: parsed.data.disasterType,
      category: chosenCategory,
      priorityRecommendation: analysis.priority_recommendation,
      priorityReasoning: analysis.priority_reasoning,
      locationText: parsed.data.locationText?.trim() || analysis.location || null,
      state: parsed.data.state || 'Telangana',
      district: parsed.data.district || parsed.data.region || 'Hyderabad',
      region: parsed.data.region || 'Central Hyderabad',
      latitude: parsed.data.latitude ?? null,
      longitude: parsed.data.longitude ?? null,
      peopleAffected: parsed.data.peopleAffected ?? analysis.people_affected ?? null,
      language: parsed.data.language || 'en',
      status: 'Reported',
      missionStatus: null,
      verificationStatus: 'Pending',
      reportedBy: req.auth!.sub,
      reporterName: req.auth!.name,
      reporterPhone: parsed.data.reporterPhone?.trim() || reporterRecord?.phone || '',
      photoDataUrl: parsed.data.photoDataUrl || null,
      reviewedByAdminId: null,
      reviewedByAdminName: null,
      reviewedAt: null,
      rejectionReason: null,
      rescueTeamNotifiedAt: null,
      assignedResponderId: null,
      assignedResponderName: null,
      contactNote: parsed.data.contactNote || '',
      aiAnalysis: analysis,
      createdAt: parsedOriginal,
      updatedAt: now,
      isDemoData: store.config.demoMode,
      isSimulated: false,
      simulationId: null,
    };

    store.incidents.unshift(newIncident);

    const detectedDuplicates = detectDuplicatesForIncident(
      newIncident,
      store.incidents.slice(1),
      store.config.duplicateSimilarityThreshold,
      store.config.maxDistanceDuplicateKm
    );

    if (detectedDuplicates.length > 0) {
      newIncident.verificationStatus = 'Flagged';
      for (const dup of detectedDuplicates) {
        store.duplicateReports.unshift(dup);
        broadcast({ type: 'duplicate:created', payload: dup });
      }
    }

    appendHistory(
      newIncident.id,
      'None',
      'Reported',
      'created',
      `Request submitted — Pending Admin Review (${analysis.analysis_mode === 'gemini_live' ? 'Gemini AI' : 'Demo NLP'} suggested ${analysis.category} · ${analysis.priority_recommendation}).${parsed.data.clientRequestId ? ' Synced from offline queue.' : ''}${detectedDuplicates.length > 0 ? ` ${detectedDuplicates.length} potential duplicate(s) flagged for admin review.` : ''}`,
      { id: req.auth!.sub, name: req.auth!.name }
    );

    appendAudit(
      { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
      parsed.data.clientRequestId ? 'INCIDENT_OFFLINE_SYNCED' : 'INCIDENT_REPORTED',
      'incident',
      newIncident.id,
      `Reported ${newIncident.category} (${newIncident.priorityRecommendation} recommendation) in ${newIncident.state} · ${newIncident.district}.`,
      null,
      `Reported (${newIncident.category})`
    );

    createAppNotification({
      targetRole: 'admin',
      incidentId: newIncident.id,
      title: `New Emergency Request (${newIncident.priorityRecommendation})`,
      message: `${newIncident.id}: ${newIncident.title} in ${newIncident.region} is awaiting administrator approval.`,
      type: 'submitted',
    });

    createAppNotification({
      targetRole: 'citizen',
      targetUserId: newIncident.reportedBy,
      incidentId: newIncident.id,
      title: 'Emergency Request Submitted',
      message: `Your request ${newIncident.id} has been submitted and is pending administrator review.`,
      type: 'submitted',
    });

    saveStore();
    broadcast({ type: 'incident:created', payload: newIncident });

    res.status(201).json({
      incident: newIncident,
      potentialDuplicates: detectedDuplicates,
      deduplicated: false,
    });
  }
);

app.patch('/api/incidents/:id', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    title: z.string().trim().min(5).max(160).optional(),
    description: z.string().trim().min(10).max(2000).optional(),
    locationText: z.string().trim().max(180).nullable().optional(),
    peopleAffected: z.number().int().min(1).max(5000).nullable().optional(),
    contactNote: z.string().trim().max(300).optional(),
    category: z
      .enum([
        'Medical Assistance',
        'Food and Water',
        'Rescue Assistance',
        'Shelter',
        'Transportation',
        'Infrastructure Damage',
        'General Assistance',
      ])
      .optional(),
    priorityRecommendation: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid update payload.' });
    return;
  }
  const store = getStore();
  const incident = store.incidents.find((i) => i.id === req.params.id);
  if (!incident) {
    res.status(404).json({ error: 'Incident not found.' });
    return;
  }
  const isOwner = incident.reportedBy === req.auth!.sub;
  const isPrivileged = req.auth!.role === 'admin' || req.auth!.role === 'responder';
  if (!isOwner && !isPrivileged) {
    res.status(403).json({ error: 'You do not have permission to edit this incident.' });
    return;
  }
  Object.assign(incident, parsed.data, { updatedAt: new Date().toISOString() });
  appendHistory(
    incident.id,
    incident.status,
    incident.status,
    'note',
    'Incident information updated.',
    { id: req.auth!.sub, name: req.auth!.name }
  );
  saveStore();
  broadcast({ type: 'incident:updated', payload: incident });
  res.json({ incident });
});

app.patch(
  '/api/incidents/:id/verify',
  requireAuth,
  requireRole('admin'),
  (req: AuthedRequest, res) => {
    const schema = z.object({
      verificationStatus: z.enum(['Verified', 'Flagged', 'Rejected', 'Pending']),
      overrideCategory: z
        .enum([
          'Medical Assistance',
          'Food and Water',
          'Rescue Assistance',
          'Shelter',
          'Transportation',
          'Infrastructure Damage',
          'General Assistance',
        ])
        .optional(),
      overridePriority: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']).optional(),
      note: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid verification decision.' });
      return;
    }
    const store = getStore();
    const incident = store.incidents.find((i) => i.id === req.params.id);
    if (!incident) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    const prevStatus = incident.status;
    incident.verificationStatus = parsed.data.verificationStatus;
    if (parsed.data.overrideCategory) incident.category = parsed.data.overrideCategory;
    if (parsed.data.overridePriority) incident.priorityRecommendation = parsed.data.overridePriority;

    if (parsed.data.verificationStatus === 'Verified' && (incident.status === 'Reported' || incident.status === 'Under Verification')) {
      incident.status = 'Verified';
    } else if (parsed.data.verificationStatus === 'Flagged' && incident.status === 'Reported') {
      incident.status = 'Under Verification';
    }
    incident.updatedAt = new Date().toISOString();

    appendHistory(
      incident.id,
      prevStatus,
      incident.status,
      'verification',
      parsed.data.note || `Human verification marked as ${parsed.data.verificationStatus}.`,
      { id: req.auth!.sub, name: req.auth!.name }
    );
    appendAudit(
      { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
      'INCIDENT_VERIFIED',
      'incident',
      incident.id,
      `Verification set to ${parsed.data.verificationStatus}.`
    );
    saveStore();
    broadcast({ type: 'incident:updated', payload: incident });
    res.json({ incident });
  }
);

// Explicit Admin Approval endpoint: forwards request to Responder Active Incident Queue + NGO feed
app.post(
  '/api/incidents/:id/approve',
  requireAuth,
  requireRole('admin'),
  (req: AuthedRequest, res) => {
    const schema = z.object({
      overrideCategory: z
        .enum([
          'Medical Assistance',
          'Food and Water',
          'Rescue Assistance',
          'Shelter',
          'Transportation',
          'Infrastructure Damage',
          'General Assistance',
        ])
        .optional(),
      overridePriority: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']).optional(),
      note: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid approval details.' });
      return;
    }
    const store = getStore();
    const incident = store.incidents.find((i) => i.id === req.params.id);
    if (!incident) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    const prevStatus = incident.status;
    const prevPriority = incident.priorityRecommendation;
    const now = new Date().toISOString();

    incident.verificationStatus = 'Verified';
    incident.status = 'Verified';
    incident.rejectionReason = null;
    incident.reviewedByAdminId = req.auth!.sub;
    incident.reviewedByAdminName = req.auth!.name;
    incident.reviewedAt = now;
    if (parsed.data.overrideCategory) incident.category = parsed.data.overrideCategory;
    if (parsed.data.overridePriority) incident.priorityRecommendation = parsed.data.overridePriority;
    incident.updatedAt = now;

    appendHistory(
      incident.id,
      prevStatus,
      'Verified',
      'approval',
      parsed.data.note ||
        `Approved by administrator ${req.auth!.name}. Forwarded to Active Incident Queue (${incident.priorityRecommendation}).`,
      { id: req.auth!.sub, name: req.auth!.name }
    );
    appendAudit(
      { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
      'INCIDENT_APPROVED',
      'incident',
      incident.id,
      `Approved citizen request and forwarded to responder queue (${incident.priorityRecommendation}).`,
      prevStatus,
      'Verified'
    );

    createAppNotification({
      targetRole: 'responder',
      incidentId: incident.id,
      title: `Approved ${incident.priorityRecommendation} Incident Ready`,
      message: `${incident.id} (${incident.category}) in ${incident.region} has been verified and added to the Active Incident Queue.${prevPriority !== incident.priorityRecommendation ? ` Priority adjusted ${prevPriority} → ${incident.priorityRecommendation}.` : ''}`,
      type: 'approved',
    });
    createAppNotification({
      targetRole: 'ngo',
      incidentId: incident.id,
      title: `New Relief Requirement (${incident.priorityRecommendation})`,
      message: `${incident.id}: ${incident.category} approved in ${incident.region}. Review resource readiness in NGO Coordination.`,
      type: 'approved',
    });
    createAppNotification({
      targetRole: 'citizen',
      targetUserId: incident.reportedBy,
      incidentId: incident.id,
      title: 'Emergency Request Verified',
      message: `Your request ${incident.id} has been verified by ${req.auth!.name} and forwarded to the Active Incident Queue.`,
      type: 'approved',
    });

    saveStore();
    broadcast({ type: 'incident:updated', payload: incident });
    res.json({ incident });
  }
);

// Explicit Admin Rejection endpoint: requires rejection reason, never enters Responder queue or NGO feed
app.post(
  '/api/incidents/:id/reject',
  requireAuth,
  requireRole('admin'),
  (req: AuthedRequest, res) => {
    const schema = z.object({
      reason: z.string().trim().min(5, 'Rejection reason is required (at least 5 characters).').max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please provide a rejection reason.' });
      return;
    }
    const store = getStore();
    const incident = store.incidents.find((i) => i.id === req.params.id);
    if (!incident) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    const prevStatus = incident.status;
    const now = new Date().toISOString();

    incident.verificationStatus = 'Rejected';
    incident.status = 'Rejected';
    incident.rejectionReason = parsed.data.reason;
    incident.reviewedByAdminId = req.auth!.sub;
    incident.reviewedByAdminName = req.auth!.name;
    incident.reviewedAt = now;
    incident.updatedAt = now;

    appendHistory(
      incident.id,
      prevStatus,
      'Rejected',
      'rejection',
      `Request rejected by administrator ${req.auth!.name}. Reason: ${parsed.data.reason}`,
      { id: req.auth!.sub, name: req.auth!.name }
    );
    appendAudit(
      { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
      'INCIDENT_REJECTED',
      'incident',
      incident.id,
      `Rejected citizen request. Reason: ${parsed.data.reason}`,
      prevStatus,
      'Rejected'
    );
    createAppNotification({
      targetRole: 'citizen',
      targetUserId: incident.reportedBy,
      incidentId: incident.id,
      title: 'Emergency Request Not Approved',
      message: `Your request ${incident.id} was rejected during admin review. Reason: ${parsed.data.reason}`,
      type: 'rejected',
    });

    saveStore();
    broadcast({ type: 'incident:updated', payload: incident });
    res.json({ incident });
  }
);

app.patch(
  '/api/incidents/:id/status',
  requireAuth,
  requireRole('admin', 'responder'),
  (req: AuthedRequest, res) => {
    const schema = z.object({
      status: z.enum([
        'Reported',
        'Under Verification',
        'Verified',
        'Assigned',
        'Rescue Team Notified',
        'In Progress',
        'Assistance Provided',
        'Resolved',
      ]),
      note: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status transition.' });
      return;
    }
    const store = getStore();
    const incident = store.incidents.find((i) => i.id === req.params.id);
    if (!incident) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    if (req.auth!.role === 'responder' && incident.verificationStatus !== 'Verified') {
      res.status(403).json({
        error: 'Responders can only update status for administrator-approved incidents.',
      });
      return;
    }
    const prev = incident.status;
    incident.status = parsed.data.status;
    if (parsed.data.status === 'Rescue Team Notified' && !incident.rescueTeamNotifiedAt) {
      incident.rescueTeamNotifiedAt = new Date().toISOString();
    }
    if (req.auth!.role === 'responder' && !incident.assignedResponderId) {
      incident.assignedResponderId = req.auth!.sub;
      incident.assignedResponderName = req.auth!.name;
    }
    incident.updatedAt = new Date().toISOString();

    appendHistory(
      incident.id,
      prev,
      incident.status,
      'status_change',
      parsed.data.note || `Status updated from ${prev} to ${incident.status}.`,
      { id: req.auth!.sub, name: req.auth!.name }
    );
    appendAudit(
      { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
      'STATUS_UPDATED',
      'incident',
      incident.id,
      `${prev} -> ${incident.status}`,
      prev,
      incident.status
    );

    const notifType =
      incident.status === 'Resolved'
        ? 'resolved'
        : incident.status === 'Assigned'
          ? 'assigned'
          : incident.status === 'Rescue Team Notified'
            ? 'alert_sent'
            : 'status_update';

    createAppNotification({
      targetRole: 'citizen',
      targetUserId: incident.reportedBy,
      incidentId: incident.id,
      title: incident.status === 'Resolved' ? 'Incident Resolved' : `Update: ${incident.status}`,
      message: `${incident.id} status changed to "${incident.status}" by ${req.auth!.name}.${parsed.data.note ? ` Note: ${parsed.data.note}` : ''}`,
      type: notifType,
    });
    createAppNotification({
      targetRole: 'ngo',
      incidentId: incident.id,
      title: `Field Status: ${incident.status}`,
      message: `${incident.id} (${incident.region}) moved from ${prev} to ${incident.status}.`,
      type: 'ngo_update',
    });

    saveStore();
    broadcast({ type: 'incident:updated', payload: incident });
    res.json({ incident });
  }
);

// ---------- Duplicates ----------
app.get('/api/duplicates', requireAuth, requireRole('admin', 'responder'), (_req, res) => {
  const store = getStore();
  const enriched = store.duplicateReports.map((d) => ({
    ...d,
    primaryIncident: store.incidents.find((i) => i.id === d.incidentId) || null,
    matchedIncident: store.incidents.find((i) => i.id === d.potentialDuplicateId) || null,
  }));
  res.json({ duplicates: enriched });
});

app.patch('/api/duplicates/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const schema = z.object({
    reviewStatus: z.enum(['Confirmed Duplicate', 'Dismissed', 'Pending Review']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review decision.' });
    return;
  }
  const store = getStore();
  const dup = store.duplicateReports.find((d) => d.id === req.params.id);
  if (!dup) {
    res.status(404).json({ error: 'Duplicate flag not found.' });
    return;
  }
  dup.reviewStatus = parsed.data.reviewStatus;
  dup.reviewedBy = req.auth!.name;
  dup.reviewedAt = new Date().toISOString();

  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'DUPLICATE_REVIEWED',
    'duplicate',
    dup.id,
    `Marked pair ${dup.incidentId}/${dup.potentialDuplicateId} as ${dup.reviewStatus} (reports preserved).`
  );
  saveStore();
  broadcast({ type: 'duplicate:updated', payload: dup });
  res.json({ duplicate: dup });
});

// ---------- Resources ----------
app.get('/api/resources', requireAuth, (req, res) => {
  const store = getStore();
  let items = [...store.resources];
  const category = typeof req.query.category === 'string' ? req.query.category : '';
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const search = typeof req.query.search === 'string' ? req.query.search.toLowerCase() : '';

  if (category && category !== 'All') items = items.filter((r) => r.category === category);
  if (status && status !== 'All') items = items.filter((r) => r.availabilityStatus === status);
  if (search) {
    items = items.filter(
      (r) =>
        r.name.toLowerCase().includes(search) ||
        r.organizationName.toLowerCase().includes(search) ||
        r.locationText.toLowerCase().includes(search) ||
        r.region.toLowerCase().includes(search)
    );
  }
  res.json({ resources: items });
});

const resourceSchema = z.object({
  name: z.string().trim().min(3).max(120),
  category: z.enum([
    'Medical Teams',
    'Food Supplies',
    'Drinking Water',
    'Rescue Teams',
    'Temporary Shelters',
    'Transportation',
    'Essential Supplies',
  ]),
  quantity: z.number().int().min(0).max(100000),
  unit: z.string().trim().min(1).max(32),
  locationText: z.string().trim().min(3).max(140),
  region: z.string().trim().min(2).max(80),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  organizationName: z.string().trim().min(2).max(120).optional(),
  availabilityStatus: z.enum(['Available', 'Limited', 'Deployed', 'Offline']),
  contactChannel: z.string().trim().max(80).optional(),
});

app.post(
  '/api/resources',
  requireAuth,
  requireRole('ngo', 'admin', 'responder'),
  (req: AuthedRequest, res) => {
    const parsed = resourceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please verify all required resource fields.' });
      return;
    }
    const store = getStore();
    const user = store.users.find((u) => u.id === req.auth!.sub);
    const resource: Resource = {
      id: createId('RES'),
      name: parsed.data.name,
      category: parsed.data.category,
      quantity: parsed.data.quantity,
      unit: parsed.data.unit,
      locationText: parsed.data.locationText,
      region: parsed.data.region,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      organizationId: req.auth!.sub,
      organizationName: parsed.data.organizationName || user?.organization || req.auth!.name,
      availabilityStatus: parsed.data.availabilityStatus,
      contactChannel: parsed.data.contactChannel || 'Coordination Desk',
      lastUpdated: new Date().toISOString(),
    };
    store.resources.unshift(resource);
    appendAudit(
      { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
      'RESOURCE_ADDED',
      'resource',
      resource.id,
      `Added ${resource.name} (${resource.quantity} ${resource.unit}).`
    );
    saveStore();
    broadcast({ type: 'resource:created', payload: resource });
    res.status(201).json({ resource });
  }
);

app.patch(
  '/api/resources/:id',
  requireAuth,
  requireRole('ngo', 'admin', 'responder'),
  (req: AuthedRequest, res) => {
    const partialSchema = resourceSchema.partial();
    const parsed = partialSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid resource update fields.' });
      return;
    }
    const store = getStore();
    const resource = store.resources.find((r) => r.id === req.params.id);
    if (!resource) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
    Object.assign(resource, parsed.data, { lastUpdated: new Date().toISOString() });
    appendAudit(
      { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
      'RESOURCE_UPDATED',
      'resource',
      resource.id,
      `Updated availability to ${resource.availabilityStatus} (${resource.quantity} ${resource.unit}).`
    );
    saveStore();
    broadcast({ type: 'resource:updated', payload: resource });
    res.json({ resource });
  }
);

app.delete('/api/resources/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const store = getStore();
  const idx = store.resources.findIndex((r) => r.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Resource not found.' });
    return;
  }
  const [removed] = store.resources.splice(idx, 1);
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'RESOURCE_DELETED',
    'resource',
    removed.id,
    `Removed resource ${removed.name}.`
  );
  saveStore();
  broadcast({ type: 'resource:deleted', payload: { id: removed.id } });
  res.json({ ok: true });
});

app.get('/api/resources/recommendations/:incidentId', requireAuth, (req, res) => {
  const store = getStore();
  const incident = store.incidents.find((i) => i.id === req.params.incidentId);
  if (!incident) {
    res.status(404).json({ error: 'Incident not found.' });
    return;
  }
  const recommendations = recommendResourcesForIncident(incident, store.resources);
  res.json({ incidentId: incident.id, recommendations });
});

// ---------- Assignments ----------
app.get('/api/assignments', requireAuth, (_req, res) => {
  const store = getStore();
  res.json({ assignments: store.assignments });
});

app.post(
  '/api/assignments',
  requireAuth,
  requireRole('admin'),
  (req: AuthedRequest, res) => {
    const schema = z.object({
      incidentId: z.string().min(3).max(40),
      resourceId: z.string().min(3).max(40),
      quantityAllocated: z.number().int().min(1).max(10000).default(1),
      responderId: z.string().optional(),
      notes: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid assignment request.' });
      return;
    }
    const store = getStore();
    const incident = store.incidents.find((i) => i.id === parsed.data.incidentId);
    const resource = store.resources.find((r) => r.id === parsed.data.resourceId);
    if (!incident || !resource) {
      res.status(404).json({ error: 'Incident or resource not found.' });
      return;
    }
    if (resource.quantity < parsed.data.quantityAllocated) {
      res.status(400).json({ error: 'Requested allocation exceeds available resource quantity.' });
      return;
    }

    const now = new Date().toISOString();
    const assignment: Assignment = {
      id: createId('ASN'),
      incidentId: incident.id,
      incidentTitle: incident.title,
      resourceId: resource.id,
      resourceName: resource.name,
      resourceCategory: resource.category,
      quantityAllocated: parsed.data.quantityAllocated,
      assignedBy: req.auth!.sub,
      assignedByName: req.auth!.name,
      assignmentStatus: 'Confirmed',
      notes: parsed.data.notes || 'Confirmed by authorised administrator.',
      createdAt: now,
      updatedAt: now,
    };
    store.assignments.unshift(assignment);

    resource.quantity -= parsed.data.quantityAllocated;
    resource.availabilityStatus = resource.quantity === 0 ? 'Deployed' : resource.quantity <= 2 ? 'Limited' : resource.availabilityStatus;
    resource.lastUpdated = now;

    const prevStatus = incident.status;
    if (incident.status !== 'In Progress' && incident.status !== 'Resolved') {
      incident.status = 'Assigned';
    }
    if (incident.verificationStatus === 'Pending') {
      incident.verificationStatus = 'Verified';
    }
    const chosenResponder = parsed.data.responderId
      ? store.users.find((u) => u.id === parsed.data.responderId && u.role === 'responder')
      : store.users.find((u) => u.role === 'responder' && u.active);
    if (chosenResponder) {
      incident.assignedResponderId = chosenResponder.id;
      incident.assignedResponderName = chosenResponder.name;
    }
    incident.updatedAt = now;

    appendHistory(
      incident.id,
      prevStatus,
      incident.status,
      'assignment',
      `Authorised assignment: ${resource.name} (${parsed.data.quantityAllocated} ${resource.unit})${chosenResponder ? ` with responder ${chosenResponder.name}` : ''}.`,
      { id: req.auth!.sub, name: req.auth!.name }
    );
    appendAudit(
      { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
      'RESOURCE_ASSIGNED',
      'assignment',
      assignment.id,
      `Assigned ${resource.name} to ${incident.id}.`
    );
    saveStore();
    broadcast({ type: 'assignment:created', payload: assignment });
    broadcast({ type: 'resource:updated', payload: resource });
    broadcast({ type: 'incident:updated', payload: incident });
    res.status(201).json({ assignment, incident, resource });
  }
);

app.patch(
  '/api/assignments/:id/status',
  requireAuth,
  requireRole('ngo', 'admin', 'responder'),
  (req: AuthedRequest, res) => {
    const schema = z.object({
      assignmentStatus: z.enum(['Confirmed', 'En Route', 'On Site', 'Completed', 'Cancelled']),
      notes: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid assignment status update.' });
      return;
    }
    const store = getStore();
    const assignment = store.assignments.find((a) => a.id === req.params.id);
    if (!assignment) {
      res.status(404).json({ error: 'Assignment not found.' });
      return;
    }
    const prev = assignment.assignmentStatus;
    assignment.assignmentStatus = parsed.data.assignmentStatus;
    if (parsed.data.notes !== undefined) assignment.notes = parsed.data.notes;
    assignment.updatedAt = new Date().toISOString();

    appendAudit(
      { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
      'ASSIGNMENT_STATUS_UPDATED',
      'assignment',
      assignment.id,
      `${assignment.resourceName} status: ${prev} -> ${assignment.assignmentStatus}.`,
      prev,
      assignment.assignmentStatus
    );
    createAppNotification({
      targetRole: 'admin',
      incidentId: assignment.incidentId,
      title: 'Relief Activity Updated',
      message: `${req.auth!.name} marked ${assignment.resourceName} for ${assignment.incidentId} as ${assignment.assignmentStatus}.`,
      type: 'ngo_update',
    });
    saveStore();
    broadcast({ type: 'assignment:updated', payload: assignment });
    res.json({ assignment });
  }
);

// ---------- Analytics & CSV Export ----------
function buildAnalyticsSummary(): AnalyticsSummary {
  const store = getStore();
  const inc = store.incidents;
  const res = store.resources;

  const catMap = new Map<string, number>();
  const statusMap = new Map<IncidentStatus, number>([
    ['Reported', 0],
    ['Under Verification', 0],
    ['Verified', 0],
    ['Assigned', 0],
    ['Rescue Team Notified', 0],
    ['In Progress', 0],
    ['Assistance Provided', 0],
    ['Resolved', 0],
    ['Rejected', 0],
  ]);
  const prioMap = new Map<PriorityLevel, number>([
    ['CRITICAL', 0],
    ['HIGH', 0],
    ['MEDIUM', 0],
    ['LOW', 0],
  ]);
  const regMap = new Map<string, { count: number; resolved: number }>();

  for (const item of inc) {
    catMap.set(item.category, (catMap.get(item.category) || 0) + 1);
    statusMap.set(item.status, (statusMap.get(item.status) || 0) + 1);
    prioMap.set(item.priorityRecommendation, (prioMap.get(item.priorityRecommendation) || 0) + 1);
    const cur = regMap.get(item.region) || { count: 0, resolved: 0 };
    cur.count += 1;
    if (item.status === 'Resolved') cur.resolved += 1;
    regMap.set(item.region, cur);
  }

  const resCatMap = new Map<string, { available: number; limited: number; deployed: number }>();
  for (const r of res) {
    const cur = resCatMap.get(r.category) || { available: 0, limited: 0, deployed: 0 };
    if (r.availabilityStatus === 'Available') cur.available += r.quantity;
    else if (r.availabilityStatus === 'Limited') cur.limited += r.quantity;
    else if (r.availabilityStatus === 'Deployed') cur.deployed += r.quantity;
    resCatMap.set(r.category, cur);
  }

  const totalCount = inc.length;
  const resolvedCount = inc.filter((i) => i.status === 'Resolved').length;
  const overTime = [
    { label: '00:00', reported: 2, resolved: 1, active: 1 },
    { label: '04:00', reported: 4, resolved: 1, active: 3 },
    { label: '08:00', reported: Math.max(5, Math.round(totalCount * 0.65)), resolved: 2, active: 4 },
    { label: '12:00', reported: Math.max(7, Math.round(totalCount * 0.85)), resolved: Math.min(resolvedCount, 2), active: Math.max(3, totalCount - 4) },
    { label: 'Now', reported: totalCount, resolved: resolvedCount, active: totalCount - resolvedCount },
  ];

  return {
    totals: {
      totalReports: totalCount,
      verifiedIncidents: inc.filter((i) => i.verificationStatus === 'Verified').length,
      pendingVerification: inc.filter((i) => i.verificationStatus === 'Pending' || i.verificationStatus === 'Flagged').length,
      activeIncidents: inc.filter((i) => i.status !== 'Resolved').length,
      resolvedIncidents: resolvedCount,
      availableResources: res.filter((r) => r.availabilityStatus === 'Available').length,
      totalResourceUnits: res.reduce((sum, r) => sum + r.quantity, 0),
      pendingDuplicates: store.duplicateReports.filter((d) => d.reviewStatus === 'Pending Review').length,
    },
    byCategory: Array.from(catMap.entries()).map(([category, count]) => ({ category, count })),
    overTime,
    byPriority: Array.from(prioMap.entries()).map(([priority, count]) => ({ priority, count })),
    resourcesByCategory: Array.from(resCatMap.entries()).map(([category, counts]) => ({
      category,
      ...counts,
    })),
    byStatus: Array.from(statusMap.entries()).map(([status, count]) => ({ status, count })),
    byRegion: Array.from(regMap.entries()).map(([region, counts]) => ({ region, ...counts })),
  };
}

app.get('/api/analytics/summary', requireAuth, (_req, res) => {
  res.json({
    summary: buildAnalyticsSummary(),
    isDemoData: getStore().config.demoMode,
  });
});

app.get('/api/analytics/export-csv', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const store = getStore();
  const headers = [
    'Incident ID',
    'Title',
    'Disaster Type',
    'Category',
    'Priority Recommendation',
    'Verification Status',
    'Status',
    'Region',
    'Location',
    'People Affected',
    'Assigned Responder',
    'Reported At',
  ];
  const rows = store.incidents.map((i) =>
    [
      i.id,
      i.title,
      i.disasterType,
      i.category,
      i.priorityRecommendation,
      i.verificationStatus,
      i.status,
      i.region,
      i.locationText || 'Not specified',
      i.peopleAffected ?? 'Unknown',
      i.assignedResponderName || 'Unassigned',
      i.createdAt,
    ]
      .map(sanitizeCsvCell)
      .join(',')
  );

  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'EXPORT_CSV',
    'analytics',
    'incidents',
    `Exported ${store.incidents.length} incident records to CSV.`
  );

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="reliefnet-incidents-demo.csv"');
  res.send([headers.map(sanitizeCsvCell).join(','), ...rows].join('\n'));
});

// ---------- Admin Endpoints ----------
app.get('/api/admin/users', requireAuth, requireRole('admin'), (_req, res) => {
  const store = getStore();
  res.json({ users: store.users.map(toPublicUser) });
});

app.patch('/api/admin/users/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const schema = z.object({
    role: z.enum(['citizen', 'responder', 'ngo', 'admin']).optional(),
    active: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid user update payload.' });
    return;
  }
  const store = getStore();
  const user = store.users.find((u) => u.id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (user.id === req.auth!.sub && parsed.data.active === false) {
    res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
    return;
  }
  if (parsed.data.role) user.role = parsed.data.role;
  if (typeof parsed.data.active === 'boolean') user.active = parsed.data.active;
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'USER_UPDATED',
    'user',
    user.id,
    `Updated ${user.email} (role: ${user.role}, active: ${user.active}).`
  );
  saveStore();
  res.json({ user: toPublicUser(user) });
});

app.get('/api/admin/audit-logs', requireAuth, requireRole('admin'), (_req, res) => {
  res.json({ logs: getStore().auditLogs });
});

app.get('/api/admin/config', requireAuth, (_req, res) => {
  const store = getStore();
  store.config.aiLiveAvailable = isGeminiLiveAvailable();
  res.json({ config: store.config });
});

app.patch('/api/admin/config', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const schema = z.object({
    demoMode: z.boolean().optional(),
    duplicateSimilarityThreshold: z.number().min(0.25).max(0.95).optional(),
    maxDistanceDuplicateKm: z.number().min(1).max(50).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid configuration settings.' });
    return;
  }
  const store = getStore();
  Object.assign(store.config, parsed.data);
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'CONFIG_UPDATED',
    'system',
    'config',
    `demoMode=${store.config.demoMode}, dupThreshold=${store.config.duplicateSimilarityThreshold}`
  );
  saveStore();
  broadcast({ type: 'config:updated', payload: store.config });
  res.json({ config: store.config });
});

app.post('/api/admin/reset-demo', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  resetDemoStore();
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'DEMO_DATA_RESET',
    'system',
    'store',
    'Demonstration dataset reset to baseline.'
  );
  res.json({ ok: true });
});

// ---------- Feature 1: AI Command Centre ----------
app.get('/api/intelligence/summary', requireAuth, async (req, res) => {
  const store = getStore();
  const preferDemo = req.query.mode === 'demo' || (req.query.mode !== 'live' && store.config.demoMode);
  const pendingDupes = store.duplicateReports.filter((d) => d.reviewStatus === 'Pending Review').length;
  const summary = await generateAICommandSummary(store.incidents, store.resources, pendingDupes, preferDemo);
  res.json({ summary });
});

app.post(
  '/api/intelligence/chat',
  requireAuth,
  rateLimit({ windowMs: 60_000, max: 30, keyPrefix: 'ai-chat' }),
  async (req: AuthedRequest, res) => {
    const schema = z.object({
      question: z.string().trim().min(3).max(500),
      preferDemoMode: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid question.' });
      return;
    }
    const store = getStore();
    const pendingDupes = store.duplicateReports.filter((d) => d.reviewStatus === 'Pending Review').length;
    const reply = await answerAICommandQuestion(
      parsed.data.question,
      store.incidents,
      store.resources,
      pendingDupes,
      parsed.data.preferDemoMode ?? store.config.demoMode
    );
    res.json({ reply });
  }
);

app.get('/api/intelligence/clusters', requireAuth, (_req, res) => {
  const store = getStore();
  res.json(buildIncidentClustersAndConflicts(store.incidents));
});

// ---------- Feature 2: Disaster Digital Twin ----------
app.get('/api/simulation', requireAuth, (_req, res) => {
  const store = getStore();
  res.json({
    simulation: store.simulationState,
    regions: Object.entries(SIMULATION_REGIONS).map(([key, val]) => ({
      key,
      label: val.label,
      state: val.state,
      district: val.district,
      lat: val.lat,
      lng: val.lng,
    })),
  });
});

app.post('/api/simulation/start', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const schema = z.object({
    regionKey: z.string().min(2).max(40),
    disasterType: z.enum(['Flood', 'Cyclone', 'Earthquake', 'Landslide']),
    severityLevel: z.number().int().min(1).max(5),
    populationExposure: z.number().min(1).max(500),
    durationHours: z.number().int().min(6).max(72),
    incidentCount: z.number().int().min(3).max(10),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid simulation parameters.' });
    return;
  }
  const store = getStore();
  const sim = createSimulationState(parsed.data);
  store.simulationState = sim;
  store.affectedZones = [
    ...store.affectedZones.filter((z) => !z.isSimulated),
    ...sim.affectedZones,
  ];
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'SIMULATION_STARTED',
    'simulation',
    sim.simulationId,
    `Started synthetic ${sim.params.disasterType} scenario in ${sim.districtName} (severity ${sim.params.severityLevel}/5).`,
    'idle',
    'running'
  );
  saveStore();
  broadcast({ type: 'simulation:updated', payload: sim });
  res.status(201).json({ simulation: sim });
});

app.post('/api/simulation/step', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const store = getStore();
  const sim = store.simulationState;
  if (!sim) {
    res.status(400).json({ error: 'No active simulation found. Start a scenario first.' });
    return;
  }
  if (sim.step >= sim.maxSteps) {
    sim.status = 'completed';
    saveStore();
    broadcast({ type: 'simulation:updated', payload: sim });
    res.json({ simulation: sim, generated: [] });
    return;
  }

  sim.step += 1;
  sim.status = sim.step >= sim.maxSteps ? 'completed' : 'running';
  const reg = SIMULATION_REGIONS[sim.params.regionKey] || SIMULATION_REGIONS.hyderabad_musi;
  const toGenerate = Math.max(1, Math.round(sim.params.incidentCount / sim.maxSteps));
  const generated: Incident[] = [];

  const templates = [
    { cat: 'Medical Assistance' as const, prio: 'CRITICAL' as const, title: 'Simulated medical evacuation request', desc: `Synthetic ${sim.params.disasterType.toLowerCase()} drill: Residents report urgent insulin and first-aid support need.` },
    { cat: 'Rescue Assistance' as const, prio: 'CRITICAL' as const, title: 'Simulated rooftop/slope rescue call', desc: `Synthetic ${sim.params.disasterType.toLowerCase()} drill: Family stranded pending boat or rescue team confirmation.` },
    { cat: 'Food and Water' as const, prio: 'HIGH' as const, title: 'Simulated drinking water shortage', desc: `Synthetic ${sim.params.disasterType.toLowerCase()} drill: Local community shelter requests clean drinking water packs.` },
    { cat: 'Shelter' as const, prio: 'MEDIUM' as const, title: 'Simulated temporary shelter request', desc: `Synthetic ${sim.params.disasterType.toLowerCase()} drill: Displaced households requesting emergency camp allocation.` },
  ];

  for (let i = 0; i < toGenerate; i += 1) {
    const idx = (sim.step * 2 + i) % templates.length;
    const tpl = templates[idx];
    const lm = reg.landmarks[(sim.step + i) % reg.landmarks.length];
    const lat = Number((reg.lat + (Math.random() - 0.5) * 0.025).toFixed(5));
    const lng = Number((reg.lng + (Math.random() - 0.5) * 0.025).toFixed(5));
    const people = 4 + ((sim.step + i) * 5) % 24;
    const now = new Date().toISOString();
    const inc: Incident = {
      id: createId('SIMINC'),
      title: `${tpl.title} — ${lm}`,
      description: `${tpl.desc} Location marker: ${lm} (Demonstration Simulation).`,
      disasterType: sim.params.disasterType,
      category: tpl.cat,
      priorityRecommendation: tpl.prio,
      priorityReasoning: `Synthetic drill priority (${tpl.prio}) assigned for ${sim.params.disasterType} severity ${sim.params.severityLevel}/5 exercise.`,
      locationText: `${lm}, ${sim.districtName} (Simulated)`,
      state: sim.stateName,
      district: sim.districtName,
      region: `${sim.districtName} Sector`,
      latitude: lat,
      longitude: lng,
      peopleAffected: people,
      language: 'en',
      status: 'Reported',
      missionStatus: null,
      verificationStatus: 'Pending',
      reportedBy: req.auth!.sub,
      reporterName: 'Digital Twin Simulator',
      assignedResponderId: null,
      assignedResponderName: null,
      contactNote: 'Synthetic simulation record — not a real emergency.',
      aiAnalysis: {
        category: tpl.cat,
        additional_needs: tpl.cat === 'Medical Assistance' ? ['Drinking Water'] : [],
        priority_recommendation: tpl.prio,
        priority_reasoning: 'Generated by Disaster Digital Twin for human coordination exercise.',
        location: `${lm}, ${sim.districtName}`,
        people_affected: people,
        key_details: [`Simulated ${sim.params.disasterType}`, `Severity ${sim.params.severityLevel}/5`],
        missing_information: ['Live field verification required in actual operations'],
        confidence: 0.88,
        uncertainty_note: 'Synthetic scenario data.',
        requires_human_verification: true,
        detected_language: 'en',
        analysis_mode: 'demo_fallback',
        model_used: 'digital-twin-generator',
        fallback_reason: 'Simulated scenario generated inside Disaster Digital Twin.',
        analyzed_at: now,
      },
      createdAt: now,
      updatedAt: now,
      isDemoData: true,
      isSimulated: true,
      simulationId: sim.simulationId,
    };
    store.incidents.unshift(inc);
    sim.generatedIncidentIds.push(inc.id);
    generated.push(inc);
    broadcast({ type: 'incident:created', payload: inc });
  }

  saveStore();
  broadcast({ type: 'simulation:updated', payload: sim });
  res.json({ simulation: sim, generated });
});

app.patch('/api/simulation/status', requireAuth, requireRole('admin'), (req, res) => {
  const schema = z.object({ status: z.enum(['running', 'paused']) });
  const parsed = schema.safeParse(req.body);
  const store = getStore();
  if (!parsed.success || !store.simulationState) {
    res.status(400).json({ error: 'Unable to update simulation state.' });
    return;
  }
  store.simulationState.status = parsed.data.status;
  saveStore();
  broadcast({ type: 'simulation:updated', payload: store.simulationState });
  res.json({ simulation: store.simulationState });
});

app.post('/api/simulation/reset', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const store = getStore();
  const prevId = store.simulationState?.simulationId || 'none';
  store.incidents = store.incidents.filter((i) => !i.isSimulated);
  store.affectedZones = store.affectedZones.filter((z) => !z.isSimulated);
  store.simulationState = null;
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'SIMULATION_RESET',
    'simulation',
    prevId,
    'Cleared simulated incidents and zones from workspace.',
    'active',
    'reset'
  );
  saveStore();
  res.json({ ok: true });
});

// ---------- Feature 3: Resource Optimisation Engine ----------
app.get('/api/optimization/plans', requireAuth, (_req, res) => {
  res.json({ plans: getStore().optimizationPlans.slice(0, 6) });
});

app.post('/api/optimization/generate', requireAuth, requireRole('admin', 'ngo'), (req: AuthedRequest, res) => {
  const schema = z.object({
    strategy: z.enum(['balanced', 'priority_first', 'nearest_distance']).default('balanced'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid optimization strategy.' });
    return;
  }
  const store = getStore();
  const plan = generateOptimizationPlan(parsed.data.strategy, store.incidents, store.resources);
  store.optimizationPlans.unshift(plan);
  if (store.optimizationPlans.length > 6) store.optimizationPlans = store.optimizationPlans.slice(0, 6);
  saveStore();
  broadcast({ type: 'optimization:updated', payload: plan });
  res.status(201).json({ plan });
});

app.post(
  '/api/optimization/allocations/:planId/:allocId/decision',
  requireAuth,
  requireRole('admin'),
  (req: AuthedRequest, res) => {
    const schema = z.object({ decision: z.enum(['Approved', 'Rejected']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid decision.' });
      return;
    }
    const store = getStore();
    const plan = store.optimizationPlans.find((p) => p.planId === req.params.planId);
    const alloc = plan?.allocations.find((a) => a.id === req.params.allocId);
    if (!plan || !alloc) {
      res.status(404).json({ error: 'Optimization allocation not found.' });
      return;
    }
    if (alloc.status !== 'Proposed') {
      res.status(400).json({ error: `Allocation already ${alloc.status}.` });
      return;
    }
    const prev = alloc.status;
    alloc.status = parsed.data.decision;

    if (parsed.data.decision === 'Approved') {
      const incident = store.incidents.find((i) => i.id === alloc.incidentId);
      const resource = store.resources.find((r) => r.id === alloc.resourceId);
      if (incident && resource && resource.quantity >= alloc.quantityToAllocate) {
        const now = new Date().toISOString();
        const assignment: Assignment = {
          id: createId('ASN'),
          incidentId: incident.id,
          incidentTitle: incident.title,
          resourceId: resource.id,
          resourceName: resource.name,
          resourceCategory: resource.category,
          quantityAllocated: alloc.quantityToAllocate,
          assignedBy: req.auth!.sub,
          assignedByName: req.auth!.name,
          assignmentStatus: 'Confirmed',
          notes: `Approved from Optimisation Plan ${plan.planId} (${plan.strategy}).`,
          createdAt: now,
          updatedAt: now,
        };
        store.assignments.unshift(assignment);
        resource.quantity -= alloc.quantityToAllocate;
        resource.availabilityStatus =
          resource.quantity === 0 ? 'Deployed' : resource.quantity <= 2 ? 'Limited' : resource.availabilityStatus;
        resource.lastUpdated = now;
        if (incident.status !== 'In Progress' && incident.status !== 'Resolved') {
          incident.status = 'Assigned';
          incident.missionStatus = 'Assigned';
        }
        const responder = store.users.find((u) => u.role === 'responder' && u.active);
        if (responder && !incident.assignedResponderId) {
          incident.assignedResponderId = responder.id;
          incident.assignedResponderName = responder.name;
        }
        incident.updatedAt = now;
        appendHistory(
          incident.id,
          prev,
          'Assigned',
          'assignment',
          `Approved optimisation recommendation: ${resource.name} (${alloc.quantityToAllocate} ${resource.unit}).`,
          { id: req.auth!.sub, name: req.auth!.name }
        );
        broadcast({ type: 'assignment:created', payload: assignment });
        broadcast({ type: 'resource:updated', payload: resource });
        broadcast({ type: 'incident:updated', payload: incident });
      }
    }

    appendAudit(
      { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
      parsed.data.decision === 'Approved' ? 'OPTIMIZATION_APPROVED' : 'OPTIMIZATION_REJECTED',
      'optimization',
      alloc.id,
      `${parsed.data.decision} allocation of ${alloc.resourceName} to ${alloc.incidentId}.`,
      prev,
      alloc.status
    );
    saveStore();
    broadcast({ type: 'optimization:updated', payload: plan });
    res.json({ plan, allocation: alloc });
  }
);

// ---------- Feature 6: Responder Mission Control ----------
app.get('/api/missions', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const mineOnly = req.auth!.role === 'responder' && req.query.scope !== 'all';
  const assigned = store.incidents.filter((i) =>
    mineOnly
      ? i.assignedResponderId === req.auth!.sub || (!i.assignedResponderId && i.verificationStatus === 'Verified')
      : Boolean(i.assignedResponderId) || i.status === 'Assigned' || i.status === 'In Progress'
  );
  res.json({
    missions: assigned,
    messages: store.missionMessages.slice(0, 80),
    tracking: store.responderTracking,
  });
});

app.patch(
  '/api/missions/:incidentId/status',
  requireAuth,
  requireRole('responder', 'admin'),
  (req: AuthedRequest, res) => {
    const schema = z.object({
      missionStatus: z.enum([
        'Assigned',
        'Acknowledged',
        'En Route',
        'On Site',
        'Assistance Provided',
        'Completed',
      ]),
      note: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid mission status.' });
      return;
    }
    const store = getStore();
    const inc = store.incidents.find((i) => i.id === req.params.incidentId);
    if (!inc) {
      res.status(404).json({ error: 'Mission incident not found.' });
      return;
    }
    const prev = inc.missionStatus || inc.status;
    inc.missionStatus = parsed.data.missionStatus as MissionStatus;
    if (!inc.assignedResponderId && req.auth!.role === 'responder') {
      inc.assignedResponderId = req.auth!.sub;
      inc.assignedResponderName = req.auth!.name;
    }
    if (parsed.data.missionStatus === 'Completed') inc.status = 'Resolved';
    else if (['En Route', 'On Site', 'Assistance Provided'].includes(parsed.data.missionStatus)) {
      inc.status = 'In Progress';
    } else if (['Assigned', 'Acknowledged'].includes(parsed.data.missionStatus)) {
      inc.status = 'Assigned';
    }
    inc.updatedAt = new Date().toISOString();

    const tracker = store.responderTracking.find((t) => t.responderId === (inc.assignedResponderId || req.auth!.sub));
    if (tracker && tracker.consentGiven) {
      tracker.status =
        parsed.data.missionStatus === 'Completed'
          ? 'Available'
          : parsed.data.missionStatus === 'On Site' || parsed.data.missionStatus === 'Assistance Provided'
            ? 'On Site'
            : 'En Route';
      tracker.updatedAt = new Date().toISOString();
    }

    appendHistory(
      inc.id,
      prev,
      parsed.data.missionStatus,
      'mission_update',
      parsed.data.note || `Mission status updated to ${parsed.data.missionStatus}.`,
      { id: req.auth!.sub, name: req.auth!.name }
    );
    appendAudit(
      { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
      'MISSION_STATUS_UPDATED',
      'incident',
      inc.id,
      `Responder mission status updated.`,
      prev,
      parsed.data.missionStatus
    );
    saveStore();
    broadcast({ type: 'incident:updated', payload: inc });
    res.json({ incident: inc });
  }
);

app.post(
  '/api/missions/:incidentId/messages',
  requireAuth,
  requireRole('responder', 'admin'),
  (req: AuthedRequest, res) => {
    const schema = z.object({ message: z.string().trim().min(1).max(600) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }
    const store = getStore();
    const msg: MissionMessage = {
      id: createId('MSG'),
      incidentId: req.params.incidentId,
      senderId: req.auth!.sub,
      senderName: req.auth!.name,
      senderRole: req.auth!.role,
      message: parsed.data.message,
      timestamp: new Date().toISOString(),
    };
    store.missionMessages.unshift(msg);
    if (store.missionMessages.length > 200) store.missionMessages = store.missionMessages.slice(0, 200);
    saveStore();
    broadcast({ type: 'mission:message', payload: msg });
    res.status(201).json({ message: msg });
  }
);

app.patch('/api/missions/tracking/me', requireAuth, requireRole('responder', 'admin'), (req: AuthedRequest, res) => {
  const schema = z.object({ consentGiven: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid consent payload.' });
    return;
  }
  const store = getStore();
  let point = store.responderTracking.find((t) => t.responderId === req.auth!.sub);
  if (!point) {
    point = {
      responderId: req.auth!.sub,
      name: req.auth!.name,
      organization: 'Field Unit (Demo)',
      region: 'Central Hyderabad',
      lat: 17.402,
      lng: 78.495,
      status: 'Available',
      consentGiven: parsed.data.consentGiven,
      isSimulated: true,
      updatedAt: new Date().toISOString(),
    };
    store.responderTracking.push(point);
  } else {
    point.consentGiven = parsed.data.consentGiven;
    point.updatedAt = new Date().toISOString();
  }
  saveStore();
  res.json({ tracking: point });
});

// ---------- Feature 8: Predictive Analytics ----------
app.get('/api/analytics/predictive', requireAuth, (req, res) => {
  const horizonRaw = Number(req.query.horizonHours || req.query.horizon || 24);
  const horizon = horizonRaw >= 72 ? 72 : horizonRaw >= 48 ? 48 : 24;
  const store = getStore();
  res.json(buildPredictiveAnalytics(store.incidents, store.resources, horizon));
});

// ---------- Workflow: Rescue Team Contact, AI Rescue Alert Generator, Role Notifications & Volunteers ----------
app.get('/api/rescue-contact', requireAuth, (_req, res) => {
  res.json({ contact: getStore().rescueTeamContact });
});

app.patch('/api/rescue-contact', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(100).optional(),
    designation: z.string().trim().min(2).max(100).optional(),
    contactNumber: z.string().trim().min(5).max(32).optional(),
    email: z.string().trim().email().max(120).optional(),
    team: z.string().trim().min(2).max(120).optional(),
    region: z.string().trim().min(2).max(120).optional(),
    isActive: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter valid rescue team contact details.' });
    return;
  }
  const store = getStore();
  const prevContact = `${store.rescueTeamContact.name} · ${store.rescueTeamContact.contactNumber}`;
  Object.assign(store.rescueTeamContact, parsed.data, {
    updatedAt: new Date().toISOString(),
    updatedByName: req.auth!.name,
  });
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'RESCUE_CONTACT_UPDATED',
    'rescue_contact',
    store.rescueTeamContact.id,
    'Updated Rescue Team Command Contact details.',
    prevContact,
    `${store.rescueTeamContact.name} · ${store.rescueTeamContact.contactNumber}`
  );
  saveStore();
  broadcast({ type: 'rescue_contact:updated', payload: store.rescueTeamContact });
  res.json({ contact: store.rescueTeamContact });
});

app.post(
  '/api/incidents/:id/generate-alert',
  requireAuth,
  requireRole('responder', 'admin'),
  rateLimit({ windowMs: 60_000, max: 30, keyPrefix: 'rescue-alert' }),
  async (req: AuthedRequest, res) => {
    const store = getStore();
    const incident = store.incidents.find((i) => i.id === req.params.id);
    if (!incident) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    if (incident.verificationStatus !== 'Verified') {
      res.status(400).json({
        error: 'Rescue alerts can only be generated for administrator-approved incidents.',
      });
      return;
    }
    const senderUser = store.users.find((u) => u.id === req.auth!.sub);
    const alert = await generateRescueAlertMessage(
      incident,
      store.rescueTeamContact,
      {
        name: req.auth!.name,
        role: req.auth!.role,
        organization: senderUser?.organization,
      },
      Boolean(req.body?.preferDemoMode) || store.config.demoMode
    );
    res.json({ alert, contact: store.rescueTeamContact });
  }
);

app.post(
  '/api/incidents/:id/notifications',
  requireAuth,
  requireRole('responder', 'admin'),
  async (req: AuthedRequest, res) => {
    const schema = z.object({
      channel: z.enum(['sms', 'whatsapp', 'email', 'copy_fallback', 'manual_mark']),
      message: z.string().trim().min(10).max(4000),
      subject: z.string().trim().min(3).max(200).optional(),
      markTeamNotified: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Alert message is required (minimum 10 characters).' });
      return;
    }
    const store = getStore();
    const incident = store.incidents.find((i) => i.id === req.params.id);
    if (!incident) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    const contact = store.rescueTeamContact;
    const channel: AlertChannel = parsed.data.channel;
    const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
    const gmailTokenHeader = req.headers['x-gmail-access-token'];
    const gmailAccessToken =
      typeof gmailTokenHeader === 'string' ? gmailTokenHeader.trim() : '';
    const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim() || '';
    const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim() || '';
    const twilioFrom = process.env.TWILIO_FROM_NUMBER?.trim() || '';
    const smsConfigured = Boolean(twilioSid && twilioToken && twilioFrom);

    let deliveryStatus: AlertNotificationRecord['deliveryStatus'] = 'Prepared';
    let recipientContact = contact.contactNumber;
    let notice: string | null = null;
    let smsSentLive = false;
    let emailSentLive = false;
    let gmailAuthRequired = false;
    let gmailMessageId: string | undefined;

    if (channel === 'email') {
      recipientContact = contact.email;
      const cleanTo = contact.email.replace(/[\r\n]+/g, '').trim();
      const rawSubject =
        parsed.data.subject ||
        `[ReliefNet ${incident.priorityRecommendation}] Alert ${incident.id} — ${incident.category}`;
      const cleanSubject = rawSubject.replace(/[\r\n]+/g, ' ').trim();

      if (gmailAccessToken) {
        try {
          const encodedSubject = `=?UTF-8?B?${Buffer.from(cleanSubject, 'utf8').toString('base64')}?=`;
          const rawMime = [
            `To: ${cleanTo}`,
            `Subject: ${encodedSubject}`,
            'MIME-Version: 1.0',
            'Content-Type: text/plain; charset="UTF-8"',
            '',
            parsed.data.message,
          ].join('\r\n');
          const encodedRaw = Buffer.from(rawMime, 'utf8')
            .toString('base64')
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/g, '');

          const gmailRes = await fetch(
            'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${gmailAccessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ raw: encodedRaw }),
            }
          );

          if (gmailRes.status === 401) {
            deliveryStatus = 'Gmail Send Failed';
            gmailAuthRequired = true;
            notice =
              'Your Gmail session expired. Please click "Sign in with Google" to reconnect Gmail and send again.';
          } else if (!gmailRes.ok) {
            let errDetail = `HTTP ${gmailRes.status}`;
            try {
              const errBody = (await gmailRes.json()) as { error?: { message?: string } };
              if (errBody?.error?.message) errDetail = errBody.error.message;
            } catch {
              // Keep HTTP status fallback
            }
            deliveryStatus = 'Gmail Send Failed';
            notice = `Gmail could not send the alert (${errDetail}). Please verify Gmail permissions and try again.`;
          } else {
            const gmailData = (await gmailRes.json()) as { id?: string };
            gmailMessageId = gmailData.id;
            deliveryStatus = 'Sent via Gmail';
            emailSentLive = true;
            notice = `Rescue alert email sent through Gmail to ${cleanTo}.`;
          }
        } catch (err) {
          deliveryStatus = 'Gmail Send Failed';
          notice = `Failed to reach Gmail (${err instanceof Error ? err.message : 'network error'}). No email was sent.`;
        }
      } else if (smtpConfigured) {
        deliveryStatus = 'Notified';
      } else {
        deliveryStatus = 'Email Service Not Configured';
        gmailAuthRequired = true;
        notice =
          'Connect your Gmail account using "Sign in with Google" to send this alert email directly to ' +
          cleanTo +
          '.';
      }
    } else if (channel === 'sms') {
      recipientContact = contact.contactNumber;
      if (smsConfigured) {
        try {
          const rawDigits = contact.contactNumber.replace(/\D/g, '');
          const toNumber = contact.contactNumber.trim().startsWith('+')
            ? `+${rawDigits}`
            : rawDigits.length === 10
              ? `+91${rawDigits}`
              : `+${rawDigits}`;
          const form = new URLSearchParams({
            To: toNumber,
            From: twilioFrom,
            Body: parsed.data.message.slice(0, 1500),
          });
          const authHeader = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
          const twilioRes = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
            {
              method: 'POST',
              headers: {
                Authorization: `Basic ${authHeader}`,
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: form.toString(),
            }
          );
          if (!twilioRes.ok) {
            throw new Error(`SMS gateway responded with HTTP ${twilioRes.status}`);
          }
          deliveryStatus = 'SMS Sent';
          smsSentLive = true;
          notice = `SMS sent to ${contact.contactNumber} via configured SMS gateway.`;
        } catch (err) {
          console.warn(
            '[ReliefNet SMS] Gateway send failed, falling back to device SMS composer:',
            err instanceof Error ? err.message : 'Unknown error'
          );
          deliveryStatus = 'Opened in SMS';
          notice = `SMS gateway failed (${err instanceof Error ? err.message : 'error'}). Opened pre-filled SMS composer to ${contact.contactNumber} instead.`;
        }
      } else {
        deliveryStatus = 'Opened in SMS';
        notice = `SMS gateway is not configured on the server — opened your device SMS app pre-filled to ${contact.contactNumber} so you can tap Send.`;
      }
    } else if (channel === 'whatsapp') {
      deliveryStatus = 'Opened in WhatsApp';
    } else if (channel === 'copy_fallback') {
      deliveryStatus = 'Copied';
    } else if (channel === 'manual_mark') {
      deliveryStatus = 'Notified';
    }

    const now = new Date().toISOString();
    const record: AlertNotificationRecord = {
      id: createId('ALN'),
      incidentId: incident.id,
      recipientName: contact.name,
      recipientContact,
      channel,
      message: parsed.data.message,
      deliveryStatus,
      sentBy: req.auth!.sub,
      sentByName: req.auth!.name,
      createdAt: now,
    };
    store.alertNotifications.unshift(record);
    if (store.alertNotifications.length > 300) {
      store.alertNotifications = store.alertNotifications.slice(0, 300);
    }

    const shouldAdvanceStatus =
      Boolean(parsed.data.markTeamNotified) ||
      channel === 'manual_mark' ||
      smsSentLive ||
      emailSentLive;
    if (
      shouldAdvanceStatus &&
      !['In Progress', 'Assistance Provided', 'Resolved'].includes(incident.status)
    ) {
      const prevStatus = incident.status;
      incident.status = 'Rescue Team Notified';
      incident.rescueTeamNotifiedAt = now;
      if (!incident.assignedResponderId && req.auth!.role === 'responder') {
        incident.assignedResponderId = req.auth!.sub;
        incident.assignedResponderName = req.auth!.name;
      }
      incident.updatedAt = now;

      appendHistory(
        incident.id,
        prevStatus,
        'Rescue Team Notified',
        'rescue_alert',
        `Rescue team notified by ${req.auth!.name} via ${
          channel === 'manual_mark'
            ? 'verified coordinator notification'
            : channel === 'sms'
              ? `SMS (${recipientContact})`
              : channel === 'email'
                ? `Gmail (${recipientContact})`
                : channel
        }.`,
        { id: req.auth!.sub, name: req.auth!.name }
      );
      createAppNotification({
        targetRole: 'citizen',
        targetUserId: incident.reportedBy,
        incidentId: incident.id,
        title: 'Rescue Team Notified',
        message: `The rescue team has been notified regarding your request ${incident.id}.`,
        type: 'alert_sent',
      });
      createAppNotification({
        targetRole: 'admin',
        incidentId: incident.id,
        title: 'Rescue Alert Logged',
        message: `${req.auth!.name} notified the rescue team for ${incident.id} via ${channel === 'email' && emailSentLive ? 'GMAIL' : channel.toUpperCase()}.`,
        type: 'alert_sent',
      });
      broadcast({ type: 'incident:updated', payload: incident });
    }

    appendAudit(
      { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
      'RESCUE_ALERT_LOGGED',
      'alert_notification',
      record.id,
      `Logged ${channel} alert for ${incident.id} (${deliveryStatus}).`
    );

    saveStore();
    broadcast({ type: 'alert_notification:created', payload: record });
    res.status(201).json({
      record,
      incident,
      emailConfigured: smtpConfigured || Boolean(gmailAccessToken),
      emailSentLive,
      gmailAuthRequired,
      gmailMessageId,
      smsConfigured,
      smsSentLive,
      notice,
    });
  }
);

app.get(
  '/api/alert-notifications',
  requireAuth,
  requireRole('responder', 'admin'),
  (req, res) => {
    const store = getStore();
    const incidentId = typeof req.query.incidentId === 'string' ? req.query.incidentId : '';
    const items = incidentId
      ? store.alertNotifications.filter((n) => n.incidentId === incidentId)
      : store.alertNotifications.slice(0, 100);
    res.json({ notifications: items });
  }
);

app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const userId = req.auth!.sub;
  const role = req.auth!.role;
  const visible = store.appNotifications
    .filter((n) => {
      if (n.targetUserId) return n.targetUserId === userId;
      return n.targetRole === 'all' || n.targetRole === role;
    })
    .slice(0, 60);
  const unreadCount = visible.filter((n) => !n.readBy.includes(userId)).length;
  res.json({ notifications: visible, unreadCount });
});

app.patch('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const notif = store.appNotifications.find((n) => n.id === req.params.id);
  if (!notif) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }
  if (!notif.readBy.includes(req.auth!.sub)) {
    notif.readBy.push(req.auth!.sub);
    saveStore();
  }
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const userId = req.auth!.sub;
  const role = req.auth!.role;
  for (const n of store.appNotifications) {
    const isForUser = n.targetUserId
      ? n.targetUserId === userId
      : n.targetRole === 'all' || n.targetRole === role;
    if (isForUser && !n.readBy.includes(userId)) {
      n.readBy.push(userId);
    }
  }
  saveStore();
  res.json({ ok: true });
});

app.get('/api/volunteers', requireAuth, requireRole('ngo', 'admin', 'responder'), (_req, res) => {
  res.json({ volunteers: getStore().volunteers });
});

app.post('/api/volunteers', requireAuth, requireRole('ngo', 'admin'), (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(120),
    phone: z.string().trim().min(5).max(30),
    skills: z.string().trim().min(3).max(200),
    region: z.string().trim().min(2).max(100),
    status: z.enum(['Available', 'Deployed', 'On Standby']).default('Available'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required volunteer fields.' });
    return;
  }
  const store = getStore();
  const user = store.users.find((u) => u.id === req.auth!.sub);
  const volunteer: Volunteer = {
    id: createId('VOL'),
    ...parsed.data,
    organizationId: req.auth!.sub,
    organizationName: user?.organization || req.auth!.name,
    createdAt: new Date().toISOString(),
  };
  store.volunteers.unshift(volunteer);
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'VOLUNTEER_REGISTERED',
    'volunteer',
    volunteer.id,
    `Registered volunteer ${volunteer.name} (${volunteer.region}).`
  );
  saveStore();
  broadcast({ type: 'volunteer:created', payload: volunteer });
  res.status(201).json({ volunteer });
});

app.patch('/api/volunteers/:id', requireAuth, requireRole('ngo', 'admin'), (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().min(5).max(30).optional(),
    skills: z.string().trim().min(3).max(200).optional(),
    region: z.string().trim().min(2).max(100).optional(),
    status: z.enum(['Available', 'Deployed', 'On Standby']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid volunteer update.' });
    return;
  }
  const store = getStore();
  const volunteer = store.volunteers.find((v) => v.id === req.params.id);
  if (!volunteer) {
    res.status(404).json({ error: 'Volunteer not found.' });
    return;
  }
  Object.assign(volunteer, parsed.data);
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'VOLUNTEER_UPDATED',
    'volunteer',
    volunteer.id,
    `Updated volunteer ${volunteer.name} status to ${volunteer.status}.`
  );
  saveStore();
  broadcast({ type: 'volunteer:updated', payload: volunteer });
  res.json({ volunteer });
});

// ---------- Excel Database Folder System ----------
const excelRecordCreateSchema = z.object({
  problem: z.string().trim().min(3).max(240),
  category: z.string().trim().min(2).max(80).default('General Assistance'),
  disasterType: z.string().trim().min(2).max(60).default('Flood'),
  location: z.string().trim().min(2).max(200),
  region: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(80).default('Telangana'),
  scale: z.enum(['Minor', 'Moderate', 'Severe', 'Catastrophic']).default('Moderate'),
  peopleAffected: z.number().int().min(0).max(1_000_000).nullable().optional(),
  priority: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']).default('HIGH'),
  resolved: z.boolean().default(false),
  suppliesSent: z.string().trim().max(400).default('Pending dispatch'),
  assignedTeam: z.string().trim().max(140).default('Unassigned'),
  status: z.string().trim().min(2).max(80).default('Reported'),
  reporterContact: z.string().trim().max(160).default(''),
  notes: z.string().trim().max(800).default(''),
});

const excelRecordUpdateSchema = z.object({
  problem: z.string().trim().min(3).max(240).optional(),
  category: z.string().trim().min(2).max(80).optional(),
  disasterType: z.string().trim().min(2).max(60).optional(),
  location: z.string().trim().min(2).max(200).optional(),
  region: z.string().trim().min(2).max(100).optional(),
  state: z.string().trim().min(2).max(80).optional(),
  scale: z.enum(['Minor', 'Moderate', 'Severe', 'Catastrophic']).optional(),
  peopleAffected: z.number().int().min(0).max(1_000_000).nullable().optional(),
  priority: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']).optional(),
  resolved: z.boolean().optional(),
  suppliesSent: z.string().trim().max(400).optional(),
  assignedTeam: z.string().trim().max(140).optional(),
  status: z.string().trim().min(2).max(80).optional(),
  reporterContact: z.string().trim().max(160).optional(),
  notes: z.string().trim().max(800).optional(),
});

app.get('/api/database', requireAuth, requireRole('admin', 'responder', 'ngo'), (_req, res) => {
  const store = getStore();
  const { records } = ensureExcelRecords(store, false);
  const files = writeExcelFolder(store);
  const supplies = buildSupplyRows(store);
  const summary = computeSummaryStats(records);
  res.json({
    folderName: 'database',
    files,
    records,
    supplies,
    summary,
  });
});

app.post('/api/database/sync', requireAuth, requireRole('admin', 'responder', 'ngo'), (req: AuthedRequest, res) => {
  const store = getStore();
  const result = ensureExcelRecords(store, true);
  saveStore();
  const files = writeExcelFolder(store);
  const supplies = buildSupplyRows(store);
  const summary = computeSummaryStats(result.records);
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'EXCEL_DB_SYNCED',
    'database',
    'ReliefNet_Master_Database.xlsx',
    `Synced Excel database (${result.added} added, ${result.updated} updated).`
  );
  broadcast({
    type: 'excel_db:updated',
    payload: { count: result.records.length, updatedAt: new Date().toISOString() },
  });
  res.json({
    added: result.added,
    updated: result.updated,
    files,
    records: result.records,
    supplies,
    summary,
  });
});

app.post('/api/database/records', requireAuth, requireRole('admin', 'responder', 'ngo'), (req: AuthedRequest, res) => {
  const parsed = excelRecordCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete Problem, Location, and Region fields.' });
    return;
  }
  const store = getStore();
  ensureExcelRecords(store, false);
  const now = new Date().toISOString();
  const data = parsed.data;
  const record: ExcelDatabaseRecord = {
    id: createId('DB'),
    sourceIncidentId: null,
    problem: data.problem,
    category: data.category,
    disasterType: data.disasterType,
    location: data.location,
    region: data.region,
    state: data.state,
    scale: data.scale,
    peopleAffected: data.peopleAffected ?? null,
    priority: data.priority,
    resolved: data.resolved,
    suppliesSent: data.suppliesSent || 'Pending dispatch',
    assignedTeam: data.assignedTeam || 'Unassigned',
    status: data.resolved && data.status === 'Reported' ? 'Resolved' : data.status,
    reporterContact: data.reporterContact || 'Not provided',
    reportedDate: now,
    lastUpdated: now,
    notes: data.notes || '',
    createdBy: req.auth!.name,
  };
  store.excelRecords!.unshift(record);
  saveStore();
  const files = writeExcelFolder(store);
  const summary = computeSummaryStats(store.excelRecords!);
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'EXCEL_DB_RECORD_CREATED',
    'database',
    record.id,
    `Added Excel record ${record.id}: ${record.problem}.`
  );
  broadcast({
    type: 'excel_db:updated',
    payload: { count: store.excelRecords!.length, updatedAt: now },
  });
  res.status(201).json({ record, files, summary });
});

app.patch('/api/database/records/:id', requireAuth, requireRole('admin', 'responder', 'ngo'), (req: AuthedRequest, res) => {
  const parsed = excelRecordUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid record update values.' });
    return;
  }
  const store = getStore();
  ensureExcelRecords(store, false);
  const record = store.excelRecords!.find((r) => r.id === req.params.id);
  if (!record) {
    res.status(404).json({ error: 'Database record not found.' });
    return;
  }
  const updates = parsed.data;
  Object.assign(record, updates);
  if (typeof updates.resolved === 'boolean') {
    if (updates.resolved && !updates.status && record.status !== 'Resolved') {
      record.status = 'Resolved';
    } else if (!updates.resolved && !updates.status && record.status === 'Resolved') {
      record.status = 'In Progress';
    }
  }
  record.lastUpdated = new Date().toISOString();

  // Keep the linked live incident synchronized with active status edits from the Excel sheet
  const VALID_INCIDENT_STATUSES = new Set<IncidentStatus>([
    'Reported',
    'Under Verification',
    'Verified',
    'Assigned',
    'Rescue Team Notified',
    'In Progress',
    'Assistance Provided',
    'Resolved',
    'Rejected',
  ]);
  let syncedIncident: Incident | null = null;
  if (record.sourceIncidentId) {
    const inc = store.incidents.find((i) => i.id === record.sourceIncidentId);
    if (inc && VALID_INCIDENT_STATUSES.has(record.status as IncidentStatus)) {
      const nextStatus = record.status as IncidentStatus;
      const roleAllowed =
        req.auth!.role === 'admin' ||
        (req.auth!.role === 'responder' && nextStatus !== 'Rejected') ||
        (req.auth!.role === 'ngo' &&
          nextStatus !== 'Verified' &&
          nextStatus !== 'Rejected');
      if (roleAllowed && inc.status !== nextStatus) {
        const prevStatus = inc.status;
        inc.status = nextStatus;
        inc.updatedAt = record.lastUpdated;
        appendHistory(
          inc.id,
          prevStatus,
          nextStatus,
          'status_change',
          `Status synced from Excel Database (${record.id}) by ${req.auth!.name}.`,
          { id: req.auth!.sub, name: req.auth!.name }
        );
        syncedIncident = inc;
      }
    }
  }

  saveStore();
  const files = writeExcelFolder(store);
  const summary = computeSummaryStats(store.excelRecords!);
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'EXCEL_DB_RECORD_UPDATED',
    'database',
    record.id,
    `Updated Excel record ${record.id} (Resolved: ${record.resolved ? 'Yes' : 'No'}, Status: ${record.status}).`
  );
  if (syncedIncident) {
    suppressExcelAutoSync = true;
    try {
      broadcast({ type: 'incident:updated', payload: syncedIncident });
    } finally {
      suppressExcelAutoSync = false;
    }
  }
  broadcast({
    type: 'excel_db:updated',
    payload: { count: store.excelRecords!.length, updatedAt: record.lastUpdated },
  });
  res.json({ record, files, summary });
});

app.delete('/api/database/records/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const store = getStore();
  ensureExcelRecords(store, false);
  const idx = store.excelRecords!.findIndex((r) => r.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Database record not found.' });
    return;
  }
  const [removed] = store.excelRecords!.splice(idx, 1);
  saveStore();
  const files = writeExcelFolder(store);
  const summary = computeSummaryStats(store.excelRecords!);
  appendAudit(
    { id: req.auth!.sub, name: req.auth!.name, role: req.auth!.role },
    'EXCEL_DB_RECORD_DELETED',
    'database',
    removed.id,
    `Deleted Excel record ${removed.id}.`
  );
  broadcast({
    type: 'excel_db:updated',
    payload: { count: store.excelRecords!.length, updatedAt: new Date().toISOString() },
  });
  res.json({ ok: true, files, summary });
});

app.get('/api/database/download/:key', requireAuth, requireRole('admin', 'responder', 'ngo'), (req, res) => {
  const key = String(req.params.key || '').trim();
  const target = getExcelFilePath(key);
  if (!target) {
    res.status(404).json({ error: 'Excel file not found in database folder.' });
    return;
  }
  const store = getStore();
  writeExcelFolder(store);
  if (!fs.existsSync(target.filePath)) {
    res.status(404).json({ error: 'Generated Excel file is missing.' });
    return;
  }
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${target.fileName}"`);
  fs.createReadStream(target.filePath).pipe(res);
});

app.get('/api/database/csv/:sheet', requireAuth, requireRole('admin', 'responder', 'ngo'), (req, res) => {
  const sheet = req.params.sheet === 'supplies' ? 'supplies' : req.params.sheet === 'incidents' ? 'incidents' : null;
  if (!sheet) {
    res.status(404).json({ error: 'CSV sheet not found.' });
    return;
  }
  const store = getStore();
  const csv = buildCsvExport(store, sheet);
  const fileName = sheet === 'supplies' ? '02_Supplies_Sent.csv' : '01_Incident_Records.csv';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.send('\uFEFF' + csv);
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ---------- Vite Dev / Static Prod ----------
async function startServer() {
  const store = getStore(); // Initialize persistent demo store
  writeExcelFolder(store); // Ensure /database/ Excel folder is built and current

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(503).send('Application build not found.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[ReliefNet AI] Server listening on http://localhost:${PORT}`);
    console.log(`[ReliefNet AI] WebSocket endpoint ready at ws://localhost:${PORT}/ws`);
  });
}

startServer().catch((err) => {
  console.error('[ReliefNet AI] Failed to start server:', err);
  process.exit(1);
});
