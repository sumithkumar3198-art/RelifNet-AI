export type UserRole = 'citizen' | 'responder' | 'ngo' | 'admin';

export type EmergencyCategory =
  | 'Medical Assistance'
  | 'Food and Water'
  | 'Rescue Assistance'
  | 'Shelter'
  | 'Transportation'
  | 'Infrastructure Damage'
  | 'General Assistance';

export type DisasterType =
  | 'Flood'
  | 'Cyclone'
  | 'Earthquake'
  | 'Landslide'
  | 'Wildfire'
  | 'Other';

export type PriorityLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export type IncidentStatus =
  | 'Reported'
  | 'Under Verification'
  | 'Verified'
  | 'Assigned'
  | 'Rescue Team Notified'
  | 'In Progress'
  | 'Assistance Provided'
  | 'Resolved'
  | 'Rejected';

export type MissionStatus =
  | 'Assigned'
  | 'Acknowledged'
  | 'En Route'
  | 'On Site'
  | 'Assistance Provided'
  | 'Completed';

export type VerificationStatus = 'Pending' | 'Verified' | 'Flagged' | 'Rejected';

export type ResourceCategory =
  | 'Medical Teams'
  | 'Food Supplies'
  | 'Drinking Water'
  | 'Rescue Teams'
  | 'Temporary Shelters'
  | 'Transportation'
  | 'Essential Supplies';

export type AvailabilityStatus = 'Available' | 'Limited' | 'Deployed' | 'Offline';

export type SupportedLanguage = 'en' | 'hi' | 'te';

export interface UserPublic {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  organization: string;
  phone: string;
  region: string;
  preferredLanguage: SupportedLanguage;
  alertsEnabled: boolean;
  active: boolean;
  createdAt: string;
}

export interface AIAnalysisResult {
  category: EmergencyCategory;
  additional_needs: string[];
  priority_recommendation: PriorityLevel;
  priority_reasoning: string;
  location: string | null;
  people_affected: number | null;
  key_details: string[];
  missing_information: string[];
  confidence: number;
  uncertainty_note: string | null;
  requires_human_verification: boolean;
  detected_language: SupportedLanguage | 'mixed';
  analysis_mode: 'gemini_live' | 'demo_fallback';
  model_used: string;
  fallback_reason: string | null;
  analyzed_at: string;
}

export interface Incident {
  id: string;
  clientRequestId?: string | null;
  title: string;
  description: string;
  disasterType: DisasterType;
  category: EmergencyCategory;
  priorityRecommendation: PriorityLevel;
  priorityReasoning: string;
  locationText: string | null;
  state?: string;
  district?: string;
  region: string;
  latitude: number | null;
  longitude: number | null;
  peopleAffected: number | null;
  language: SupportedLanguage;
  status: IncidentStatus;
  missionStatus?: MissionStatus | null;
  verificationStatus: VerificationStatus;
  reportedBy: string;
  reporterName: string;
  reporterPhone?: string;
  photoDataUrl?: string | null;
  reviewedByAdminId?: string | null;
  reviewedByAdminName?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
  rescueTeamNotifiedAt?: string | null;
  assignedResponderId: string | null;
  assignedResponderName: string | null;
  contactNote: string;
  aiAnalysis: AIAnalysisResult;
  createdAt: string;
  updatedAt: string;
  isDemoData: boolean;
  isSimulated?: boolean;
  simulationId?: string | null;
}

export interface Resource {
  id: string;
  name: string;
  category: ResourceCategory;
  quantity: number;
  unit: string;
  locationText: string;
  state?: string;
  district?: string;
  region: string;
  latitude: number;
  longitude: number;
  organizationId: string;
  organizationName: string;
  availabilityStatus: AvailabilityStatus;
  contactChannel: string;
  lastUpdated: string;
}

