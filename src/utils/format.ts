import type {
  AvailabilityStatus,
  EmergencyCategory,
  IncidentStatus,
  MissionStatus,
  PriorityLevel,
  UserRole,
  VerificationStatus,
} from '../types/domain';

export function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'Administrator';
    case 'responder':
      return 'Emergency Responder';
    case 'ngo':
      return 'NGO / Relief Org';
    case 'citizen':
    default:
      return 'Citizen';
  }
}

export function getPriorityMeta(priority: PriorityLevel): {
  label: string;
  color: string;
  dotColor: string;
  textColor: string;
} {
  switch (priority) {
    case 'CRITICAL':
      return {
        label: 'Critical',
        color: '#EF4444',
        dotColor: 'bg-[#EF4444]',
        textColor: 'text-[#B91C1C]',
      };
    case 'HIGH':
      return {
        label: 'High',
        color: '#F97316',
        dotColor: 'bg-[#F97316]',
        textColor: 'text-[#C2410C]',
      };
    case 'MEDIUM':
      return {
        label: 'Medium',
        color: '#EAB308',
        dotColor: 'bg-[#EAB308]',
        textColor: 'text-[#A16207]',
      };
    case 'LOW':
    default:
      return {
        label: 'Low',
        color: '#15803D',
        dotColor: 'bg-[#15803D]',
        textColor: 'text-[#166534]',
      };
  }
}

export function getCategoryColor(category: EmergencyCategory): string {
  switch (category) {
    case 'Medical Assistance':
      return '#EF4444';
    case 'Rescue Assistance':
      return '#DC2626';
    case 'Food and Water':
      return '#3B82F6';
    case 'Shelter':
      return '#F59E0B';
    case 'Transportation':
      return '#172B4D';
    case 'Infrastructure Damage':
      return '#475569';
    case 'General Assistance':
    default:
      return '#64748B';
  }
}

export function getStatusMeta(status: IncidentStatus): { textColor: string; markerColor: string } {
  switch (status) {
    case 'Resolved':
      return { textColor: 'text-[#15803D]', markerColor: 'bg-[#15803D]' };
    case 'Assistance Provided':
      return { textColor: 'text-[#166534]', markerColor: 'bg-[#22C55E]' };
    case 'In Progress':
      return { textColor: 'text-[#1D4ED8]', markerColor: 'bg-[#3B82F6]' };
    case 'Rescue Team Notified':
      return { textColor: 'text-[#C2410C]', markerColor: 'bg-[#F97316]' };
    case 'Assigned':
      return { textColor: 'text-[#163B2B]', markerColor: 'bg-[#163B2B]' };
    case 'Verified':
      return { textColor: 'text-[#15803D]', markerColor: 'bg-[#22C55E]' };
    case 'Rejected':
      return { textColor: 'text-[#B91C1C]', markerColor: 'bg-[#EF4444]' };
    case 'Under Verification':
      return { textColor: 'text-[#A16207]', markerColor: 'bg-[#EAB308]' };
    case 'Reported':
    default:
      return { textColor: 'text-slate-700', markerColor: 'bg-slate-400' };
  }
}

export function getWorkflowStatusLabel(status: IncidentStatus): string {
  switch (status) {
    case 'Reported':
      return 'Pending Admin Review';
    case 'Under Verification':
      return 'Under Verification';
    case 'Verified':
      return 'Verified';
    case 'Assigned':
      return 'Assigned to Responder';
    case 'Rescue Team Notified':
      return 'Rescue Team Notified';
    case 'In Progress':
      return 'Response in Progress';
    case 'Assistance Provided':
      return 'Assistance Provided';
    case 'Resolved':
      return 'Resolved';
    case 'Rejected':
      return 'Rejected';
    default:
      return status;
  }
}

export const PRIORITY_RANK: Record<PriorityLevel, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

export function sortIncidentsByPriority<T extends { priorityRecommendation: PriorityLevel; createdAt: string }>(
  list: T[]
): T[] {
  return [...list].sort((a, b) => {
    const pa = PRIORITY_RANK[a.priorityRecommendation] ?? 99;
    const pb = PRIORITY_RANK[b.priorityRecommendation] ?? 99;
    if (pa !== pb) return pa - pb;
    // Oldest pending first for same priority
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });
}

