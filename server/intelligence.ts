import { GoogleGenAI } from '@google/genai';
import type {
  AICommandChatReply,
  AICommandSummary,
  ConflictFlag,
  EmergencyCategory,
  Incident,
  IncidentCluster,
  OptimizationAllocation,
  OptimizationPlan,
  OptimizationStrategy,
  PredictiveAnalyticsResponse,
  PriorityLevel,
  Resource,
  ResourceCategory,
  ResourceShortage,
  SimulationParams,
  SimulationState,
} from '../src/types/domain.ts';
import { calculateDistanceKm, isGeminiLiveAvailable } from './ai.ts';
import { createId } from './security.ts';

const MODEL_NAME = 'gemini-helium';

const aiClient = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const CATEGORY_TO_PRIMARY_RESOURCE: Record<EmergencyCategory, ResourceCategory> = {
  'Medical Assistance': 'Medical Teams',
  'Food and Water': 'Drinking Water',
  'Rescue Assistance': 'Rescue Teams',
  Shelter: 'Temporary Shelters',
  Transportation: 'Transportation',
  'Infrastructure Damage': 'Rescue Teams',
  'General Assistance': 'Essential Supplies',
};

const PRIORITY_WEIGHT: Record<PriorityLevel, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export function computeResourceShortages(
  incidents: Incident[],
  resources: Resource[]
): ResourceShortage[] {
  const active = incidents.filter((i) => i.status !== 'Resolved');
  const demandByCat = new Map<ResourceCategory, { units: number; regions: Set<string> }>();

  for (const inc of active) {
    const primary = CATEGORY_TO_PRIMARY_RESOURCE[inc.category] || 'Essential Supplies';
    const cur = demandByCat.get(primary) || { units: 0, regions: new Set<string>() };
    const people = inc.peopleAffected && inc.peopleAffected > 0 ? inc.peopleAffected : 1;
    let units = 1;
    if (primary === 'Drinking Water' || primary === 'Food Supplies' || primary === 'Essential Supplies') {
      units = Math.max(20, people * 4);
    } else if (primary === 'Temporary Shelters') {
      units = Math.max(5, people);
    } else if (primary === 'Medical Teams' || primary === 'Rescue Teams') {
      units = inc.priorityRecommendation === 'CRITICAL' ? 2 : 1;
    }
    cur.units += units;
    cur.regions.add(inc.region);
    demandByCat.set(primary, cur);

    if (inc.aiAnalysis?.additional_needs?.some((n) => n.toLowerCase().includes('water'))) {
      const w = demandByCat.get('Drinking Water') || { units: 0, regions: new Set<string>() };
      w.units += Math.max(15, people * 2);
      w.regions.add(inc.region);
      demandByCat.set('Drinking Water', w);
    }
  }

  const availByCat = new Map<ResourceCategory, number>();
  for (const r of resources) {
    if (r.availabilityStatus === 'Offline' || r.availabilityStatus === 'Deployed') continue;
    availByCat.set(r.category, (availByCat.get(r.category) || 0) + r.quantity);
  }

  const allCats: ResourceCategory[] = [
    'Medical Teams',
    'Rescue Teams',
    'Drinking Water',
    'Food Supplies',
    'Temporary Shelters',
    'Transportation',
    'Essential Supplies',
  ];

  return allCats
    .map((category) => {
      const d = demandByCat.get(category);
      const demandUnits = d ? d.units : 0;
      const availableUnits = availByCat.get(category) || 0;
      const deficitUnits = Math.max(0, demandUnits - availableUnits);
      const severity: ResourceShortage['severity'] =
        deficitUnits > 0 && (category === 'Medical Teams' || category === 'Rescue Teams' || deficitUnits >= demandUnits * 0.35)
          ? 'CRITICAL'
          : deficitUnits > 0 || (demandUnits > 0 && availableUnits <= demandUnits * 1.15)
            ? 'WARNING'
            : 'NOMINAL';
      return {
        category,
        demandUnits,
        availableUnits,
        deficitUnits,
        affectedRegions: d ? Array.from(d.regions) : [],
        severity,
      };
    })
    .sort((a, b) => {
      const rank = { CRITICAL: 3, WARNING: 2, NOMINAL: 1 };
      return rank[b.severity] - rank[a.severity] || b.deficitUnits - a.deficitUnits;
    });
}

