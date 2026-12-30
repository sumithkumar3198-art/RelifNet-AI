import fs from 'fs';
import path from 'path';
import type {
  AffectedZone,
  AlertNotificationRecord,
  AppNotification,
  Assignment,
  AuditLog,
  DemoAccountInfo,
  DisasterAlert,
  DuplicateReport,
  ExcelDatabaseRecord,
  Incident,
  IncidentHistoryEntry,
  MissionMessage,
  OptimizationPlan,
  ReliefCenter,
  RescueTeamContact,
  Resource,
  ResponderTrackingPoint,
  SimulationState,
  SystemConfig,
  UserPublic,
  UserRole,
  Volunteer,
} from '../src/types/domain.ts';
import { hashPassword } from './security.ts';
import { analyzeLocally, detectDuplicatesForIncident, isGeminiLiveAvailable } from './ai.ts';

export interface StoredUser extends UserPublic {
  passwordHash: string;
}

export interface DataStore {
  users: StoredUser[];
  incidents: Incident[];
  resources: Resource[];
  assignments: Assignment[];
  incidentHistory: IncidentHistoryEntry[];
  duplicateReports: DuplicateReport[];
  reliefCenters: ReliefCenter[];
  affectedZones: AffectedZone[];
  disasterAlerts: DisasterAlert[];
  auditLogs: AuditLog[];
  missionMessages: MissionMessage[];
  responderTracking: ResponderTrackingPoint[];
  simulationState: SimulationState | null;
  optimizationPlans: OptimizationPlan[];
  rescueTeamContact: RescueTeamContact;
  alertNotifications: AlertNotificationRecord[];
  appNotifications: AppNotification[];
  volunteers: Volunteer[];
  excelRecords?: ExcelDatabaseRecord[];
  config: SystemConfig;
}

export function createDefaultRescueTeamContact(): RescueTeamContact {
  return {
    id: 'RTC-01',
    name: 'Rescue Operations Head',
    designation: 'Rescue Team Coordinator',
    contactNumber: '9014675584',
    email: '25eg105p17@anurag.edu.in',
    team: 'ReliefNet Emergency Response Team',
    region: 'Hyderabad Demonstration Zone',
    isActive: true,
    updatedAt: new Date().toISOString(),
    updatedByName: 'System Default (Demo)',
  };
}

function createDefaultVolunteers(): Volunteer[] {
  return [
    {
      id: 'VOL-01',
      name: 'Priya Sharma (Demo)',
      email: 'priya.vol@reliefnet.demo',
      phone: '+91-90000-00201',
      skills: 'First aid, water distribution, triage intake',
      region: 'Central Hyderabad',
      organizationId: 'USR-103',
      organizationName: 'SevaBridge Humanitarian Trust (Demo)',
      status: 'Available',
      createdAt: minsAgo(420),
    },
    {
      id: 'VOL-02',
      name: 'Arjun Nair (Demo)',
      email: 'arjun.vol@reliefnet.demo',
      phone: '+91-90000-00202',
      skills: 'Shelter logistics, multilingual translation (HI/TE)',
      region: 'LB Nagar Zone',
      organizationId: 'USR-103',
      organizationName: 'SevaBridge Humanitarian Trust (Demo)',
      status: 'Deployed',
      createdAt: minsAgo(360),
    },
  ];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'reliefnet-store.json');

// Fictional demonstration-only accounts for SIH live walkthrough
export const DEMO_PASSCODE = 'ReliefDemo@2026';

export const DEMO_ACCOUNTS_PUBLIC: DemoAccountInfo[] = [
  {
    role: 'citizen',
    label: 'Citizen',
    name: 'Ananya Rao',
    email: 'ananya.citizen@reliefnet.demo',
    demoPasscode: DEMO_PASSCODE,
    organization: 'Resident · Uppal Sector (Demo)',
    description: 'Submit emergency requests, track statuses, and view active disaster alerts.',
  },
  {
    role: 'responder',
    label: 'Emergency Responder',
    name: 'Ravi Teja K.',
    email: 'ravi.responder@reliefnet.demo',
    demoPasscode: DEMO_PASSCODE,
    organization: 'SDMA Rapid Rescue Unit-04 (Demo)',
    description: 'View assigned incidents, update field statuses, and coordinate on-site response.',
  },
  {
    role: 'ngo',
    label: 'NGO / Relief Org',
    name: 'Meera Deshmukh',
    email: 'meera.ngo@reliefnet.demo',
    demoPasscode: DEMO_PASSCODE,
    organization: 'SevaBridge Humanitarian Trust (Demo)',
    description: 'Register relief resources, review supply needs, and update availability.',
  },
  {
    role: 'admin',
    label: 'Administrator',
    name: 'Dr. Vikram Nair',
    email: 'vikram.admin@reliefnet.demo',
    demoPasscode: DEMO_PASSCODE,
    organization: 'State Disaster Operations Cell (Demo)',
    description: 'Verify reports, review duplicates, assign resources, manage users, and view analytics.',
  },
];

function minsAgo(mins: number): string {
  return new Date(Date.now() - mins * 60 * 1000).toISOString();
}

