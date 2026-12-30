import type {
  AIAnalysisResult,
  AICommandChatReply,
  AICommandSummary,
  AffectedZone,
  AlertChannel,
  AlertNotificationRecord,
  AnalyticsSummary,
  AppNotification,
  Assignment,
  AuditLog,
  ConflictFlag,
  DemoAccountInfo,
  DisasterAlert,
  DisasterType,
  DuplicateReport,
  EmergencyCategory,
  ExcelDatabaseRecord,
  ExcelFolderFile,
  ExcelSummaryStats,
  ExcelSupplyRow,
  GeneratedRescueAlert,
  Incident,
  IncidentCluster,
  IncidentHistoryEntry,
  IncidentStatus,
  MissionMessage,
  MissionStatus,
  OptimizationPlan,
  OptimizationStrategy,
  PredictiveAnalyticsResponse,
  PriorityLevel,
  ReliefCenter,
  RescueTeamContact,
  Resource,
  ResourceCategory,
  ResourceRecommendation,
  ResponderTrackingPoint,
  SimulationParams,
  SimulationState,
  SupportedLanguage,
  SystemConfig,
  UserPublic,
  UserRole,
  VerificationStatus,
  Volunteer,
} from '../types/domain';

// Session token lives strictly in JS memory (not localStorage/sessionStorage).
let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // Keep default status error
    }
    throw new ApiError(message, res.status);
  }
  return (await res.json()) as T;
}

export interface EnrichedDuplicate extends DuplicateReport {
  primaryIncident: Incident | null;
  matchedIncident: Incident | null;
}