export function getVerificationMeta(status: VerificationStatus): { textColor: string; markerColor: string } {
  switch (status) {
    case 'Verified':
      return { textColor: 'text-[#15803D]', markerColor: 'bg-[#22C55E]' };
    case 'Flagged':
      return { textColor: 'text-[#B45309]', markerColor: 'bg-[#F59E0B]' };
    case 'Rejected':
      return { textColor: 'text-[#B91C1C]', markerColor: 'bg-[#EF4444]' };
    case 'Pending':
    default:
      return { textColor: 'text-slate-600', markerColor: 'bg-slate-400' };
  }
}

export function getAvailabilityMeta(status: AvailabilityStatus): { textColor: string; markerColor: string } {
  switch (status) {
    case 'Available':
      return { textColor: 'text-[#15803D]', markerColor: 'bg-[#22C55E]' };
    case 'Limited':
      return { textColor: 'text-[#B45309]', markerColor: 'bg-[#F59E0B]' };
    case 'Deployed':
      return { textColor: 'text-[#1D4ED8]', markerColor: 'bg-[#3B82F6]' };
    case 'Offline':
    default:
      return { textColor: 'text-slate-500', markerColor: 'bg-slate-400' };
  }
}

export const ALL_EMERGENCY_CATEGORIES: EmergencyCategory[] = [
  'Medical Assistance',
  'Food and Water',
  'Rescue Assistance',
  'Shelter',
  'Transportation',
  'Infrastructure Damage',
  'General Assistance',
];

export const ALL_INCIDENT_STATUSES: IncidentStatus[] = [
  'Reported',
  'Under Verification',
  'Verified',
  'Assigned',
  'Rescue Team Notified',
  'In Progress',
  'Assistance Provided',
  'Resolved',
  'Rejected',
];

export const RESPONDER_WORKFLOW_STATUSES: IncidentStatus[] = [
  'Verified',
  'Assigned',
  'Rescue Team Notified',
  'In Progress',
  'Assistance Provided',
  'Resolved',
];

export const ALL_RESOURCE_CATEGORIES = [
  'Medical Teams',
  'Food Supplies',
  'Drinking Water',
  'Rescue Teams',
  'Temporary Shelters',
  'Transportation',
  'Essential Supplies',
] as const;

export function getMissionStatusMeta(status: MissionStatus): { textColor: string; markerColor: string } {
  switch (status) {
    case 'Completed':
      return { textColor: 'text-[#15803D]', markerColor: 'bg-[#15803D]' };
    case 'Assistance Provided':
      return { textColor: 'text-[#166534]', markerColor: 'bg-[#22C55E]' };
    case 'On Site':
      return { textColor: 'text-[#C2410C]', markerColor: 'bg-[#F97316]' };
    case 'En Route':
      return { textColor: 'text-[#A16207]', markerColor: 'bg-[#EAB308]' };
    case 'Acknowledged':
      return { textColor: 'text-[#166534]', markerColor: 'bg-[#86EFAC]' };
    case 'Assigned':
    default:
      return { textColor: 'text-slate-700', markerColor: 'bg-slate-400' };
  }
}

export const ALL_MISSION_STATUSES: MissionStatus[] = [
  'Assigned',
  'Acknowledged',
  'En Route',
  'On Site',
  'Assistance Provided',
  'Completed',
];

export const ALL_STATES = ['Telangana', 'Andhra Pradesh', 'Odisha', 'Kerala'] as const;

export const STATE_DISTRICTS: Record<string, string[]> = {
  Telangana: ['Hyderabad', 'Rangareddy', 'Medchal-Malkajgiri'],
  'Andhra Pradesh': ['Kakinada', 'NTR Vijayawada'],
  Odisha: ['Puri', 'Khordha'],
  Kerala: ['Wayanad', 'Ernakulam'],
};

export const REGION_OPTIONS = [
  'Central Hyderabad',
  'Hyderabad East',
  'Secunderabad',
  'LB Nagar Zone',
  'West Hyderabad',
  'Vijayawada East',
  'Kakinada Coastal',
  'Puri Coastline',
  'Wayanad Hills',
];