function buildSeedStore(): DataStore {
  const demoHash = hashPassword(DEMO_PASSCODE);

  const users: StoredUser[] = [
    {
      id: 'USR-101',
      name: 'Ananya Rao',
      email: 'ananya.citizen@reliefnet.demo',
      passwordHash: demoHash,
      role: 'citizen',
      organization: 'Resident · Uppal Sector (Demo)',
      phone: '+91-90000-00101',
      region: 'Hyderabad East',
      preferredLanguage: 'en',
      alertsEnabled: true,
      active: true,
      createdAt: minsAgo(2880),
    },
    {
      id: 'USR-102',
      name: 'Ravi Teja K.',
      email: 'ravi.responder@reliefnet.demo',
      passwordHash: demoHash,
      role: 'responder',
      organization: 'SDMA Rapid Rescue Unit-04 (Demo)',
      phone: '+91-90000-00102',
      region: 'Central Hyderabad',
      preferredLanguage: 'te',
      alertsEnabled: true,
      active: true,
      createdAt: minsAgo(4320),
    },
    {
      id: 'USR-103',
      name: 'Meera Deshmukh',
      email: 'meera.ngo@reliefnet.demo',
      passwordHash: demoHash,
      role: 'ngo',
      organization: 'SevaBridge Humanitarian Trust (Demo)',
      phone: '+91-90000-00103',
      region: 'Secunderabad',
      preferredLanguage: 'hi',
      alertsEnabled: true,
      active: true,
      createdAt: minsAgo(5760),
    },
    {
      id: 'USR-104',
      name: 'Dr. Vikram Nair',
      email: 'vikram.admin@reliefnet.demo',
      passwordHash: demoHash,
      role: 'admin',
      organization: 'State Disaster Operations Cell (Demo)',
      phone: '+91-90000-00104',
      region: 'Telangana Command HQ',
      preferredLanguage: 'en',
      alertsEnabled: true,
      active: true,
      createdAt: minsAgo(10080),
    },
    {
      id: 'USR-105',
      name: 'Karthik Reddy',
      email: 'karthik.responder@reliefnet.demo',
      passwordHash: demoHash,
      role: 'responder',
      organization: 'Coastal Medical Response Team-02 (Demo)',
      phone: '+91-90000-00105',
      region: 'LB Nagar Zone',
      preferredLanguage: 'en',
      alertsEnabled: true,
      active: true,
      createdAt: minsAgo(7200),
    },
  ];

  const seedIncidentsRaw: Array<Omit<Incident, 'aiAnalysis'>> = [
    {
      id: 'INC-2401',
      title: 'Stranded family needing medical aid and water near Musi Bridge',
      description: 'I am stranded in a flooded area near Musi Bridge Old City with my family of 5 including an elderly diabetic patient. We need drinking water and urgent medical assistance.',
      disasterType: 'Flood',
      category: 'Medical Assistance',
      priorityRecommendation: 'CRITICAL',
      priorityReasoning: 'Critical priority recommended because combined medical assistance and rescue indicators were detected for 5 individuals including an elderly patient.',
      locationText: 'Musi Bridge Old City, Hyderabad (Demo)',
      region: 'Central Hyderabad',
      latitude: 17.3685,
      longitude: 78.4812,
      peopleAffected: 5,
      language: 'en',
      status: 'Assigned',
      verificationStatus: 'Verified',
      reportedBy: 'USR-101',
      reporterName: 'Ananya Rao',
      assignedResponderId: 'USR-102',
      assignedResponderName: 'Ravi Teja K.',
      contactNote: 'Ground floor flooded; reachable on balcony near eastern pillar.',
      createdAt: minsAgo(48),
      updatedAt: minsAgo(18),
      isDemoData: true,
    },
    {
      id: 'INC-2402',
      title: 'Flooding near the main road in Uppal Depot Area',
      description: 'Heavy flooding near the main road in Uppal Depot Area. Water is rising fast and buses cannot pass through the junction.',
      disasterType: 'Flood',
      category: 'Infrastructure Damage',
      priorityRecommendation: 'MEDIUM',
      priorityReasoning: 'Medium priority recommended because the report describes active road flooding and transport disruption requiring field assessment.',
      locationText: 'Uppal Depot Main Road (Demo)',
      region: 'Hyderabad East',
      latitude: 17.4021,
      longitude: 78.5594,
      peopleAffected: null,
      language: 'en',
      status: 'Under Verification',
      verificationStatus: 'Pending',
      reportedBy: 'USR-101',
      reporterName: 'Ananya Rao',
      assignedResponderId: null,
      assignedResponderName: null,
      contactNote: 'Demo citizen report — near bus stop 4.',
      createdAt: minsAgo(75),
      updatedAt: minsAgo(75),
      isDemoData: true,
    },
    {
      id: 'INC-2403',
      title: 'Water has entered the main road near Uppal Depot',
      description: 'Water has entered the road near Uppal Depot main junction. About 2 feet deep flooding near the main road and blocking ambulances.',
      disasterType: 'Flood',
      category: 'Infrastructure Damage',
      priorityRecommendation: 'MEDIUM',
      priorityReasoning: 'Medium priority recommended because road inundation in Uppal Depot may impede emergency vehicles; flagged for duplicate check against INC-2402.',
      locationText: 'Uppal Depot Junction (Demo)',
      region: 'Hyderabad East',
      latitude: 17.4034,
      longitude: 78.5608,
      peopleAffected: null,
      language: 'en',
      status: 'Reported',
      verificationStatus: 'Flagged',
      reportedBy: 'USR-101',
      reporterName: 'Ananya Rao',
      assignedResponderId: null,
      assignedResponderName: null,
      contactNote: 'Secondary report submitted by commuter (Demo).',
      createdAt: minsAgo(56),
      updatedAt: minsAgo(56),
      isDemoData: true,
    },
    {
      id: 'INC-2404',
      title: 'Drinking water and food shortage at LB Nagar school shelter',
      description: 'Over 42 displaced residents sheltering at Government High School LB Nagar need clean drinking water packets and cooked food for tonight.',
      disasterType: 'Flood',
      category: 'Food and Water',
      priorityRecommendation: 'HIGH',
      priorityReasoning: 'High priority recommended because 42 displaced residents lack essential drinking water and food supplies.',
      locationText: 'Govt High School, LB Nagar (Demo)',
      region: 'LB Nagar Zone',
      latitude: 17.3457,
      longitude: 78.5522,
      peopleAffected: 42,
      language: 'en',
      status: 'Verified',
      verificationStatus: 'Verified',
      reportedBy: 'USR-103',
      reporterName: 'Meera Deshmukh',
      assignedResponderId: null,
      assignedResponderName: null,
      contactNote: 'Camp coordinator available at north gate (Demo).',
      createdAt: minsAgo(110),
      updatedAt: minsAgo(40),
      isDemoData: true,
    },
    {
      id: 'INC-2405',
      title: 'Families trapped on rooftop in Amberpet low-lying lane',
      description: 'బస్తీలో వరద నీరు పెరుగుతోంది. 8 మంది పైకప్పుపై చిక్కుకున్నారు. మాకు రక్షణ పడవ మరియు సహాయం కావాలి.',
      disasterType: 'Flood',
      category: 'Rescue Assistance',
      priorityRecommendation: 'CRITICAL',
      priorityReasoning: 'Critical priority recommended because Telugu report indicates 8 individuals trapped on a rooftop with rising floodwater requiring boat rescue.',
      locationText: 'Amberpet Low-Lying Lane 3 (Demo)',
      region: 'Central Hyderabad',
      latitude: 17.3924,
      longitude: 78.5186,
      peopleAffected: 8,
      language: 'te',
      status: 'In Progress',
      verificationStatus: 'Verified',
      reportedBy: 'USR-101',
      reporterName: 'Ananya Rao',
      assignedResponderId: 'USR-102',
      assignedResponderName: 'Ravi Teja K.',
      contactNote: 'Telugu voice summary transcribed in demo mode.',
      createdAt: minsAgo(140),
      updatedAt: minsAgo(15),
      isDemoData: true,
    },
    {
      id: 'INC-2406',
      title: 'Elderly residents require temporary shelter after wall collapse',
      description: 'बारिश और तेज हवा से घर की दीवार गिर गई है। सिकंदराबाद क्षेत्र में 6 बुजुर्ग लोगों को सुरक्षित आश्रय और कंबल की जरूरत है।',
      disasterType: 'Cyclone',
      category: 'Shelter',
      priorityRecommendation: 'HIGH',
      priorityReasoning: 'High priority recommended because Hindi report describes structural wall collapse leaving 6 elderly residents requiring immediate safe shelter.',
      locationText: 'Begumpet Canal Side, Secunderabad (Demo)',
      region: 'Secunderabad',
      latitude: 17.4411,
      longitude: 78.4728,
      peopleAffected: 6,
      language: 'hi',
      status: 'Verified',
      verificationStatus: 'Verified',
      reportedBy: 'USR-103',
      reporterName: 'Meera Deshmukh',
      assignedResponderId: null,
      assignedResponderName: null,
      contactNote: 'Near railway underpass (Demo).',
      createdAt: minsAgo(195),
      updatedAt: minsAgo(62),
      isDemoData: true,
    },
    {
      id: 'INC-2407',
      title: 'Emergency transport requested for dialysis patients',
      description: 'Three dialysis patients at Kukatpally Ward 12 cannot reach the hospital because local lanes remain submerged.',
      disasterType: 'Flood',
      category: 'Transportation',
      priorityRecommendation: 'HIGH',
      priorityReasoning: 'High priority recommended because time-sensitive medical transport is needed for 3 dialysis patients blocked by floodwater.',
      locationText: 'Kukatpally Ward 12 (Demo)',
      region: 'West Hyderabad',
      latitude: 17.4948,
      longitude: 78.3996,
      peopleAffected: 3,
      language: 'en',
      status: 'Reported',
      verificationStatus: 'Pending',
      reportedBy: 'USR-101',
      reporterName: 'Ananya Rao',
      assignedResponderId: null,
      assignedResponderName: null,
      contactNote: 'High-clearance ambulance or boat transfer requested.',
      createdAt: minsAgo(28),
      updatedAt: minsAgo(28),
      isDemoData: true,
    },
    {
      id: 'INC-2408',
      title: 'Landslide debris cleared along Banjara Hill slope road',
      description: 'Loose boulders and mud partially blocked the service road following heavy rainfall. Local clearance unit completed clearing.',
      disasterType: 'Landslide',
      category: 'Infrastructure Damage',
      priorityRecommendation: 'LOW',
      priorityReasoning: 'Low priority after initial mitigation as road has been cleared and reopened for emergency traffic.',
      locationText: 'Banjara Hills Road 10 Slope (Demo)',
      region: 'West Hyderabad',
      latitude: 17.4156,
      longitude: 78.4347,
      peopleAffected: 0,
      language: 'en',
      status: 'Resolved',
      verificationStatus: 'Verified',
      reportedBy: 'USR-102',
      reporterName: 'Ravi Teja K.',
      assignedResponderId: 'USR-105',
      assignedResponderName: 'Karthik Reddy',
      contactNote: 'Resolved and reopened with traffic barricades.',
      createdAt: minsAgo(480),
      updatedAt: minsAgo(180),
      isDemoData: true,
    },
    {
      id: 'INC-2409',
      title: 'Post-storm medication kits delivered to Alwal community hall',
      description: 'Community hall shelter requested basic fever and oral rehydration kits for 18 families.',
      disasterType: 'Cyclone',
      category: 'Medical Assistance',
      priorityRecommendation: 'MEDIUM',
      priorityReasoning: 'Medium priority based on non-critical essential medication restock request for sheltered families.',
      locationText: 'Alwal Community Hall (Demo)',
      region: 'Secunderabad',
      latitude: 17.5015,
      longitude: 78.5082,
      peopleAffected: 18,
      language: 'en',
      status: 'Resolved',
      verificationStatus: 'Verified',
      reportedBy: 'USR-103',
      reporterName: 'Meera Deshmukh',
      assignedResponderId: 'USR-105',
      assignedResponderName: 'Karthik Reddy',
      contactNote: 'Handover confirmed with hall supervisor.',
      createdAt: minsAgo(620),
      updatedAt: minsAgo(240),
      isDemoData: true,
    },
  ];

  const incidents: Incident[] = seedIncidentsRaw.map((raw) => ({
    ...raw,
    aiAnalysis: analyzeLocally({
      text: raw.description,
      locationText: raw.locationText,
      disasterType: raw.disasterType,
      peopleAffected: raw.peopleAffected,
      language: raw.language,
      fallbackReason: 'Pre-analyzed demonstration sample using local NLP classification fallback.',
    }),
  }));

  // Ensure seeded priority/category match explicit demo story
  incidents[0].aiAnalysis.category = 'Medical Assistance';
  incidents[0].aiAnalysis.priority_recommendation = 'CRITICAL';
  incidents[0].aiAnalysis.confidence = 0.94;
  incidents[0].aiAnalysis.additional_needs = ['Drinking Water', 'Rescue Assistance'];

  const resources: Resource[] = [
    {
      id: 'RES-501',
      name: 'Medical Team Alpha (Trauma & EMT)',
      category: 'Medical Teams',
      quantity: 3,
      unit: 'mobile teams',
      locationText: 'Gandhi Medical Staging Hub (Demo)',
      region: 'Secunderabad',
      latitude: 17.4239,
      longitude: 78.5042,
      organizationId: 'USR-104',
      organizationName: 'State Medical Reserve (Demo)',
      availabilityStatus: 'Available',
      contactChannel: 'VHF Ch-04 / Ext 401',
      lastUpdated: minsAgo(12),
    },
    {
      id: 'RES-502',
      name: 'Medical Team Bravo (Waterborne Care)',
      category: 'Medical Teams',
      quantity: 2,
      unit: 'mobile teams',
      locationText: 'Osmania General Field Unit (Demo)',
      region: 'Central Hyderabad',
      latitude: 17.3753,
      longitude: 78.4744,
      organizationId: 'USR-103',
      organizationName: 'SevaBridge Humanitarian Trust (Demo)',
      availabilityStatus: 'Limited',
      contactChannel: 'VHF Ch-02 / Ext 412',
      lastUpdated: minsAgo(25),
    },
    {
      id: 'RES-503',
      name: 'Rapid Inflatable Boat Rescue Squad',
      category: 'Rescue Teams',
      quantity: 4,
      unit: 'rescue boats',
      locationText: 'Hussain Sagar East Base (Demo)',
      region: 'Central Hyderabad',
      latitude: 17.4192,
      longitude: 78.4841,
      organizationId: 'USR-102',
      organizationName: 'SDMA Rapid Rescue Unit-04 (Demo)',
      availabilityStatus: 'Available',
      contactChannel: 'VHF Ch-01 / Ext 104',
      lastUpdated: minsAgo(9),
    },
    {
      id: 'RES-504',
      name: 'Clean Drinking Water Tanker & Packets',
      category: 'Drinking Water',
      quantity: 1200,
      unit: '20L packs',
      locationText: 'Uppal Municipal Depot (Demo)',
      region: 'Hyderabad East',
      latitude: 17.3984,
      longitude: 78.5582,
      organizationId: 'USR-103',
      organizationName: 'SevaBridge Humanitarian Trust (Demo)',
      availabilityStatus: 'Available',
      contactChannel: 'Depot Desk / Ext 503',
      lastUpdated: minsAgo(34),
    },
    {
      id: 'RES-505',
      name: 'Emergency Dry Ration & Cooked Meal Packs',
      category: 'Food Supplies',
      quantity: 850,
      unit: 'family kits',
      locationText: 'Dilsukhnagar Relief Warehouse (Demo)',
      region: 'LB Nagar Zone',
      latitude: 17.3688,
      longitude: 78.5247,
      organizationId: 'USR-103',
      organizationName: 'SevaBridge Humanitarian Trust (Demo)',
      availabilityStatus: 'Available',
      contactChannel: 'Logistics / Ext 509',
      lastUpdated: minsAgo(19),
    },
    {
      id: 'RES-506',
      name: 'Secunderabad Indoor Stadium Shelter',
      category: 'Temporary Shelters',
      quantity: 220,
      unit: 'available beds',
      locationText: 'Gymkhana Ground Sector (Demo)',
      region: 'Secunderabad',
      latitude: 17.4485,
      longitude: 78.4976,
      organizationId: 'USR-104',
      organizationName: 'State Disaster Operations Cell (Demo)',
      availabilityStatus: 'Available',
      contactChannel: 'Shelter Ops / Ext 220',
      lastUpdated: minsAgo(45),
    },
    {
      id: 'RES-507',
      name: 'High-Clearance 4x4 Evacuation Trucks',
      category: 'Transportation',
      quantity: 6,
      unit: 'vehicles',
      locationText: 'Kukatpally Fire & Transport Yard (Demo)',
      region: 'West Hyderabad',
      latitude: 17.4849,
      longitude: 78.4138,
      organizationId: 'USR-104',
      organizationName: 'Municipal Transport Fleet (Demo)',
      availabilityStatus: 'Available',
      contactChannel: 'Fleet Radio / Ext 608',
      lastUpdated: minsAgo(16),
    },
    {
      id: 'RES-508',
      name: 'Solar Lanterns, Blankets & Hygiene Kits',
      category: 'Essential Supplies',
      quantity: 430,
      unit: 'kits',
      locationText: 'Nagole Relief Staging Yard (Demo)',
      region: 'Hyderabad East',
      latitude: 17.3712,
      longitude: 78.5597,
      organizationId: 'USR-103',
      organizationName: 'SevaBridge Humanitarian Trust (Demo)',
      availabilityStatus: 'Deployed',
      contactChannel: 'Supply Desk / Ext 702',
      lastUpdated: minsAgo(60),
    },
  ];

  const assignments: Assignment[] = [
    {
      id: 'ASN-301',
      incidentId: 'INC-2401',
      incidentTitle: incidents[0].title,
      resourceId: 'RES-502',
      resourceName: 'Medical Team Bravo (Waterborne Care)',
      resourceCategory: 'Medical Teams',
      quantityAllocated: 1,
      assignedBy: 'USR-104',
      assignedByName: 'Dr. Vikram Nair',
      assignmentStatus: 'En Route',
      notes: 'Authorised after phone verification. Boat escort requested.',
      createdAt: minsAgo(22),
      updatedAt: minsAgo(18),
    },
    {
      id: 'ASN-302',
      incidentId: 'INC-2405',
      incidentTitle: incidents[4].title,
      resourceId: 'RES-503',
      resourceName: 'Rapid Inflatable Boat Rescue Squad',
      resourceCategory: 'Rescue Teams',
      quantityAllocated: 1,
      assignedBy: 'USR-104',
      assignedByName: 'Dr. Vikram Nair',
      assignmentStatus: 'On Site',
      notes: 'Team reached Amberpet Lane 3 entry point.',
      createdAt: minsAgo(55),
      updatedAt: minsAgo(15),
    },
  ];

  const incidentHistory: IncidentHistoryEntry[] = [
    {
      id: 'HIS-01',
      incidentId: 'INC-2401',
      previousStatus: 'None',
      newStatus: 'Reported',
      actionType: 'created',
      note: 'Citizen submitted flood emergency report with AI triage analysis.',
      updatedBy: 'USR-101',
      updatedByName: 'Ananya Rao',
      timestamp: minsAgo(48),
    },
    {
      id: 'HIS-02',
      incidentId: 'INC-2401',
      previousStatus: 'Reported',
      newStatus: 'Verified',
      actionType: 'verification',
      note: 'Confirmed location near Musi Bridge eastern pillar by dispatcher.',
      updatedBy: 'USR-104',
      updatedByName: 'Dr. Vikram Nair',
      timestamp: minsAgo(30),
    },
    {
      id: 'HIS-03',
      incidentId: 'INC-2401',
      previousStatus: 'Verified',
      newStatus: 'Assigned',
      actionType: 'assignment',
      note: 'Allocated Medical Team Bravo (Waterborne Care) — 1 team.',
      updatedBy: 'USR-104',
      updatedByName: 'Dr. Vikram Nair',
      timestamp: minsAgo(18),
    },
    {
      id: 'HIS-04',
      incidentId: 'INC-2405',
      previousStatus: 'Assigned',
      newStatus: 'In Progress',
      actionType: 'status_change',
      note: 'Rescue boat crew on site, initiating rooftop evacuation.',
      updatedBy: 'USR-102',
      updatedByName: 'Ravi Teja K.',
      timestamp: minsAgo(15),
    },
  ];

  const duplicateReports: DuplicateReport[] = [];
  const uppalDupes = detectDuplicatesForIncident(incidents[2], [incidents[1]], 0.45, 6);
  if (uppalDupes.length > 0) {
    duplicateReports.push(uppalDupes[0]);
  }

  const reliefCenters: ReliefCenter[] = [
    {
      id: 'RC-01',
      name: 'Gymkhana Emergency Relief Camp (Demo)',
      type: 'Relief Camp',
      region: 'Secunderabad',
      latitude: 17.4485,
      longitude: 78.4976,
      capacity: 500,
      occupancy: 280,
      status: 'Operational',
      contact: '+91-40-0000-1001',
    },
    {
      id: 'RC-02',
      name: 'LB Nagar Govt High School Shelter (Demo)',
      type: 'Relief Camp',
      region: 'LB Nagar Zone',
      latitude: 17.3457,
      longitude: 78.5522,
      capacity: 300,
      occupancy: 245,
      status: 'Near Capacity',
      contact: '+91-40-0000-1002',
    },
    {
      id: 'RC-03',
      name: 'Osmania Field Trauma Unit (Demo)',
      type: 'Emergency Hospital',
      region: 'Central Hyderabad',
      latitude: 17.3753,
      longitude: 78.4744,
      capacity: 150,
      occupancy: 92,
      status: 'Operational',
      contact: '+91-40-0000-1003',
    },
    {
      id: 'RC-04',
      name: 'Uppal Relief Supply Depot (Demo)',
      type: 'Supply Depot',
      region: 'Hyderabad East',
      latitude: 17.3984,
      longitude: 78.5582,
      capacity: 2000,
      occupancy: 1320,
      status: 'Operational',
      contact: '+91-40-0000-1004',
    },
    {
      id: 'RC-05',
      name: 'State Disaster Operations HQ (Demo)',
      type: 'Command Post',
      region: 'Central Hyderabad',
      latitude: 17.4125,
      longitude: 78.4682,
      capacity: 80,
      occupancy: 48,
      status: 'Operational',
      contact: '+91-40-0000-1005',
    },
  ];

  const affectedZones: AffectedZone[] = [
    {
      id: 'ZON-01',
      name: 'Musi River Basin Flood Zone (Demo)',
      disasterType: 'Flood',
      severity: 'High',
      centerLat: 17.376,
      centerLng: 78.496,
      radiusMeters: 2800,
      advisory: 'Simulated high-water corridor. Low-lying bridges restricted for civilian traffic.',
    },
    {
      id: 'ZON-02',
      name: 'Uppal Eastern Runoff Sector (Demo)',
      disasterType: 'Flood',
      severity: 'Moderate',
      centerLat: 17.402,
      centerLng: 78.559,
      radiusMeters: 2100,
      advisory: 'Simulated waterlogging along arterial junction. High-clearance routing advised.',
    },
    {
      id: 'ZON-03',
      name: 'Begumpet Storm Watch Zone (Demo)',
      disasterType: 'Cyclone',
      severity: 'Watch',
      centerLat: 17.442,
      centerLng: 78.472,
      radiusMeters: 1800,
      advisory: 'Simulated wind gust advisory for weak wall structures and overhead cables.',
    },
  ];

  const disasterAlerts: DisasterAlert[] = [
    {
      id: 'ALT-01',
      title: 'Demonstration Flood Watch: Musi River Low-Lying Corridors',
      region: 'Central Hyderabad',
      severity: 'CRITICAL',
      disasterType: 'Flood',
      message: 'Fictional drill alert: Residents along low-lying Musi banks are advised to move to designated relief camps until drainage clears.',
      issuedBy: 'Dr. Vikram Nair',
      issuedAt: minsAgo(65),
      active: true,
    },
    {
      id: 'ALT-02',
      title: 'Waterlogging Advisory: Uppal Depot Junction',
      region: 'Hyderabad East',
      severity: 'WARNING',
      disasterType: 'Flood',
      message: 'Simulated traffic note: Heavy accumulation reported on main arterial road. Use alternate northern bypass.',
      issuedBy: 'Dr. Vikram Nair',
      issuedAt: minsAgo(52),
      active: true,
    },
    {
      id: 'ALT-03',
      title: 'Clean Water Distribution Open at Secunderabad Camp',
      region: 'Secunderabad',
      severity: 'INFO',
      disasterType: 'Cyclone',
      message: 'Simulated NGO notice: Drinking water and emergency meal packets are available at Gymkhana Relief Camp until 22:00.',
      issuedBy: 'Meera Deshmukh',
      issuedAt: minsAgo(90),
      active: true,
    },
  ];

  const auditLogs: AuditLog[] = [
    {
      id: 'AUD-01',
      actorId: 'USR-104',
      actorName: 'Dr. Vikram Nair',
      actorRole: 'admin',
      action: 'INCIDENT_VERIFIED',
      targetType: 'incident',
      targetId: 'INC-2401',
      details: 'Human verification completed for Musi Bridge medical rescue report.',
      previousState: 'Pending',
      updatedState: 'Verified',
      timestamp: minsAgo(30),
    },
    {
      id: 'AUD-02',
      actorId: 'USR-104',
      actorName: 'Dr. Vikram Nair',
      actorRole: 'admin',
      action: 'RESOURCE_ASSIGNED',
      targetType: 'assignment',
      targetId: 'ASN-301',
      details: 'Confirmed allocation of Medical Team Bravo to INC-2401.',
      previousState: 'Verified',
      updatedState: 'Assigned (RES-502)',
      timestamp: minsAgo(22),
    },
    {
      id: 'AUD-03',
      actorId: 'USR-102',
      actorName: 'Ravi Teja K.',
      actorRole: 'responder',
      action: 'STATUS_UPDATED',
      targetType: 'incident',
      targetId: 'INC-2405',
      details: 'Updated status from Assigned to In Progress (boat on site).',
      previousState: 'Assigned',
      updatedState: 'In Progress',
      timestamp: minsAgo(15),
    },
  ];

  // Hydrate national state/district metadata on demo incidents & resources
  incidents.forEach((inc) => {
    inc.state = inc.state || 'Telangana';
    inc.district =
      inc.district ||
      (inc.region === 'Secunderabad'
        ? 'Medchal'
        : inc.region === 'LB Nagar Zone'
          ? 'Rangareddy'
          : 'Hyderabad');
    inc.missionStatus = inc.missionStatus || (inc.assignedResponderId ? 'En Route' : null);
  });

  // Add fictional multi-state national incidents for National Intelligence Dashboard
  const nationalExtras: Array<Omit<Incident, 'aiAnalysis'>> = [
    {
      id: 'INC-2410',
      title: 'Coastal cyclone shelter water shortage in Kakinada ward',
      description: 'Simulated coastal cyclone drill: 65 evacuated residents at harbour school need drinking water packs and emergency lanterns.',
      disasterType: 'Cyclone',
      category: 'Food and Water',
      priorityRecommendation: 'HIGH',
      priorityReasoning: 'High priority recommended for 65 evacuated residents reporting drinking water shortage in simulated coastal zone.',
      locationText: 'Harbour School Relief Camp, Kakinada (Demo)',
      state: 'Andhra Pradesh',
      district: 'Kakinada',
      region: 'Kakinada Coastal',
      latitude: 16.9891,
      longitude: 82.2475,
      peopleAffected: 65,
      language: 'te',
      status: 'Verified',
      missionStatus: null,
      verificationStatus: 'Verified',
      reportedBy: 'USR-103',
      reporterName: 'Meera Deshmukh',
      assignedResponderId: null,
      assignedResponderName: null,
      contactNote: 'Fictional multi-state demo record.',
      createdAt: minsAgo(88),
      updatedAt: minsAgo(35),
      isDemoData: true,
    },
    {
      id: 'INC-2411',
      title: 'Landslide slope access blocked near Kalpetta medical clinic',
      description: 'Simulated highland advisory: Road debris restricts ambulance movement to the hillside clinic; medical reserve team requested.',
      disasterType: 'Landslide',
      category: 'Medical Assistance',
      priorityRecommendation: 'CRITICAL',
      priorityReasoning: 'Critical priority recommended because ambulance access to a medical clinic is restricted in the simulated highland scenario.',
      locationText: 'Kalpetta Hillside Clinic Road (Demo)',
      state: 'Kerala',
      district: 'Wayanad',
      region: 'Wayanad Highland',
      latitude: 11.6854,
      longitude: 76.132,
      peopleAffected: 14,
      language: 'en',
      status: 'Reported',
      missionStatus: null,
      verificationStatus: 'Pending',
      reportedBy: 'USR-101',
      reporterName: 'Ananya Rao',
      assignedResponderId: null,
      assignedResponderName: null,
      contactNote: 'Fictional multi-state demo record.',
      createdAt: minsAgo(42),
      updatedAt: minsAgo(42),
      isDemoData: true,
    },
    {
      id: 'INC-2412',
      title: 'Pre-cyclone transport requested for coastal fishing ward',
      description: 'Simulated evacuation notice: 28 elderly residents in Puri shoreline ward need transport to inland shelter before squalls.',
      disasterType: 'Cyclone',
      category: 'Transportation',
      priorityRecommendation: 'HIGH',
      priorityReasoning: 'High priority recommended for proactive evacuation transport of 28 elderly residents in simulated coastal sector.',
      locationText: 'Penthakota Ward 8, Puri (Demo)',
      state: 'Odisha',
      district: 'Puri',
      region: 'Puri Coastal',
      latitude: 19.8135,
      longitude: 85.8312,
      peopleAffected: 28,
      language: 'hi',
      status: 'Under Verification',
      missionStatus: null,
      verificationStatus: 'Pending',
      reportedBy: 'USR-103',
      reporterName: 'Meera Deshmukh',
      assignedResponderId: null,
      assignedResponderName: null,
      contactNote: 'Fictional multi-state demo record.',
      createdAt: minsAgo(64),
      updatedAt: minsAgo(64),
      isDemoData: true,
    },
  ];

  nationalExtras.forEach((raw) => {
    incidents.push({
      ...raw,
      aiAnalysis: analyzeLocally({
        text: raw.description,
        locationText: raw.locationText,
        disasterType: raw.disasterType,
        peopleAffected: raw.peopleAffected,
        language: raw.language,
        fallbackReason: 'Pre-analyzed fictional national demonstration record.',
      }),
    });
  });

  resources.forEach((res) => {
    res.state = res.state || 'Telangana';
    res.district = res.district || (res.region === 'Secunderabad' ? 'Medchal' : 'Hyderabad');
  });

  const missionMessages: MissionMessage[] = [
    {
      id: 'MSG-01',
      incidentId: 'INC-2401',
      senderId: 'USR-104',
      senderName: 'Dr. Vikram Nair',
      senderRole: 'admin',
      message: 'Please confirm water depth at eastern pillar before proceeding with boat extraction.',
      timestamp: minsAgo(20),
    },
    {
      id: 'MSG-02',
      incidentId: 'INC-2401',
      senderId: 'USR-102',
      senderName: 'Ravi Teja K.',
      senderRole: 'responder',
      message: 'Acknowledged. Approaching via northern ramp; carrying diabetic kit and 20L water.',
      timestamp: minsAgo(14),
    },
  ];

  const responderTracking: ResponderTrackingPoint[] = [
    {
      responderId: 'USR-102',
      name: 'Ravi Teja K.',
      organization: 'SDMA Rapid Rescue Unit-04 (Demo)',
      region: 'Central Hyderabad',
      lat: 17.3812,
      lng: 78.4945,
      status: 'En Route',
      consentGiven: true,
      isSimulated: true,
      updatedAt: minsAgo(4),
    },
    {
      responderId: 'USR-105',
      name: 'Karthik Reddy',
      organization: 'Coastal Medical Response Team-02 (Demo)',
      region: 'LB Nagar Zone',
      lat: 17.3612,
      lng: 78.5325,
      status: 'Available',
      consentGiven: true,
      isSimulated: true,
      updatedAt: minsAgo(8),
    },
  ];

  return {
    users,
    incidents,
    resources,
    assignments,
    incidentHistory,
    duplicateReports,
    reliefCenters,
    affectedZones,
    disasterAlerts,
    auditLogs,
    missionMessages,
    responderTracking,
    simulationState: null,
    optimizationPlans: [],
    rescueTeamContact: createDefaultRescueTeamContact(),
    alertNotifications: [
      {
        id: 'ANOT-01',
        incidentId: 'INC-2401',
        recipientName: 'Rescue Operations Head',
        recipientContact: '9014675584',
        channel: 'manual_mark',
        message: 'Initial demonstration notification recorded for Musi Bridge medical rescue.',
        deliveryStatus: 'Notified',
        sentBy: 'USR-102',
        sentByName: 'Ravi Teja K.',
        createdAt: minsAgo(18),
      },
    ],
    appNotifications: [
      {
        id: 'NTF-01',
        targetRole: 'responder',
        targetUserId: null,
        incidentId: 'INC-2401',
        title: 'Approved Critical Incident',
        message: 'INC-2401 (Medical Assistance) is verified and ready in your Active Incident Queue.',
        type: 'approved',
        readBy: [],
        createdAt: minsAgo(30),
      },
      {
        id: 'NTF-02',
        targetRole: 'ngo',
        targetUserId: null,
        incidentId: 'INC-2404',
        title: 'Approved Relief Requirement',
        message: 'INC-2404 (Food and Water · LB Nagar Zone) approved and visible for NGO coordination.',
        type: 'ngo_update',
        readBy: [],
        createdAt: minsAgo(40),
      },
      {
        id: 'NTF-03',
        targetRole: 'admin',
        targetUserId: null,
        incidentId: 'INC-2407',
        title: 'Pending Citizen Request',
        message: 'INC-2407 (Dialysis transport) awaits administrator verification.',
        type: 'submitted',
        readBy: [],
        createdAt: minsAgo(28),
      },
    ],
    volunteers: createDefaultVolunteers(),
    config: {
      demoMode: true,
      duplicateSimilarityThreshold: 0.52,
      maxDistanceDuplicateKm: 6,
      aiLiveAvailable: isGeminiLiveAvailable(),
      aiModel: 'gemini-helium',
      voiceServiceConfigured: false,
    },
  };
}