export const api = {
  getPublicOverview: () =>
    request<{
      demoMode: boolean;
      aiLiveAvailable: boolean;
      counts: {
        totalReports: number;
        activeIncidents: number;
        resolvedIncidents: number;
        availableResources: number;
        reliefCenters: number;
      };
      zones: AffectedZone[];
      sampleMarkers: Array<{
        id: string;
        category: EmergencyCategory;
        priority: PriorityLevel;
        region: string;
        lat: number | null;
        lng: number | null;
        status: IncidentStatus;
      }>;
    }>('/api/public/overview'),

  getDemoAccounts: () => request<{ accounts: DemoAccountInfo[] }>('/api/auth/demo-accounts'),

  login: (email: string, password: string) =>
    request<{ token: string; user: UserPublic }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (payload: {
    name: string;
    email: string;
    password: string;
    role: Exclude<UserRole, 'admin'>;
    organization?: string;
    region?: string;
    preferredLanguage?: SupportedLanguage;
  }) =>
    request<{ token: string; user: UserPublic }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  me: () => request<{ user: UserPublic }>('/api/auth/me'),

  updateProfile: (payload: {
    name?: string;
    phone?: string;
    region?: string;
    organization?: string;
    preferredLanguage?: SupportedLanguage;
    alertsEnabled?: boolean;
  }) =>
    request<{ user: UserPublic }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/api/profile/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  getAlerts: () => request<{ alerts: DisasterAlert[] }>('/api/alerts'),

  createAlert: (payload: {
    title: string;
    region: string;
    severity: 'CRITICAL' | 'WARNING' | 'INFO';
    disasterType: DisasterType;
    message: string;
  }) =>
    request<{ alert: DisasterAlert }>('/api/alerts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMapLayers: () =>
    request<{
      incidents: Incident[];
      reliefCenters: ReliefCenter[];
      resources: Resource[];
      affectedZones: AffectedZone[];
      isDemoData: boolean;
    }>('/api/map/layers'),

  analyzeText: (payload: {
    text: string;
    locationText?: string | null;
    disasterType?: DisasterType;
    peopleAffected?: number | null;
    language?: SupportedLanguage;
    preferDemoMode?: boolean;
  }) =>
    request<{ analysis: AIAnalysisResult }>('/api/ai/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  transcribeAudio: (payload: {
    audioBase64: string;
    mimeType: string;
    language?: SupportedLanguage;
  }) =>
    request<{ transcript: string; mode: 'gemini_transcribe' }>('/api/ai/transcribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getIncidents: (params?: {
    category?: string;
    priority?: string;
    status?: string;
    search?: string;
    scope?: string;
    mine?: boolean;
  }) => {
    const q = new URLSearchParams();
    if (params?.category) q.set('category', params.category);
    if (params?.priority) q.set('priority', params.priority);
    if (params?.status) q.set('status', params.status);
    if (params?.search) q.set('search', params.search);
    if (params?.scope) q.set('scope', params.scope);
    if (params?.mine) q.set('mine', 'true');
    const suffix = q.toString() ? `?${q.toString()}` : '';
    return request<{ incidents: Incident[] }>(`/api/incidents${suffix}`);
  },

  getIncidentDetail: (id: string) =>
    request<{
      incident: Incident;
      history: IncidentHistoryEntry[];
      duplicates: DuplicateReport[];
      assignments: Assignment[];
      alertNotifications?: AlertNotificationRecord[];
    }>(`/api/incidents/${id}`),

  createIncident: (payload: {
    clientRequestId?: string;
    originalTimestamp?: string;
    title: string;
    description: string;
    disasterType: DisasterType;
    requestedCategory?: EmergencyCategory;
    locationText?: string | null;
    state?: string;
    district?: string;
    region?: string;
    latitude?: number | null;
    longitude?: number | null;
    peopleAffected?: number | null;
    language?: SupportedLanguage;
    contactNote?: string;
    reporterPhone?: string;
    photoDataUrl?: string | null;
    preferDemoMode?: boolean;
  }) =>
    request<{ incident: Incident; potentialDuplicates: DuplicateReport[]; deduplicated?: boolean }>(
      '/api/incidents',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  approveIncident: (
    id: string,
    payload?: {
      overrideCategory?: EmergencyCategory;
      overridePriority?: PriorityLevel;
      note?: string;
    }
  ) =>
    request<{ incident: Incident }>(`/api/incidents/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),

  rejectIncident: (id: string, reason: string) =>
    request<{ incident: Incident }>(`/api/incidents/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  updateIncident: (
    id: string,
    payload: Partial<{
      title: string;
      description: string;
      locationText: string | null;
      peopleAffected: number | null;
      contactNote: string;
      category: EmergencyCategory;
      priorityRecommendation: PriorityLevel;
    }>
  ) =>
    request<{ incident: Incident }>(`/api/incidents/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  verifyIncident: (
    id: string,
    payload: {
      verificationStatus: VerificationStatus;
      overrideCategory?: EmergencyCategory;
      overridePriority?: PriorityLevel;
      note?: string;
    }
  ) =>
    request<{ incident: Incident }>(`/api/incidents/${id}/verify`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateIncidentStatus: (id: string, status: IncidentStatus, note?: string) =>
    request<{ incident: Incident }>(`/api/incidents/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, note }),
    }),

  getDuplicates: () => request<{ duplicates: EnrichedDuplicate[] }>('/api/duplicates'),

  reviewDuplicate: (id: string, reviewStatus: 'Confirmed Duplicate' | 'Dismissed' | 'Pending Review') =>
    request<{ duplicate: DuplicateReport }>(`/api/duplicates/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ reviewStatus }),
    }),

  getResources: (params?: { category?: string; status?: string; search?: string }) => {
    const q = new URLSearchParams();
    if (params?.category) q.set('category', params.category);
    if (params?.status) q.set('status', params.status);
    if (params?.search) q.set('search', params.search);
    const suffix = q.toString() ? `?${q.toString()}` : '';
    return request<{ resources: Resource[] }>(`/api/resources${suffix}`);
  },

  createResource: (payload: {
    name: string;
    category: ResourceCategory;
    quantity: number;
    unit: string;
    locationText: string;
    region: string;
    latitude: number;
    longitude: number;
    organizationName?: string;
    availabilityStatus: Resource['availabilityStatus'];
    contactChannel?: string;
  }) =>
    request<{ resource: Resource }>('/api/resources', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateResource: (id: string, payload: Partial<Resource>) =>
    request<{ resource: Resource }>(`/api/resources/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteResource: (id: string) =>
    request<{ ok: boolean }>(`/api/resources/${id}`, { method: 'DELETE' }),

  getResourceRecommendations: (incidentId: string) =>
    request<{ incidentId: string; recommendations: ResourceRecommendation[] }>(
      `/api/resources/recommendations/${incidentId}`
    ),

  getAssignments: () => request<{ assignments: Assignment[] }>('/api/assignments'),

  createAssignment: (payload: {
    incidentId: string;
    resourceId: string;
    quantityAllocated: number;
    responderId?: string;
    notes?: string;
  }) =>
    request<{ assignment: Assignment; incident: Incident; resource: Resource }>('/api/assignments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAnalyticsSummary: () =>
    request<{ summary: AnalyticsSummary; isDemoData: boolean }>('/api/analytics/summary'),

  downloadAnalyticsCsv: async () => {
    const headers: Record<string, string> = {};
    if (memoryToken) headers.Authorization = `Bearer ${memoryToken}`;
    const res = await fetch('/api/analytics/export-csv', { headers });
    if (!res.ok) throw new Error('CSV export failed. Admin authorization required.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'reliefnet-incidents-demo.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  getAdminUsers: () => request<{ users: UserPublic[] }>('/api/admin/users'),

  updateAdminUser: (id: string, payload: { role?: UserRole; active?: boolean }) =>
    request<{ user: UserPublic }>(`/api/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getAuditLogs: () => request<{ logs: AuditLog[] }>('/api/admin/audit-logs'),

  getConfig: () => request<{ config: SystemConfig }>('/api/admin/config'),

  updateConfig: (payload: {
    demoMode?: boolean;
    duplicateSimilarityThreshold?: number;
    maxDistanceDuplicateKm?: number;
  }) =>
    request<{ config: SystemConfig }>('/api/admin/config', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  resetDemoData: () => request<{ ok: boolean }>('/api/admin/reset-demo', { method: 'POST' }),

  /* ---------- AI Command Centre ---------- */
  getIntelligenceSummary: () =>
    request<{ summary: AICommandSummary }>('/api/intelligence/summary'),

  askIntelligenceChat: (question: string) =>
    request<{ reply: AICommandChatReply }>('/api/intelligence/chat', {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  getIntelligenceClusters: () =>
    request<{ clusters: IncidentCluster[]; conflicts: ConflictFlag[] }>(
      '/api/intelligence/clusters'
    ),

  /* ---------- Disaster Digital Twin ---------- */
  getSimulation: () =>
    request<{
      simulation: SimulationState | null;
      regions: Array<{
        key: string;
        label: string;
        stateName: string;
        districtName: string;
        centerLat: number;
        centerLng: number;
      }>;
      simulatedIncidents: Incident[];
    }>('/api/simulation'),

  startSimulation: (params: SimulationParams) =>
    request<{ simulation: SimulationState; simulatedIncidents: Incident[] }>(
      '/api/simulation/start',
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    ),

  stepSimulation: () =>
    request<{ simulation: SimulationState; simulatedIncidents: Incident[] }>(
      '/api/simulation/step',
      { method: 'POST' }
    ),

  updateSimulationStatus: (status: 'running' | 'paused') =>
    request<{ simulation: SimulationState }>('/api/simulation/status', {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  resetSimulation: () => request<{ ok: boolean }>('/api/simulation/reset', { method: 'POST' }),

  /* ---------- AI Resource Optimisation ---------- */
  getOptimizationPlans: () =>
    request<{ plans: OptimizationPlan[] }>('/api/optimization/plans'),

  generateOptimizationPlan: (strategy: OptimizationStrategy) =>
    request<{ plan: OptimizationPlan }>('/api/optimization/generate', {
      method: 'POST',
      body: JSON.stringify({ strategy }),
    }),

  decideOptimizationAllocation: (
    planId: string,
    allocId: string,
    decision: 'Approved' | 'Rejected'
  ) =>
    request<{ plan: OptimizationPlan; assignment?: Assignment }>(
      `/api/optimization/allocations/${planId}/${allocId}/decision`,
      {
        method: 'POST',
        body: JSON.stringify({ decision }),
      }
    ),

  /* ---------- Responder Mission Control ---------- */
  getMissions: () =>
    request<{
      missions: Incident[];
      messages: MissionMessage[];
      tracking: ResponderTrackingPoint[];
      responders: UserPublic[];
    }>('/api/missions'),

  updateMissionStatus: (incidentId: string, missionStatus: MissionStatus, note?: string) =>
    request<{ incident: Incident }>(`/api/missions/${incidentId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ missionStatus, note }),
    }),

  sendMissionMessage: (incidentId: string, message: string) =>
    request<{ message: MissionMessage }>(`/api/missions/${incidentId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),

  updateMyTracking: (payload: {
    consentGiven: boolean;
    status?: ResponderTrackingPoint['status'];
    lat?: number;
    lng?: number;
  }) =>
    request<{ tracking: ResponderTrackingPoint }>('/api/missions/tracking/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  /* ---------- Predictive Analytics ---------- */
  getPredictiveAnalytics: (horizonHours: 24 | 48 | 72 = 24) =>
    request<PredictiveAnalyticsResponse>(`/api/analytics/predictive?horizon=${horizonHours}`),

  /* ---------- Rescue Team Contact & AI Rescue Alerts ---------- */
  getRescueContact: () => request<{ contact: RescueTeamContact }>('/api/rescue-contact'),

  updateRescueContact: (
    payload: Partial<
      Pick<
        RescueTeamContact,
        'name' | 'designation' | 'contactNumber' | 'email' | 'team' | 'region' | 'isActive'
      >
    >
  ) =>
    request<{ contact: RescueTeamContact }>('/api/rescue-contact', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  generateRescueAlert: (incidentId: string, preferDemoMode?: boolean) =>
    request<{ alert: GeneratedRescueAlert; contact: RescueTeamContact }>(
      `/api/incidents/${incidentId}/generate-alert`,
      {
        method: 'POST',
        body: JSON.stringify({ preferDemoMode }),
      }
    ),

  logAlertNotification: (
    incidentId: string,
    payload: {
      channel: AlertChannel;
      message: string;
      subject?: string;
      markTeamNotified?: boolean;
    },
    gmailAccessToken?: string | null
  ) =>
    request<{
      record: AlertNotificationRecord;
      incident: Incident;
      emailConfigured: boolean;
      emailSentLive?: boolean;
      gmailAuthRequired?: boolean;
      gmailMessageId?: string;
      smsConfigured?: boolean;
      smsSentLive?: boolean;
      notice: string | null;
    }>(`/api/incidents/${incidentId}/notifications`, {
      method: 'POST',
      headers: gmailAccessToken ? { 'X-Gmail-Access-Token': gmailAccessToken } : undefined,
      body: JSON.stringify(payload),
    }),

  getAlertNotifications: (incidentId?: string) =>
    request<{ notifications: AlertNotificationRecord[] }>(
      `/api/alert-notifications${incidentId ? `?incidentId=${encodeURIComponent(incidentId)}` : ''}`
    ),

  /* ---------- Role-Specific Notifications ---------- */
  getNotifications: () =>
    request<{ notifications: AppNotification[]; unreadCount: number }>('/api/notifications'),

  markNotificationRead: (id: string) =>
    request<{ ok: boolean }>(`/api/notifications/${id}/read`, { method: 'PATCH' }),

  markAllNotificationsRead: () =>
    request<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),

  /* ---------- NGO Volunteers & Relief Activity Status ---------- */
  getVolunteers: () => request<{ volunteers: Volunteer[] }>('/api/volunteers'),

  createVolunteer: (payload: {
    name: string;
    email: string;
    phone: string;
    skills: string;
    region: string;
    status: Volunteer['status'];
  }) =>
    request<{ volunteer: Volunteer }>('/api/volunteers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateVolunteer: (id: string, payload: Partial<Omit<Volunteer, 'id' | 'createdAt'>>) =>
    request<{ volunteer: Volunteer }>(`/api/volunteers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateAssignmentStatus: (
    id: string,
    assignmentStatus: Assignment['assignmentStatus'],
    notes?: string
  ) =>
    request<{ assignment: Assignment }>(`/api/assignments/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ assignmentStatus, notes }),
    }),

  /* ---------- Excel Database Folder System ---------- */
  getExcelDatabase: () =>
    request<{
      folderName: string;
      files: ExcelFolderFile[];
      records: ExcelDatabaseRecord[];
      supplies: ExcelSupplyRow[];
      summary: ExcelSummaryStats;
    }>('/api/database'),

  syncExcelDatabase: () =>
    request<{
      added: number;
      updated: number;
      files: ExcelFolderFile[];
      records: ExcelDatabaseRecord[];
      supplies: ExcelSupplyRow[];
      summary: ExcelSummaryStats;
    }>('/api/database/sync', { method: 'POST' }),

  createExcelRecord: (payload: {
    problem: string;
    category: string;
    disasterType: string;
    location: string;
    region: string;
    state: string;
    scale: ExcelDatabaseRecord['scale'];
    peopleAffected: number | null;
    priority: ExcelDatabaseRecord['priority'];
    resolved: boolean;
    suppliesSent: string;
    assignedTeam: string;
    status: string;
    reporterContact: string;
    notes: string;
  }) =>
    request<{
      record: ExcelDatabaseRecord;
      files: ExcelFolderFile[];
      summary: ExcelSummaryStats;
    }>('/api/database/records', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateExcelRecord: (id: string, payload: Partial<Omit<ExcelDatabaseRecord, 'id' | 'sourceIncidentId' | 'reportedDate' | 'createdBy'>>) =>
    request<{
      record: ExcelDatabaseRecord;
      files: ExcelFolderFile[];
      summary: ExcelSummaryStats;
    }>(`/api/database/records/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteExcelRecord: (id: string) =>
    request<{ ok: boolean; files: ExcelFolderFile[]; summary: ExcelSummaryStats }>(
      `/api/database/records/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  downloadExcelFile: async (key: ExcelFolderFile['key'], fileName: string) => {
    const headers: Record<string, string> = {};
    if (memoryToken) headers.Authorization = `Bearer ${memoryToken}`;
    const res = await fetch(`/api/database/download/${encodeURIComponent(key)}`, { headers });
    if (!res.ok) {
      let message = `Download failed (${res.status})`;
      try {
        const data = (await res.json()) as { error?: string };
        if (data.error) message = data.error;
      } catch {
        // Keep status message
      }
      throw new ApiError(message, res.status);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  downloadExcelCsv: async (sheet: 'incidents' | 'supplies') => {
    const headers: Record<string, string> = {};
    if (memoryToken) headers.Authorization = `Bearer ${memoryToken}`;
    const res = await fetch(`/api/database/csv/${sheet}`, { headers });
    if (!res.ok) {
      throw new ApiError(`CSV export failed (${res.status})`, res.status);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sheet === 'supplies' ? '02_Supplies_Sent.csv' : '01_Incident_Records.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