export function buildIncidentClustersAndConflicts(incidents: Incident[]): {
  clusters: IncidentCluster[];
  conflicts: ConflictFlag[];
} {
  const clusterMap = new Map<string, Incident[]>();
  for (const inc of incidents) {
    if (inc.status === 'Resolved') continue;
    const key = `${inc.state || 'Telangana'}::${inc.region}`;
    const list = clusterMap.get(key) || [];
    list.push(inc);
    clusterMap.set(key, list);
  }

  const clusters: IncidentCluster[] = Array.from(clusterMap.entries()).map(([key, items], idx) => {
    const [state, region] = key.split('::');
    const catCount = new Map<EmergencyCategory, number>();
    let latSum = 0;
    let lngSum = 0;
    let coordCount = 0;
    let criticalCount = 0;

    for (const i of items) {
      catCount.set(i.category, (catCount.get(i.category) || 0) + 1);
      if (i.priorityRecommendation === 'CRITICAL') criticalCount += 1;
      if (i.latitude !== null && i.longitude !== null) {
        latSum += i.latitude;
        lngSum += i.longitude;
        coordCount += 1;
      }
    }
    const dominantCategory = Array.from(catCount.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'General Assistance';

    return {
      clusterId: `CLU-${String(idx + 1).padStart(2, '0')}`,
      label: `${region} (${dominantCategory})`,
      region,
      state,
      dominantCategory,
      incidentIds: items.map((i) => i.id),
      count: items.length,
      centerLat: coordCount > 0 ? Math.round((latSum / coordCount) * 10000) / 10000 : null,
      centerLng: coordCount > 0 ? Math.round((lngSum / coordCount) * 10000) / 10000 : null,
      criticalCount,
    };
  });

  const conflicts: ConflictFlag[] = [];
  for (let i = 0; i < incidents.length; i += 1) {
    for (let j = i + 1; j < incidents.length; j += 1) {
      const a = incidents[i];
      const b = incidents[j];
      if (a.status === 'Resolved' || b.status === 'Resolved') continue;
      const dist = calculateDistanceKm(a.latitude, a.longitude, b.latitude, b.longitude);
      const sameRegion = a.region === b.region;
      if (!sameRegion && (dist === null || dist > 3)) continue;

      const deltaPrio = Math.abs(
        PRIORITY_WEIGHT[a.priorityRecommendation] - PRIORITY_WEIGHT[b.priorityRecommendation]
      );
      if (dist !== null && dist <= 2.5 && deltaPrio >= 2) {
        conflicts.push({
          id: `CNF-${a.id.slice(-3)}-${b.id.slice(-3)}`,
          incidentAId: a.id,
          incidentBId: b.id,
          conflictType: 'Severity Mismatch',
          summary: `${a.id} (${a.priorityRecommendation}) vs ${b.id} (${b.priorityRecommendation}) within ${dist} km`,
          details: `Nearby active reports in ${a.region} disagree significantly on urgency recommendation. Verify on-site conditions before closing either report.`,
          reviewStatus: 'Pending Review',
          createdAt: new Date().toISOString(),
        });
      } else if (
        dist !== null &&
        dist <= 2 &&
        a.category === b.category &&
        a.peopleAffected &&
        b.peopleAffected &&
        Math.abs(a.peopleAffected - b.peopleAffected) >= 5
      ) {
        conflicts.push({
          id: `CNF-${a.id.slice(-3)}-${b.id.slice(-3)}`,
          incidentAId: a.id,
          incidentBId: b.id,
          conflictType: 'People Count Variance',
          summary: `Headcount variance in ${a.region}: ${a.peopleAffected} vs ${b.peopleAffected}`,
          details: `Two proximate ${a.category} reports cite different affected counts (${a.id} vs ${b.id}). Human verification recommended.`,
          reviewStatus: 'Pending Review',
          createdAt: new Date().toISOString(),
        });
      }
    }
  }

  return {
    clusters: clusters.sort((a, b) => b.count - a.count),
    conflicts: conflicts.slice(0, 8),
  };
}

function buildGroundedContext(incidents: Incident[], resources: Resource[], pendingDuplicates: number) {
  const active = incidents.filter((i) => i.status !== 'Resolved');
  const pendingMedByRegion = new Map<string, number>();
  const verifiedByRegion = new Map<string, number>();
  const categoryCounts = new Map<string, number>();

  for (const inc of incidents) {
    categoryCounts.set(inc.category, (categoryCounts.get(inc.category) || 0) + 1);
    if (inc.verificationStatus === 'Verified') {
      verifiedByRegion.set(inc.region, (verifiedByRegion.get(inc.region) || 0) + 1);
    }
    if (inc.category === 'Medical Assistance' && inc.status !== 'Resolved' && inc.verificationStatus !== 'Verified') {
      pendingMedByRegion.set(inc.region, (pendingMedByRegion.get(inc.region) || 0) + 1);
    }
    if (inc.category === 'Medical Assistance' && inc.status !== 'Resolved' && pendingMedByRegion.size === 0) {
      pendingMedByRegion.set(inc.region, (pendingMedByRegion.get(inc.region) || 0));
    }
  }

  const shortages = computeResourceShortages(incidents, resources);
  const insufficient = shortages.filter((s) => s.severity !== 'NOMINAL');

  const topPendingMed = Array.from(pendingMedByRegion.entries()).sort((a, b) => b[1] - a[1]);
  const topVerified = Array.from(verifiedByRegion.entries()).sort((a, b) => b[1] - a[1]);
  const pendingVerifCount = incidents.filter(
    (i) => i.verificationStatus === 'Pending' || i.verificationStatus === 'Flagged'
  ).length;

  return {
    totalIncidents: incidents.length,
    activeIncidents: active.length,
    criticalActive: active.filter((i) => i.priorityRecommendation === 'CRITICAL').length,
    verifiedIncidents: incidents.filter((i) => i.verificationStatus === 'Verified').length,
    pendingVerificationCount: pendingVerifCount,
    pendingDuplicates,
    categoryCounts: Object.fromEntries(categoryCounts),
    topPendingMedicalRegions: topPendingMed.map(([region, count]) => ({ region, count })),
    topVerifiedRegions: topVerified.map(([region, count]) => ({ region, count })),
    shortages,
    insufficientResources: insufficient,
    latestIncidents: incidents.slice(0, 5).map((i) => ({
      id: i.id,
      title: i.title,
      region: i.region,
      state: i.state || 'Telangana',
      category: i.category,
      priority: i.priorityRecommendation,
      status: i.status,
      verification: i.verificationStatus,
    })),
  };
}

export async function generateAICommandSummary(
  incidents: Incident[],
  resources: Resource[],
  pendingDuplicates: number,
  preferDemoMode = true
): Promise<AICommandSummary> {
  const ctx = buildGroundedContext(incidents, resources, pendingDuplicates);
  const topRegion = ctx.topVerifiedRegions[0];
  const criticalShortages = ctx.shortages.filter((s) => s.severity === 'CRITICAL');

  const emergingPatterns: string[] = [];
  const sortedCats = Object.entries(ctx.categoryCounts).sort((a, b) => b[1] - a[1]);
  if (sortedCats[0]) {
    emergingPatterns.push(
      `Highest request concentration is in ${sortedCats[0][0]} (${sortedCats[0][1]} of ${ctx.totalIncidents} total reports).`
    );
  }
  if (topRegion) {
    emergingPatterns.push(
      `${topRegion.region} holds the largest verified cluster with ${topRegion.count} verified incident(s).`
    );
  }
  if (ctx.pendingDuplicates > 0) {
    emergingPatterns.push(
      `${ctx.pendingDuplicates} potential duplicate pair(s) await human review before linking.`
    );
  }
  if (ctx.criticalActive > 0) {
    emergingPatterns.push(
      `${ctx.criticalActive} active incident(s) carry a CRITICAL priority recommendation.`
    );
  }

  const recommendedActions: string[] = [];
  if (ctx.pendingVerificationCount > 0) {
    recommendedActions.push(
      `Review and verify ${ctx.pendingVerificationCount} pending/flagged incident report(s) in Rescue Coordination.`
    );
  }
  if (criticalShortages.length > 0) {
    recommendedActions.push(
      `Open Resource Optimisation Engine to address deficits in ${criticalShortages.map((s) => s.category).join(', ')}.`
    );
  }
  if (ctx.pendingDuplicates > 0) {
    recommendedActions.push(
      `Audit ${ctx.pendingDuplicates} flagged duplicate report pair(s) without discarding citizen submissions.`
    );
  }
  if (recommendedActions.length === 0) {
    recommendedActions.push('Continue monitoring incoming multilingual reports and responder mission statuses.');
  }

  let executiveSummary = `Current operational snapshot tracks ${ctx.totalIncidents} total report(s) (${ctx.activeIncidents} active, ${ctx.criticalActive} critical priority recommendations, ${ctx.verifiedIncidents} verified). ${
    criticalShortages.length > 0
      ? `Potential resource pressure detected for: ${criticalShortages.map((s) => `${s.category} (deficit ${s.deficitUnits})`).join(', ')}.`
      : 'All active categories currently have nominal resource coverage in the demonstration inventory.'
  } All figures are grounded strictly in active platform records.`;

  let mode: AICommandSummary['mode'] = 'grounded_local';

  if (!preferDemoMode && isGeminiLiveAvailable() && aiClient) {
    try {
      const interaction = await aiClient.interactions.create({
        model: MODEL_NAME,
        input: `Write a crisp 2-3 sentence disaster operations executive summary strictly using ONLY the JSON data below. Do not invent any statistics, locations, or external facts.\n${JSON.stringify(ctx)}`,
        system_instruction:
          'You are ReliefNet AI Command Centre. Be factual, concise, and transparent that this is decision-support analysis over application data.',
        store: false,
      });
      if (interaction.output_text?.trim()) {
        executiveSummary = interaction.output_text.trim();
        mode = 'gemini_live';
      }
    } catch {
      // Keep grounded local summary
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    mode,
    executiveSummary,
    emergingPatterns,
    shortages: ctx.shortages,
    pendingVerificationCount: ctx.pendingVerificationCount,
    recommendedActions,
    metricsSnapshot: {
      totalIncidents: ctx.totalIncidents,
      activeIncidents: ctx.activeIncidents,
      criticalActive: ctx.criticalActive,
      verifiedIncidents: ctx.verifiedIncidents,
      pendingDuplicates: ctx.pendingDuplicates,
    },
  };
}

export async function answerAICommandQuestion(
  question: string,
  incidents: Incident[],
  resources: Resource[],
  pendingDuplicates: number,
  preferDemoMode = true
): Promise<AICommandChatReply> {
  const ctx = buildGroundedContext(incidents, resources, pendingDuplicates);
  const q = question.toLowerCase();

  const groundedFacts: string[] = [
    `Total reports: ${ctx.totalIncidents} (${ctx.activeIncidents} active, ${ctx.verifiedIncidents} verified)`,
    `Pending verification: ${ctx.pendingVerificationCount}`,
    `Pending duplicates: ${ctx.pendingDuplicates}`,
  ];

  // Deterministic strictly grounded answer generator
  let answer = '';
  if (q.includes('medical') && (q.includes('pending') || q.includes('area') || q.includes('highest'))) {
    const pendingMed = incidents.filter(
      (i) => i.category === 'Medical Assistance' && i.status !== 'Resolved' && i.verificationStatus !== 'Verified'
    );
    if (pendingMed.length === 0) {
      const anyActiveMed = incidents.filter((i) => i.category === 'Medical Assistance' && i.status !== 'Resolved');
      answer =
        anyActiveMed.length > 0
          ? `There are currently 0 unverified pending Medical Assistance requests. However, ${anyActiveMed.length} verified active medical request(s) remain open in: ${Array.from(new Set(anyActiveMed.map((m) => m.region))).join(', ')}.`
          : 'There are currently no pending or active Medical Assistance requests in the dataset.';
    } else {
      const grouped = new Map<string, number>();
      pendingMed.forEach((m) => grouped.set(m.region, (grouped.get(m.region) || 0) + 1));
      const top = Array.from(grouped.entries()).sort((a, b) => b[1] - a[1]);
      answer = `${top[0][0]} currently has the highest number of pending Medical Assistance requests (${top[0][1]} of ${pendingMed.length} total pending).`;
    }
    groundedFacts.push(`Pending medical requests: ${pendingMed.length}`);
  } else if (q.includes('insufficient') || q.includes('shortage') || q.includes('resource')) {
    if (ctx.insufficientResources.length === 0) {
      answer =
        'Based on current active incident demand versus registered inventory, no resource category shows a quantitative deficit. Use the Resource Optimisation Engine to verify geographical distance and readiness constraints.';
    } else {
      answer = `Potentially insufficient resource categories right now: ${ctx.insufficientResources
        .map(
          (s) =>
            `${s.category} (demand ${s.demandUnits}, available ${s.availableUnits}, deficit ${s.deficitUnits} — ${s.severity})`
        )
        .join('; ')}.`;
      ctx.insufficientResources.forEach((s) =>
        groundedFacts.push(`${s.category}: ${s.availableUnits} avail / ${s.demandUnits} demand`)
      );
    }
  } else if (q.includes('verified') && (q.includes('region') || q.includes('concentration') || q.includes('highest'))) {
    if (ctx.topVerifiedRegions.length === 0) {
      answer = 'No incidents are currently marked Verified in the dataset.';
    } else {
      answer = `Regions with the highest concentration of verified incidents: ${ctx.topVerifiedRegions
        .slice(0, 4)
        .map((r) => `${r.region} (${r.count})`)
        .join(', ')}.`;
    }
  } else if (q.includes('summari') || q.includes('latest') || q.includes('recent')) {
    answer = `Latest ${ctx.latestIncidents.length} recorded incident(s): ${ctx.latestIncidents
      .map((i) => `${i.id} in ${i.region} [${i.category}, ${i.priority}, ${i.status}]`)
      .join(' · ')}.`;
  } else {
    answer = `Current data shows ${ctx.totalIncidents} total reports (${ctx.activeIncidents} active, ${ctx.criticalActive} critical priority recommendations, ${ctx.verifiedIncidents} verified, ${ctx.pendingVerificationCount} awaiting verification) and ${ctx.insufficientResources.length} resource category/categories flagged for potential pressure.`;
  }

  let mode: AICommandChatReply['mode'] = 'grounded_local';

  if (!preferDemoMode && isGeminiLiveAvailable() && aiClient) {
    try {
      const interaction = await aiClient.interactions.create({
        model: MODEL_NAME,
        input: `Question: ${question}\n\nVerified Application Data JSON:\n${JSON.stringify(ctx)}\n\nAnswer concisely in 2-4 sentences using ONLY facts in the JSON. Never invent statistics.`,
        system_instruction:
          'You are ReliefNet AI Command Assistant. Only answer from provided application records. State clearly when requested information is absent.',
        store: false,
      });
      if (interaction.output_text?.trim()) {
        answer = interaction.output_text.trim();
        mode = 'gemini_live';
      }
    } catch {
      // Fallback already populated
    }
  }

  return {
    answer,
    mode,
    groundedFacts,
    caveat: 'Decision-support summary grounded solely in current application records. Always verify operationally before dispatch.',
    answeredAt: new Date().toISOString(),
  };
}

/* ---------- Feature 3: Resource Optimisation Engine ---------- */
export function generateOptimizationPlan(
  strategy: OptimizationStrategy,
  incidents: Incident[],
  resources: Resource[]
): OptimizationPlan {
  const candidates = incidents
    .filter((i) => i.status !== 'Resolved' && i.verificationStatus !== 'Rejected')
    .sort((a, b) => {
      if (strategy === 'priority_first') {
        return PRIORITY_WEIGHT[b.priorityRecommendation] - PRIORITY_WEIGHT[a.priorityRecommendation];
      }
      if (strategy === 'nearest_distance') {
        return (a.verificationStatus === 'Verified' ? 0 : 1) - (b.verificationStatus === 'Verified' ? 0 : 1);
      }
      return (
        PRIORITY_WEIGHT[b.priorityRecommendation] +
        (b.verificationStatus === 'Verified' ? 1 : 0) -
        (PRIORITY_WEIGHT[a.priorityRecommendation] + (a.verificationStatus === 'Verified' ? 1 : 0))
      );
    });

  // Working copy of quantities so optimization doesn't mutate store until Admin approves!
  const remaining = new Map<string, number>();
  for (const r of resources) {
    if (r.availabilityStatus !== 'Offline' && r.quantity > 0) {
      remaining.set(r.id, r.quantity);
    }
  }

  const allocations: OptimizationAllocation[] = [];
  let covered = 0;
  const distValues: number[] = [];

  for (const inc of candidates) {
    const neededCat = CATEGORY_TO_PRIMARY_RESOURCE[inc.category] || 'Essential Supplies';
    const eligible = resources
      .filter((r) => (remaining.get(r.id) || 0) > 0 && r.availabilityStatus !== 'Offline')
      .map((r) => {
        const dist = calculateDistanceKm(inc.latitude, inc.longitude, r.latitude, r.longitude);
        const catMatch = r.category === neededCat ? 1 : 0.25;
        const prioW = PRIORITY_WEIGHT[inc.priorityRecommendation] / 4;
        const distScore = dist === null ? 0.5 : Math.max(0.05, 1 - dist / 120);
        const availBonus = r.availabilityStatus === 'Available' ? 1 : r.availabilityStatus === 'Limited' ? 0.65 : 0.3;

        let score = 0;
        if (strategy === 'priority_first') {
          score = catMatch * 42 + prioW * 35 + distScore * 13 + availBonus * 10;
        } else if (strategy === 'nearest_distance') {
          score = distScore * 50 + catMatch * 32 + availBonus * 10 + prioW * 8;
        } else {
          score = catMatch * 38 + distScore * 28 + prioW * 20 + availBonus * 14;
        }

        return { resource: r, dist, catMatch, score: Math.round(Math.min(99, score)) };
      })
      .sort((a, b) => b.score - a.score);

    const best = eligible[0];
    if (!best) continue;

    const availQty = remaining.get(best.resource.id) || 0;
    const allocQty =
      best.resource.category === 'Drinking Water' || best.resource.category === 'Food Supplies' || best.resource.category === 'Essential Supplies'
        ? Math.min(availQty, Math.max(20, (inc.peopleAffected || 4) * 3))
        : Math.min(availQty, 1);

    if (allocQty <= 0) continue;

    remaining.set(best.resource.id, availQty - allocQty);
    covered += 1;
    if (best.dist !== null) distValues.push(best.dist);

    const rationaleParts: string[] = [];
    rationaleParts.push(
      best.catMatch === 1 ? `exact category fit (${best.resource.category})` : `fallback standby (${best.resource.category})`
    );
    rationaleParts.push(`priority ${inc.priorityRecommendation}`);
    if (best.dist !== null) rationaleParts.push(`${best.dist} km distance`);
    rationaleParts.push(`strategy: ${strategy.replace('_', ' ')}`);

    allocations.push({
      id: createId('OPT'),
      incidentId: inc.id,
      incidentTitle: inc.title,
      incidentRegion: inc.region,
      incidentPriority: inc.priorityRecommendation,
      resourceId: best.resource.id,
      resourceName: best.resource.name,
      resourceCategory: best.resource.category,
      quantityToAllocate: allocQty,
      unit: best.resource.unit,
      distanceKm: best.dist,
      objectiveScore: best.score,
      explanation: `Recommended via ${rationaleParts.join(' · ')}. Human approval required before dispatch.`,
      status: 'Proposed',
    });
  }

  const avgDist =
    distValues.length > 0
      ? Math.round((distValues.reduce((s, d) => s + d, 0) / distValues.length) * 10) / 10
      : null;

  const shortages = computeResourceShortages(incidents, resources);
  const coveragePercent = candidates.length > 0 ? Math.round((covered / candidates.length) * 100) : 100;

  return {
    planId: createId('PLN'),
    strategy,
    generatedAt: new Date().toISOString(),
    totalAllocations: allocations.length,
    coveragePercent,
    averageDistanceKm: avgDist,
    shortages,
    allocations,
    explanation:
      strategy === 'priority_first'
        ? 'Weights critical and verified emergencies highest ahead of travel distance.'
        : strategy === 'nearest_distance'
          ? 'Minimises geographic distance between resource depots and incident coordinates.'
          : 'Balances priority severity, exact category match, depot distance, and availability.',
  };
}

/* ---------- Feature 2: Disaster Digital Twin ---------- */
export const SIMULATION_REGIONS: Record<
  string,
  {
    label: string;
    state: string;
    district: string;
    lat: number;
    lng: number;
    landmarks: string[];
  }
> = {
  hyderabad_musi: {
    label: 'Musi Basin Corridor (Telangana — Demo)',
    state: 'Telangana',
    district: 'Hyderabad',
    lat: 17.385,
    lng: 78.496,
    landmarks: ['Chaderghat Low Bridge', 'Amberpet Basin Lane', 'Moosarambagh Approach', 'Old City Ghat Road', 'Uppal Runoff Channel'],
  },
  kakinada_delta: {
    label: 'Kakinada Coastal Sector (Andhra Pradesh — Demo)',
    state: 'Andhra Pradesh',
    district: 'Kakinada',
    lat: 16.9891,
    lng: 82.2475,
    landmarks: ['Harbour Approach Road', 'Sarpavaram Junction', 'Coringa Creek Edge', 'Beach Road Shelter Zone', 'Port Colony'],
  },
  puri_coast: {
    label: 'Puri Cyclone Belt (Odisha — Demo)',
    state: 'Odisha',
    district: 'Puri',
    lat: 19.8135,
    lng: 85.8312,
    landmarks: ['Swargadwar Shoreline', 'Konark Marine Drive', 'Balia Panda Colony', 'Puri Station Road', 'Penthakota Ward'],
  },
  wayanad_hills: {
    label: 'Wayanad Highland Corridor (Kerala — Demo)',
    state: 'Kerala',
    district: 'Wayanad',
    lat: 11.6854,
    lng: 76.132,
    landmarks: ['Kalpetta Slope Road', 'Meppadi Estate Track', 'Vythiri Pass', 'Sulthan Bathery Link', 'Chooralmala Ridge'],
  },
};

export function createSimulationState(params: SimulationParams): SimulationState {
  const reg = SIMULATION_REGIONS[params.regionKey] || SIMULATION_REGIONS.hyderabad_musi;
  const maxSteps = 4;
  const severityScale = params.severityLevel;

  const affectedZones = [
    {
      id: `SIMZ-1`,
      name: `${reg.district} Core Impact Zone (Simulated)`,
      disasterType: params.disasterType,
      severity: severityScale >= 4 ? ('High' as const) : ('Moderate' as const),
      centerLat: reg.lat,
      centerLng: reg.lng,
      radiusMeters: 1600 + severityScale * 550,
      advisory: `Synthetic ${params.disasterType.toLowerCase()} severity level ${severityScale}/5 zone for exercise planning.`,
      isSimulated: true,
    },
    {
      id: `SIMZ-2`,
      name: `${reg.district} Outer Buffer Watch (Simulated)`,
      disasterType: params.disasterType,
      severity: 'Watch' as const,
      centerLat: reg.lat + 0.015,
      centerLng: reg.lng + 0.018,
      radiusMeters: 2400 + severityScale * 600,
      advisory: 'Synthetic perimeter buffer representing potential secondary disruption.',
      isSimulated: true,
    },
  ];

  const basePop = params.populationExposure;
  const resourceDemand: SimulationState['resourceDemand'] = [
    { category: 'Medical Teams', estimatedUnits: Math.max(2, Math.ceil(severityScale * 1.4)) },
    { category: 'Rescue Teams', estimatedUnits: Math.max(2, Math.ceil(severityScale * 1.6)) },
    { category: 'Drinking Water', estimatedUnits: Math.round(basePop * 18 * severityScale) },
    { category: 'Food Supplies', estimatedUnits: Math.round(basePop * 12 * severityScale) },
    { category: 'Temporary Shelters', estimatedUnits: Math.round(basePop * 8 * severityScale) },
    { category: 'Transportation', estimatedUnits: Math.max(2, Math.ceil(severityScale * 2)) },
  ];

  const infrastructureImpacts: SimulationState['infrastructureImpacts'] = [
    {
      name: `${reg.landmarks[0]} Crossing`,
      type: 'Bridge',
      estimatedStatus: severityScale >= 4 ? 'Disrupted' : 'At Risk',
      note: 'Synthetic disruption scenario — access restricted for low-clearance vehicles.',
    },
    {
      name: `${reg.district} District General Unit`,
      type: 'Hospital',
      estimatedStatus: severityScale >= 3 ? 'Monitoring' : 'At Risk',
      note: 'Synthetic generator backup and ambulance ingress watch.',
    },
    {
      name: `${reg.district} East 33kV Feeder`,
      type: 'Power Substation',
      estimatedStatus: severityScale >= 4 ? 'Disrupted' : 'At Risk',
      note: 'Simulated power isolation safety check.',
    },
    {
      name: `${reg.landmarks[3]} High School`,
      type: 'School Shelter',
      estimatedStatus: 'Monitoring',
      note: 'Designated staging shelter capacity check.',
    },
  ];

  const trendSeries = Array.from({ length: maxSteps + 1 }, (_, i) => ({
    hour: `T+${Math.round((params.durationHours / maxSteps) * i)}h`,
    cumulativeIncidents: Math.round((params.incidentCount / maxSteps) * i),
    estimatedDemand: Math.round(((basePop * 18 * severityScale) / maxSteps) * i),
  }));

  return {
    simulationId: createId('SIM'),
    status: 'running',
    step: 0,
    maxSteps,
    params,
    regionLabel: reg.label,
    stateName: reg.state,
    districtName: reg.district,
    centerLat: reg.lat,
    centerLng: reg.lng,
    affectedZones,
    generatedIncidentIds: [],
    resourceDemand,
    infrastructureImpacts,
    trendSeries,
    startedAt: new Date().toISOString(),
    disclaimer:
      'DEMONSTRATION SIMULATION ONLY: Synthetic disaster scenarios are generated for coordination training and are NOT scientifically validated forecasts.',
  };
}

/* ---------- Feature 8: Predictive Analytics ---------- */
export function buildPredictiveAnalytics(
  incidents: Incident[],
  resources: Resource[],
  horizonHours = 24
): PredictiveAnalyticsResponse {
  const total = incidents.length;
  const active = incidents.filter((i) => i.status !== 'Resolved').length;
  const baseDemand = Math.max(40, active * 32);

  // Simple linear drift estimate from observed historical ratio (clearly synthetic/illustrative)
  const hist = [
    Math.max(1, Math.round(total * 0.32)),
    Math.max(2, Math.round(total * 0.54)),
    Math.max(3, Math.round(total * 0.76)),
    total,
  ];
  const slope = (hist[3] - hist[0]) / 3;
  const steps = horizonHours >= 72 ? 4 : horizonHours >= 48 ? 3 : 2;
  const stepHours = Math.round(horizonHours / steps);

  const series: PredictiveAnalyticsResponse['series'] = [
    { label: '-18h', historicalIncidents: hist[0], predictedIncidents: null, lowerBound: null, upperBound: null, demandUnits: Math.round(baseDemand * 0.45) },
    { label: '-12h', historicalIncidents: hist[1], predictedIncidents: null, lowerBound: null, upperBound: null, demandUnits: Math.round(baseDemand * 0.68) },
    { label: '-6h', historicalIncidents: hist[2], predictedIncidents: null, lowerBound: null, upperBound: null, demandUnits: Math.round(baseDemand * 0.85) },
    { label: 'Now', historicalIncidents: hist[3], predictedIncidents: hist[3], lowerBound: hist[3], upperBound: hist[3], demandUnits: baseDemand },
  ];

  for (let i = 1; i <= steps; i += 1) {
    const projected = Math.max(hist[3], Math.round(hist[3] + slope * i * 0.75));
    const uncertainty = Math.max(1, Math.round(i * (1.2 + slope * 0.25)));
    series.push({
      label: `+${i * stepHours}h`,
      historicalIncidents: null,
      predictedIncidents: projected,
      lowerBound: Math.max(hist[3], projected - uncertainty),
      upperBound: projected + uncertainty,
      demandUnits: Math.round(baseDemand + (projected - hist[3]) * 30),
    });
  }

  const regMap = new Map<string, { state: string; count: number }>();
  for (const inc of incidents) {
    const cur = regMap.get(inc.region) || { state: inc.state || 'Telangana', count: 0 };
    cur.count += 1;
    regMap.set(inc.region, cur);
  }

  const regionalRisk = Array.from(regMap.entries())
    .map(([region, info]) => {
      const projected = Math.max(info.count, Math.round(info.count * (1 + 0.18 * steps)));
      const band = Math.max(1, Math.round(projected * 0.2));
      return {
        region,
        state: info.state,
        historicalCount: info.count,
        projectedCount: projected,
        uncertaintyRange: `${Math.max(info.count, projected - band)}–${projected + band}`,
      };
    })
    .sort((a, b) => b.projectedCount - a.projectedCount);

  return {
    horizonHours,
    modelMethod: 'Linear trend + illustrative uncertainty envelope (demonstration statistical baseline)',
    generatedAt: new Date().toISOString(),
    disclaimer:
      'HISTORICAL VS PREDICTED: Dotted values and uncertainty bands are synthetic statistical projections from demonstration data — NOT real-world disaster forecasts.',
    series,
    regionalRisk,
    shortageProjections: computeResourceShortages(incidents, resources),
  };
}