let cachedStore: DataStore | null = null;

function hydrateStoreDefaults(store: DataStore): DataStore {
  store.missionMessages = Array.isArray(store.missionMessages) ? store.missionMessages : [];
  store.responderTracking = Array.isArray(store.responderTracking)
    ? store.responderTracking
    : [
        {
          responderId: 'USR-102',
          name: 'Ravi Teja K.',
          organization: 'SDMA Rapid Rescue Unit-04 (Demo)',
          region: 'Central Hyderabad',
          lat: 17.3812,
          lng: 78.4945,
          status: 'En Route',
          consentGiven: true,
          isSimulated: true,
          updatedAt: new Date().toISOString(),
        },
        {
          responderId: 'USR-105',
          name: 'Karthik Reddy',
          organization: 'Coastal Medical Response Team-02 (Demo)',
          region: 'LB Nagar Zone',
          lat: 17.3612,
          lng: 78.5325,
          status: 'Available',
          consentGiven: true,
          isSimulated: true,
          updatedAt: new Date().toISOString(),
        },
      ];
  store.simulationState = store.simulationState ?? null;
  store.optimizationPlans = Array.isArray(store.optimizationPlans) ? store.optimizationPlans : [];
  if (!store.rescueTeamContact || !store.rescueTeamContact.name) {
    store.rescueTeamContact = createDefaultRescueTeamContact();
  } else {
    if (store.rescueTeamContact.contactNumber === '+91 90000 00000') {
      store.rescueTeamContact.contactNumber = '9014675584';
    }
    if (store.rescueTeamContact.email === 'rescue.demo@reliefnet.example') {
      store.rescueTeamContact.email = '25eg105p17@anurag.edu.in';
    }
  }
  store.alertNotifications = Array.isArray(store.alertNotifications) ? store.alertNotifications : [];
  store.alertNotifications.forEach((n) => {
    if (n.id === 'ANOT-01' && n.recipientContact === '+91 90000 00000') {
      n.recipientContact = '9014675584';
    }
  });
  store.appNotifications = Array.isArray(store.appNotifications) ? store.appNotifications : [];
  if (!Array.isArray(store.volunteers) || store.volunteers.length === 0) {
    store.volunteers = createDefaultVolunteers();
  }
  store.excelRecords = Array.isArray(store.excelRecords) ? store.excelRecords : [];
  store.incidents.forEach((inc) => {
    inc.state = inc.state || 'Telangana';
    inc.district = inc.district || (inc.region === 'Secunderabad' ? 'Medchal' : 'Hyderabad');
    if (inc.missionStatus === undefined) {
      inc.missionStatus = inc.assignedResponderId ? 'En Route' : null;
    }
    if (inc.verificationStatus === 'Verified' && !inc.reviewedByAdminName) {
      inc.reviewedByAdminId = 'USR-104';
      inc.reviewedByAdminName = 'Dr. Vikram Nair';
      inc.reviewedAt = inc.updatedAt;
    }
  });
  store.resources.forEach((res) => {
    res.state = res.state || 'Telangana';
    res.district = res.district || 'Hyderabad';
  });
  store.config.aiLiveAvailable = isGeminiLiveAvailable();
  return store;
}

export function getStore(): DataStore {
  if (cachedStore) {
    return hydrateStoreDefaults(cachedStore);
  }

  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as DataStore;
      if (Array.isArray(parsed.users) && Array.isArray(parsed.incidents)) {
        cachedStore = hydrateStoreDefaults(parsed);
        return cachedStore;
      }
    }
  } catch (err) {
    console.warn('[ReliefNet Store] Reinitializing store due to read error:', err);
  }

  cachedStore = buildSeedStore();
  saveStore();
  return cachedStore;
}

export function saveStore(): void {
  if (!cachedStore) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(cachedStore, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_FILE);
  } catch (err) {
    console.error('[ReliefNet Store] Failed to persist store:', err);
  }
}

export function resetDemoStore(): DataStore {
  cachedStore = buildSeedStore();
  saveStore();
  return cachedStore;
}

export function toPublicUser(user: StoredUser): UserPublic {
  const { passwordHash: _ignored, ...pub } = user;
  return pub;
}

export function isValidRole(role: string): role is UserRole {
  return role === 'citizen' || role === 'responder' || role === 'ngo' || role === 'admin';
}