export interface Assignment {
  id: string;
  incidentId: string;
  incidentTitle: string;
  resourceId: string;
  resourceName: string;
  resourceCategory: ResourceCategory;
  quantityAllocated: number;
  assignedBy: string;
  assignedByName: string;
  assignmentStatus: 'Confirmed' | 'En Route' | 'On Site' | 'Completed' | 'Cancelled';
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface IncidentHistoryEntry {
  id: string;
  incidentId: string;
  previousStatus: string;
  newStatus: string;
  actionType:
    | 'created'
    | 'status_change'
    | 'verification'
    | 'approval'
    | 'rejection'
    | 'assignment'
    | 'rescue_alert'
    | 'ai_reanalysis'
    | 'note'
    | 'mission_update';
  note: string;
  updatedBy: string;
  updatedByName: string;
  timestamp: string;
}

export interface DuplicateReport {
  id: string;
  incidentId: string;
  potentialDuplicateId: string;
  similarityScore: number;
  textSimilarity: number;
  distanceKm: number | null;
  timeDeltaMinutes: number;
  categoryMatch: boolean;
  sharedTerms: string[];
  reason: string;
  reviewStatus: 'Pending Review' | 'Confirmed Duplicate' | 'Dismissed';
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface ConflictFlag {
  id: string;
  incidentAId: string;
  incidentBId: string;
  conflictType: 'Severity Mismatch' | 'People Count Variance' | 'Category Disagreement';
  summary: string;
  details: string;
  reviewStatus: 'Pending Review' | 'Resolved' | 'Dismissed';
  createdAt: string;
}

export interface IncidentCluster {
  clusterId: string;
  label: string;
  region: string;
  state: string;
  dominantCategory: EmergencyCategory;
  incidentIds: string[];
  count: number;
  centerLat: number | null;
  centerLng: number | null;
  criticalCount: number;
}

export interface ReliefCenter {
  id: string;
  name: string;
  type: 'Relief Camp' | 'Emergency Hospital' | 'Supply Depot' | 'Command Post';
  state?: string;
  district?: string;
  region: string;
  latitude: number;
  longitude: number;
  capacity: number;
  occupancy: number;
  status: 'Operational' | 'Near Capacity' | 'Standby';
  contact: string;
}

export interface AffectedZone {
  id: string;
  name: string;
  disasterType: DisasterType;
  severity: 'High' | 'Moderate' | 'Watch';
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  advisory: string;
  isSimulated?: boolean;
}

export interface DisasterAlert {
  id: string;
  title: string;
  region: string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  disasterType: DisasterType;
  message: string;
  issuedBy: string;
  issuedAt: string;
  active: boolean;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  previousState?: string | null;
  updatedState?: string | null;
  timestamp: string;
}

export interface ResourceRecommendation {
  resource: Resource;
  matchScore: number;
  distanceKm: number | null;
  categoryAligned: boolean;
  reason: string;
}

export interface SystemConfig {
  demoMode: boolean;
  duplicateSimilarityThreshold: number;
  maxDistanceDuplicateKm: number;
  aiLiveAvailable: boolean;
  aiModel: string;
  voiceServiceConfigured: boolean;
}

export interface AnalyticsSummary {
  totals: {
    totalReports: number;
    verifiedIncidents: number;
    pendingVerification: number;
    activeIncidents: number;
    resolvedIncidents: number;
    availableResources: number;
    totalResourceUnits: number;
    pendingDuplicates: number;
  };
  byCategory: Array<{ category: string; count: number }>;
  overTime: Array<{ label: string; reported: number; resolved: number; active: number }>;
  byPriority: Array<{ priority: PriorityLevel; count: number }>;
  resourcesByCategory: Array<{
    category: string;
    available: number;
    limited: number;
    deployed: number;
  }>;
  byStatus: Array<{ status: IncidentStatus; count: number }>;
  byRegion: Array<{ region: string; count: number; resolved: number }>;
}

export interface DemoAccountInfo {
  role: UserRole;
  label: string;
  name: string;
  email: string;
  demoPasscode: string;
  organization: string;
  description: string;
}

/* ---------- AI Command Centre ---------- */
export interface ResourceShortage {
  category: ResourceCategory;
  demandUnits: number;
  availableUnits: number;
  deficitUnits: number;
  affectedRegions: string[];
  severity: 'CRITICAL' | 'WARNING' | 'NOMINAL';
}

export interface AICommandSummary {
  generatedAt: string;
  mode: 'gemini_live' | 'grounded_local';
  executiveSummary: string;
  emergingPatterns: string[];
  shortages: ResourceShortage[];
  pendingVerificationCount: number;
  recommendedActions: string[];
  metricsSnapshot: {
    totalIncidents: number;
    activeIncidents: number;
    criticalActive: number;
    verifiedIncidents: number;
    pendingDuplicates: number;
  };
}

export interface AICommandChatReply {
  answer: string;
  mode: 'gemini_live' | 'grounded_local';
  groundedFacts: string[];
  caveat: string;
  answeredAt: string;
}

/* ---------- Disaster Digital Twin ---------- */
export interface SimulationParams {
  regionKey: string;
  disasterType: Exclude<DisasterType, 'Wildfire' | 'Other'>;
  severityLevel: number; // 1 - 5
  populationExposure: number; // thousands
  durationHours: number; // 6 - 72
  incidentCount: number; // 3 - 10
}

export interface SimulationInfraImpact {
  name: string;
  type: 'Hospital' | 'Bridge' | 'Power Substation' | 'School Shelter' | 'Arterial Road';
  estimatedStatus: 'At Risk' | 'Disrupted' | 'Monitoring';
  note: string;
}

export interface SimulationState {
  simulationId: string;
  status: 'idle' | 'running' | 'paused' | 'completed';
  step: number;
  maxSteps: number;
  params: SimulationParams;
  regionLabel: string;
  stateName: string;
  districtName: string;
  centerLat: number;
  centerLng: number;
  affectedZones: AffectedZone[];
  generatedIncidentIds: string[];
  resourceDemand: Array<{ category: ResourceCategory; estimatedUnits: number }>;
  infrastructureImpacts: SimulationInfraImpact[];
  trendSeries: Array<{ hour: string; cumulativeIncidents: number; estimatedDemand: number }>;
  startedAt: string;
  disclaimer: string;
}

/* ---------- AI Resource Optimisation Engine ---------- */
export type OptimizationStrategy = 'balanced' | 'priority_first' | 'nearest_distance';

export interface OptimizationAllocation {
  id: string;
  incidentId: string;
  incidentTitle: string;
  incidentRegion: string;
  incidentPriority: PriorityLevel;
  resourceId: string;
  resourceName: string;
  resourceCategory: ResourceCategory;
  quantityToAllocate: number;
  unit: string;
  distanceKm: number | null;
  objectiveScore: number;
  explanation: string;
  status: 'Proposed' | 'Approved' | 'Rejected';
}

export interface OptimizationPlan {
  planId: string;
  strategy: OptimizationStrategy;
  generatedAt: string;
  totalAllocations: number;
  coveragePercent: number;
  averageDistanceKm: number | null;
  shortages: ResourceShortage[];
  allocations: OptimizationAllocation[];
  explanation: string;
}

/* ---------- Responder Mission Control ---------- */
export interface MissionMessage {
  id: string;
  incidentId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  message: string;
  timestamp: string;
}

export interface ResponderTrackingPoint {
  responderId: string;
  name: string;
  organization: string;
  region: string;
  lat: number;
  lng: number;
  status: 'Available' | 'En Route' | 'On Site' | 'Off Duty';
  consentGiven: boolean;
  isSimulated: boolean;
  updatedAt: string;
}

/* ---------- Predictive Analytics ---------- */
export interface PredictiveForecastPoint {
  label: string;
  historicalIncidents: number | null;
  predictedIncidents: number | null;
  lowerBound: number | null;
  upperBound: number | null;
  demandUnits: number;
}

export interface PredictiveAnalyticsResponse {
  horizonHours: number;
  modelMethod: string;
  generatedAt: string;
  disclaimer: string;
  series: PredictiveForecastPoint[];
  regionalRisk: Array<{
    region: string;
    state: string;
    historicalCount: number;
    projectedCount: number;
    uncertaintyRange: string;
  }>;
  shortageProjections: ResourceShortage[];
}

/* ---------- Workflow: Rescue Team Contact, Alert Notifications, Role Notifications & NGO Volunteers ---------- */
export interface RescueTeamContact {
  id: string;
  name: string;
  designation: string;
  contactNumber: string;
  email: string;
  team: string;
  region: string;
  isActive: boolean;
  updatedAt: string;
  updatedByName: string;
}

export type AlertChannel = 'sms' | 'whatsapp' | 'email' | 'copy_fallback' | 'manual_mark';

export interface AlertNotificationRecord {
  id: string;
  incidentId: string;
  recipientName: string;
  recipientContact: string;
  channel: AlertChannel;
  message: string;
  deliveryStatus:
    | 'Prepared'
    | 'Copied'
    | 'Opened in SMS'
    | 'SMS Sent'
    | 'Opened in WhatsApp'
    | 'Sent via Gmail'
    | 'Gmail Send Failed'
    | 'Notified'
    | 'Email Service Not Configured';
  sentBy: string;
  sentByName: string;
  createdAt: string;
}

export interface GeneratedRescueAlert {
  incidentId: string;
  priority: PriorityLevel;
  message: string;
  mode: 'gemini_live' | 'template_fallback';
  generatedAt: string;
}

export interface AppNotification {
  id: string;
  targetRole: UserRole | 'all';
  targetUserId: string | null;
  incidentId: string | null;
  title: string;
  message: string;
  type:
    | 'submitted'
    | 'approved'
    | 'rejected'
    | 'assigned'
    | 'alert_sent'
    | 'status_update'
    | 'resolved'
    | 'ngo_update';
  readBy: string[];
  createdAt: string;
}

export interface Volunteer {
  id: string;
  name: string;
  email: string;
  phone: string;
  skills: string;
  region: string;
  organizationId: string;
  organizationName: string;
  status: 'Available' | 'Deployed' | 'On Standby';
  createdAt: string;
}

export type ExcelDatabaseScale = 'Minor' | 'Moderate' | 'Severe' | 'Catastrophic';

export interface ExcelDatabaseRecord {
  id: string;
  sourceIncidentId: string | null;
  problem: string;
  category: EmergencyCategory | string;
  disasterType: DisasterType | string;
  location: string;
  region: string;
  state: string;
  scale: ExcelDatabaseScale;
  peopleAffected: number | null;
  priority: PriorityLevel;
  resolved: boolean;
  suppliesSent: string;
  assignedTeam: string;
  status: string;
  reporterContact: string;
  reportedDate: string;
  lastUpdated: string;
  notes: string;
  createdBy: string;
}

export interface ExcelSupplyRow {
  supplyId: string;
  itemName: string;
  category: string;
  quantity: number;
  unit: string;
  location: string;
  region: string;
  organization: string;
  linkedIncidentId: string;
  dispatchStatus: string;
  lastUpdated: string;
}

export interface ExcelSummaryStats {
  totalRecords: number;
  resolvedCount: number;
  unresolvedCount: number;
  resolutionRatePct: number;
  criticalCount: number;
  highCount: number;
  totalPeopleAffected: number;
  withSuppliesCount: number;
  byScale: Record<ExcelDatabaseScale, number>;
  byCategory: Array<{ category: string; total: number; resolved: number; unresolved: number }>;
  byRegion: Array<{ region: string; total: number; resolved: number; unresolved: number }>;
}

export interface ExcelFolderFile {
  key: 'master' | 'incidents' | 'supplies' | 'summary';
  fileName: string;
  label: string;
  description: string;
  format: 'xlsx';
  sizeBytes: number;
  updatedAt: string;
  rowCount: number;
}

export type WSMessage =
  | { type: 'connected'; clientCount: number; timestamp: string }
  | { type: 'incident:created'; payload: Incident }
  | { type: 'incident:updated'; payload: Incident }
  | { type: 'resource:created'; payload: Resource }
  | { type: 'resource:updated'; payload: Resource }
  | { type: 'resource:deleted'; payload: { id: string } }
  | { type: 'assignment:created'; payload: Assignment }
  | { type: 'assignment:updated'; payload: Assignment }
  | { type: 'duplicate:created'; payload: DuplicateReport }
  | { type: 'duplicate:updated'; payload: DuplicateReport }
  | { type: 'alert:created'; payload: DisasterAlert }
  | { type: 'audit:created'; payload: AuditLog }
  | { type: 'config:updated'; payload: SystemConfig }
  | { type: 'simulation:updated'; payload: SimulationState }
  | { type: 'mission:message'; payload: MissionMessage }
  | { type: 'optimization:updated'; payload: OptimizationPlan }
  | { type: 'notification:created'; payload: AppNotification }
  | { type: 'rescue_contact:updated'; payload: RescueTeamContact }
  | { type: 'alert_notification:created'; payload: AlertNotificationRecord }
  | { type: 'volunteer:created'; payload: Volunteer }
  | { type: 'volunteer:updated'; payload: Volunteer }
  | { type: 'excel_db:updated'; payload: { count: number; updatedAt: string } };
