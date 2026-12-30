import { GoogleGenAI } from '@google/genai';
import type {
  AIAnalysisResult,
  DisasterType,
  DuplicateReport,
  EmergencyCategory,
  GeneratedRescueAlert,
  Incident,
  PriorityLevel,
  RescueTeamContact,
  Resource,
  ResourceCategory,
  ResourceRecommendation,
  SupportedLanguage,
} from '../src/types/domain.ts';
import { createId } from './security.ts';

const MODEL_NAME = 'gemini-helium';

const aiClient = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

// Audio transcription requires v1beta (SDK 3.0+ defaults to v1).
const audioAiClient = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

export function isGeminiLiveAvailable(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 10 && aiClient);
}

const VALID_CATEGORIES: EmergencyCategory[] = [
  'Medical Assistance',
  'Food and Water',
  'Rescue Assistance',
  'Shelter',
  'Transportation',
  'Infrastructure Damage',
  'General Assistance',
];

const VALID_PRIORITIES: PriorityLevel[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

// Haversine distance in kilometers
export function calculateDistanceKm(
  lat1: number | null,
  lon1: number | null,
  lat2: number | null,
  lon2: number | null
): number | null {
  if (lat1 === null || lon1 === null || lat2 === null || lon2 === null) return null;
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function detectScriptLanguage(text: string, hint?: SupportedLanguage): SupportedLanguage | 'mixed' {
  const hasTelugu = /[\u0C00-\u0C7F]/.test(text);
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const hasLatin = /[a-zA-Z]/.test(text);

  if ((hasTelugu && hasLatin) || (hasDevanagari && hasLatin)) return 'mixed';
  if (hasTelugu) return 'te';
  if (hasDevanagari) return 'hi';
  return hint || 'en';
}

function extractExplicitPeopleCount(text: string): number | null {
  const numericPatterns = [
    /(\d{1,4})\s*(?:people|persons|families|family members|children|elders|patients|residents|villagers|लोग|व्यक्ति|परिवार|మంది|ప్రజలు)/i,
    /(?:family of|group of|about|around|nearly|approximately)\s*(\d{1,4})/i,
  ];
  for (const pat of numericPatterns) {
    const m = text.match(pat);
    if (m && m[1]) {
      const n = Number(m[1]);
      if (n > 0 && n <= 5000) return n;
    }
  }
  if (/my family|our family|with family|మేము కుటుంబంతో|मेरा परिवार/i.test(text)) {
    return null; // Explicitly unclear exact count — do not invent
  }
  return null;
}

function extractExplicitLocation(text: string, suppliedLocation?: string | null): string | null {
  if (suppliedLocation && suppliedLocation.trim().length >= 3) {
    return suppliedLocation.trim();
  }
  const patterns = [
    /\b(?:at|near|in|behind|beside|opposite)\s+([A-Z][A-Za-z0-9\s-]{2,36}(?:Road|Rd|Colony|Nagar|Area|District|Bridge|Street|Junction|Ward|Village|Town|Hospital|School|Sector|Layout|Market)?)/,
    /\b(Secunderabad|LB Nagar|Uppal|Musi Basin|Kukatpally|Amberpet|Kakinada|Vijayawada|Guntur|Warangal|Visakhapatnam|Nalgonda|Khammam|Kurnool|Alwal|Dilsukhnagar)\b/i,
  ];
  for (const pat of patterns) {
    const m = text.match(pat);
    if (m && m[1]) {
      const candidate = m[1].trim();
      const genericNoise = /^(a flooded|the road|flooded area|water|danger|home|house|my house|outside)$/i;
      if (!genericNoise.test(candidate) && candidate.length >= 4) {
        return candidate;
      }
    }
  }
  return null; // Never invent a location
}

// Local transparent NLP fallback (English, Hindi, Telugu keywords)
export function analyzeLocally(input: {
  text: string;
  locationText?: string | null;
  disasterType?: DisasterType;
  peopleAffected?: number | null;
  language?: SupportedLanguage;
  fallbackReason?: string;
}): AIAnalysisResult {
  const text = input.text.trim();
  const lower = text.toLowerCase();

  const scores: Record<EmergencyCategory, number> = {
    'Medical Assistance': 0,
    'Food and Water': 0,
    'Rescue Assistance': 0,
    Shelter: 0,
    Transportation: 0,
    'Infrastructure Damage': 0,
    'General Assistance': 0.2,
  };

  const medicalKw = [
    'medical', 'doctor', 'hospital', 'ambulance', 'injur', 'bleeding', 'unconscious', 'oxygen',
    'insulin', 'medicine', 'pregnant', 'fever', 'heart', 'breathing', 'dialysis', 'first aid',
    'डॉक्टर', 'दवा', 'चिकित्सा', 'अस्पताल', 'घायल', 'गर्भवती', 'एम्बुलेंस',
    'వైద్యం', 'మందులు', 'ఆసుపత్రి', 'గాయం', 'గర్భిణి', 'అంబులెన్స్', 'డాక్టర్',
  ];
  const waterFoodKw = [
    'water', 'drinking', 'food', 'hungry', 'ration', 'milk', 'starving', 'thirsty', 'clean water',
    'पानी', 'पीने', 'खाना', 'भोजन', 'राशन', 'दूध',
    'నీరు', 'మంచినీరు', 'తాగునీరు', 'ఆహారం', 'భోజనం', 'పాలు',
  ];
  const rescueKw = [
    'stranded', 'trapped', 'rescue', 'boat', 'rooftop', 'drowning', 'rising water', 'stuck',
    'evacuat', 'landslide', 'collapsed', 'buried', 'swept', 'help us', 'save',
    'फंसे', 'बचाव', 'नाव', 'छत', 'डूब', 'मदद', 'बचाओ', 'मलबे',
    'చిక్కుకు', 'రక్షణ', 'పడవ', 'పైకప్పు', 'మునిగి', 'సహాయం', 'కాపాడండి',
  ];
  const shelterKw = [
    'shelter', 'homeless', 'roof', 'tent', 'camp', 'sleep', 'night', 'displaced', 'blanket',
    'आश्रय', 'शिविर', 'टेंट', 'घर गिर', 'कंबल',
    'ఆశ్రయం', 'శిబిరం', 'నిరాశ్రయుల', 'దుప్పట్లు', 'ఇల్లు కూలి',
  ];
  const transportKw = [
    'transport', 'vehicle', 'bus', 'truck', 'road blocked', 'wheelchair', 'pickup', 'shift',
    'परिवहन', 'वाहन', 'गाड़ी', 'बस', 'रास्ता बंद',
    'రవాణా', 'వాహనం', 'బస్సు', 'రోడ్డు మూసుకు',
  ];
  const infraKw = [
    'power', 'electricity', 'pole', 'wire', 'bridge', 'collapsed', 'damaged', 'road crack',
    'transformer', 'sewage', 'pipeline', 'signal', 'flooded road', 'water has entered', 'flooding near',
    'बिजली', 'पुल', 'सड़क', 'खंभा', 'पाइपलाइन', 'नुकसान',
    'విద్యుత్', 'వంతెన', 'రోడ్డు', 'స్తంభం', 'నష్టం', 'నీళ్లు వచ్చాయి',
  ];

  const countHits = (kws: string[]) => kws.reduce((sum, kw) => sum + (lower.includes(kw.toLowerCase()) ? 1 : 0), 0);

  scores['Medical Assistance'] += countHits(medicalKw) * 1.4;
  scores['Food and Water'] += countHits(waterFoodKw) * 1.1;
  scores['Rescue Assistance'] += countHits(rescueKw) * 1.3;
  scores.Shelter += countHits(shelterKw) * 1.1;
  scores.Transportation += countHits(transportKw) * 1.0;
  scores['Infrastructure Damage'] += countHits(infraKw) * 1.05;

  const ranked = (Object.entries(scores) as Array<[EmergencyCategory, number]>).sort((a, b) => b[1] - a[1]);
  const primaryCategory = ranked[0][1] >= 0.9 ? ranked[0][0] : 'General Assistance';

  const additionalNeeds: string[] = [];
  for (const [cat, score] of ranked.slice(1)) {
    if (score >= 1.0 && cat !== 'General Assistance') {
      additionalNeeds.push(cat);
    }
  }
  if (lower.includes('drinking water') || lower.includes('clean water') || lower.includes('మంచినీరు') || lower.includes('पीने का पानी')) {
    if (primaryCategory !== 'Food and Water' && !additionalNeeds.includes('Drinking Water')) {
      additionalNeeds.unshift('Drinking Water');
    }
  }

  const location = extractExplicitLocation(text, input.locationText);
  const peopleAffected =
    typeof input.peopleAffected === 'number' && input.peopleAffected > 0
      ? input.peopleAffected
      : extractExplicitPeopleCount(text);

  const urgentLifeSafety = /unconscious|drowning|bleeding|trapped|collapsed|chest pain|oxygen|pregnant|rooftop|rising fast|डूब|बेहोश|మునిగి|శ్వాస/i.test(text);
  const hasMedical = scores['Medical Assistance'] >= 1.4;
  const hasRescue = scores['Rescue Assistance'] >= 1.3;
  const multiplePeople = (peopleAffected !== null && peopleAffected >= 4) || /family|children|elderly|babies|infants|villagers|patients|परिवार|बच्चे|बुजुर्ग|కుటుంబం|పిల్లలు|వృద్ధులు/i.test(text);

  let priority: PriorityLevel = 'LOW';
  const reasons: string[] = [];

  if (urgentLifeSafety || (hasMedical && hasRescue)) {
    priority = 'CRITICAL';
    reasons.push('explicit life-safety or combined medical and rescue indicators detected');
  } else if (hasMedical || (hasRescue && multiplePeople)) {
    priority = 'HIGH';
    if (hasMedical) reasons.push('request mentions medical assistance requirements');
    if (hasRescue) reasons.push('active rescue/stranding indicators present');
    if (multiplePeople) reasons.push('multiple affected individuals or vulnerable group mentioned');
  } else if (hasRescue || scores['Food and Water'] >= 1.1 || scores.Shelter >= 1.1 || scores['Infrastructure Damage'] >= 1.05) {
    priority = 'MEDIUM';
    reasons.push(`request indicates ${primaryCategory.toLowerCase()} need requiring coordinated review`);
  } else {
    priority = 'LOW';
    reasons.push('limited urgency indicators in text; manual verification recommended before prioritizing');
  }

  const keyDetails: string[] = [];
  if (input.disasterType) keyDetails.push(`Reported disaster context: ${input.disasterType}`);
  if (hasMedical) keyDetails.push('Medical assistance requested');
  if (hasRescue) keyDetails.push('Stranded / evacuation language detected');
  if (scores['Food and Water'] >= 1.1) keyDetails.push('Food or drinking water need detected');
  if (multiplePeople) keyDetails.push('Multiple people or vulnerable members referenced');
  if (keyDetails.length === 0) keyDetails.push('Insufficient structured cues extracted from message');

  const missingInformation: string[] = [];
  if (!location) missingInformation.push('Exact location, landmark, or GPS coordinates not provided');
  if (peopleAffected === null) missingInformation.push('Confirmed headcount of affected individuals missing');
  if (hasMedical && !/injur|oxygen|insulin|fever|pregnant|bleeding|dialysis|medicine|घायल|మందులు/i.test(lower)) {
    missingInformation.push('Specific medical condition or supplies needed is unclear');
  }
  if (!/phone|call|contact|number|mobile|संपर्क|ఫోన్/i.test(lower)) {
    missingInformation.push('Secondary contact method or landmark confirmation recommended');
  }

  const topScore = ranked[0][1];
  const confidenceRaw = Math.min(0.92, Math.max(0.42, 0.45 + topScore * 0.14 - (text.length < 25 ? 0.12 : 0)));
  const confidence = Math.round(confidenceRaw * 100) / 100;

  let uncertaintyNote: string | null = null;
  if (confidence < 0.65 || !location) {
    uncertaintyNote =
      !location && confidence < 0.65
        ? 'Low classification confidence and missing location. Human dispatcher review is required before assignment.'
        : !location
          ? 'Location was not explicitly provided in the message and was intentionally left null.'
          : 'Classification confidence is moderate; verify details directly with the reporter.';
  }

  return {
    category: primaryCategory,
    additional_needs: Array.from(new Set(additionalNeeds)).slice(0, 4),
    priority_recommendation: priority,
    priority_reasoning: `${priority.charAt(0) + priority.slice(1).toLowerCase()} priority recommended because ${reasons.join('; ')}. Human verification required.`,
    location,
    people_affected: peopleAffected,
    key_details: keyDetails,
    missing_information: missingInformation,
    confidence,
    uncertainty_note: uncertaintyNote,
    requires_human_verification: true,
    detected_language: detectScriptLanguage(text, input.language),
    analysis_mode: 'demo_fallback',
    model_used: 'local-nlp-rules-fallback',
    fallback_reason: input.fallbackReason || 'External Gemini API key not configured or demonstration mode enabled.',
    analyzed_at: new Date().toISOString(),
  };
}

export async function analyzeEmergencyReport(input: {
  text: string;
  locationText?: string | null;
  disasterType?: DisasterType;
  peopleAffected?: number | null;
  language?: SupportedLanguage;
  preferDemoMode?: boolean;
}): Promise<AIAnalysisResult> {
  if (input.preferDemoMode || !isGeminiLiveAvailable() || !aiClient) {
    return analyzeLocally({
      ...input,
      fallbackReason: input.preferDemoMode
        ? 'Demonstration mode is active — using local NLP classification fallback.'
        : 'GEMINI_API_KEY is not configured on the server — using clearly labelled local NLP fallback.',
    });
  }

  try {
    const prompt = [
      'Analyze this citizen disaster emergency report for decision-support triage.',
      'Strict safety rules:',
      '- Never invent a location. If no explicit place/landmark/address is in the text or supplied field, set location to null.',
      '- Never assume a medical emergency if medical need is not stated.',
      '- Never invent a number of people affected; return null if not explicitly provided.',
      '- Set requires_human_verification to true always.',
      '- Output priority_reasoning in plain English explaining why the priority is recommended as a decision-support suggestion.',
      `Supplied disaster type: ${input.disasterType || 'Not specified'}`,
      `Supplied location field: ${input.locationText || 'Not provided'}`,
      `Supplied people count: ${input.peopleAffected ?? 'Not provided'}`,
      `Message language hint: ${input.language || 'auto'}`,
      `Report text: """${input.text.slice(0, 2000)}"""`,
    ].join('\n');

    const interaction = await aiClient.interactions.create({
      model: MODEL_NAME,
      input: prompt,
      system_instruction:
        'You are ReliefNet AI, a cautious humanitarian disaster triage decision-support classifier supporting English, Hindi, and Telugu inputs. Return only structured JSON adhering strictly to the schema. Do not fabricate facts, locations, or medical diagnoses.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              enum: VALID_CATEGORIES,
            },
            additional_needs: {
              type: 'array',
              items: { type: 'string' },
            },
            priority_recommendation: {
              type: 'string',
              enum: VALID_PRIORITIES,
            },
            priority_reasoning: { type: 'string' },
            location: { type: ['string', 'null'] },
            people_affected: { type: ['integer', 'null'] },
            key_details: {
              type: 'array',
              items: { type: 'string' },
            },
            missing_information: {
              type: 'array',
              items: { type: 'string' },
            },
            confidence: { type: 'number' },
            uncertainty_note: { type: ['string', 'null'] },
            detected_language: { type: 'string', enum: ['en', 'hi', 'te', 'mixed'] },
          },
          required: [
            'category',
            'additional_needs',
            'priority_recommendation',
            'priority_reasoning',
            'location',
            'people_affected',
            'key_details',
            'missing_information',
            'confidence',
            'uncertainty_note',
            'detected_language',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error('Empty response received from Gemini Interactions API.');
    }
    const parsed = JSON.parse(rawText) as Record<string, unknown>;

    const category = VALID_CATEGORIES.includes(parsed.category as EmergencyCategory)
      ? (parsed.category as EmergencyCategory)
      : 'General Assistance';
    const priority = VALID_PRIORITIES.includes(parsed.priority_recommendation as PriorityLevel)
      ? (parsed.priority_recommendation as PriorityLevel)
      : 'MEDIUM';
    const confidence =
      typeof parsed.confidence === 'number'
        ? Math.min(0.99, Math.max(0.1, Math.round(parsed.confidence * 100) / 100))
        : 0.7;

    return {
      category,
      additional_needs: Array.isArray(parsed.additional_needs)
        ? parsed.additional_needs.map(String).slice(0, 5)
        : [],
      priority_recommendation: priority,
      priority_reasoning:
        typeof parsed.priority_reasoning === 'string' && parsed.priority_reasoning.trim()
          ? parsed.priority_reasoning.trim()
          : 'Priority recommendation derived from emergency text; requires human review.',
      location:
        typeof parsed.location === 'string' && parsed.location.trim().length > 0
          ? parsed.location.trim()
          : input.locationText?.trim() || null,
      people_affected:
        typeof parsed.people_affected === 'number' && parsed.people_affected > 0
          ? Math.round(parsed.people_affected)
          : input.peopleAffected ?? null,
      key_details: Array.isArray(parsed.key_details) ? parsed.key_details.map(String).slice(0, 6) : [],
      missing_information: Array.isArray(parsed.missing_information)
        ? parsed.missing_information.map(String).slice(0, 6)
        : [],
      confidence,
      uncertainty_note:
        typeof parsed.uncertainty_note === 'string' && parsed.uncertainty_note.trim()
          ? parsed.uncertainty_note.trim()
          : null,
      requires_human_verification: true,
      detected_language: (['en', 'hi', 'te', 'mixed'].includes(String(parsed.detected_language))
        ? parsed.detected_language
        : detectScriptLanguage(input.text, input.language)) as SupportedLanguage | 'mixed',
      analysis_mode: 'gemini_live',
      model_used: MODEL_NAME,
      fallback_reason: null,
      analyzed_at: new Date().toISOString(),
    };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : 'Upstream AI error';
    console.warn('[ReliefNet AI] Gemini call failed, returning clearly labeled local fallback:', errMsg);
    return analyzeLocally({
      ...input,
      fallbackReason: `Gemini API unavailable (${errMsg.slice(0, 120)}). Displayed result uses the local NLP fallback.`,
    });
  }
}

// Duplicate detection using lexical similarity + category + geo distance + reporting time.
const STOP_WORDS = new Set([
  'the', 'is', 'at', 'in', 'on', 'a', 'an', 'of', 'to', 'and', 'or', 'for', 'with', 'we',
  'are', 'our', 'has', 'have', 'been', 'near', 'area', 'there', 'here', 'from', 'by', 'this', 'that',
]);

function normalizeTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP_WORDS.has(t));
}

function synonymExpand(tokens: string[]): Set<string> {
  const expanded = new Set(tokens);
  const groups = [
    ['flood', 'flooding', 'flooded', 'water', 'submerged', 'waterlogging', 'entered'],
    ['road', 'street', 'highway', 'main', 'lane'],
    ['rescue', 'trapped', 'stranded', 'stuck', 'boat'],
    ['medical', 'doctor', 'hospital', 'ambulance', 'injury', 'medicine'],
    ['food', 'water', 'drinking', 'ration', 'hungry'],
    ['shelter', 'camp', 'tent', 'homeless', 'roof'],
    ['power', 'electricity', 'wire', 'pole', 'blackout'],
  ];
  for (const tok of tokens) {
    for (const grp of groups) {
      if (grp.some((g) => tok.includes(g) || g.includes(tok))) {
        grp.forEach((g) => expanded.add(g));
      }
    }
  }
  return expanded;
}

export function detectDuplicatesForIncident(
  candidate: Incident,
  existingIncidents: Incident[],
  threshold = 0.52,
  maxDistanceKm = 6
): DuplicateReport[] {
  const results: DuplicateReport[] = [];
  const candRaw = normalizeTokens(`${candidate.title} ${candidate.description} ${candidate.locationText || ''}`);
  const candExpanded = synonymExpand(candRaw);
  const candTime = new Date(candidate.createdAt).getTime();

  for (const other of existingIncidents) {
    if (other.id === candidate.id || other.status === 'Resolved') continue;

    const otherRaw = normalizeTokens(`${other.title} ${other.description} ${other.locationText || ''}`);
    const otherExpanded = synonymExpand(otherRaw);

    const sharedExact = candRaw.filter((t) => otherRaw.includes(t));
    const unionExpanded = new Set([...candExpanded, ...otherExpanded]);
    let intersectExpanded = 0;
    for (const t of candExpanded) {
      if (otherExpanded.has(t)) intersectExpanded += 1;
    }

    const textSimilarity = unionExpanded.size > 0 ? intersectExpanded / unionExpanded.size : 0;
    const categoryMatch = candidate.category === other.category;
    const distanceKm = calculateDistanceKm(
      candidate.latitude,
      candidate.longitude,
      other.latitude,
      other.longitude
    );
    const timeDeltaMinutes = Math.round(Math.abs(candTime - new Date(other.createdAt).getTime()) / 60000);

    let geoBoost = 0;
    if (distanceKm !== null) {
      if (distanceKm <= 1.5) geoBoost = 0.25;
      else if (distanceKm <= maxDistanceKm) geoBoost = 0.14;
      else geoBoost = -0.15;
    }

    const categoryBoost = categoryMatch ? 0.15 : 0;
    const timeBoost = timeDeltaMinutes <= 180 ? 0.1 : timeDeltaMinutes <= 720 ? 0.04 : -0.08;

    const combined = Math.min(0.98, Math.max(0, textSimilarity * 0.65 + geoBoost + categoryBoost + timeBoost));
    const score = Math.round(combined * 100) / 100;

    if (score >= threshold && (sharedExact.length >= 2 || (distanceKm !== null && distanceKm <= 2.5 && categoryMatch))) {
      const uniqueTerms = Array.from(new Set(sharedExact)).slice(0, 6);
      const parts: string[] = [];
      if (categoryMatch) parts.push(`same category (${candidate.category})`);
      if (distanceKm !== null) parts.push(`${distanceKm} km apart`);
      if (uniqueTerms.length > 0) parts.push(`shared terms: ${uniqueTerms.join(', ')}`);
      parts.push(`reported ${timeDeltaMinutes} min apart`);

      results.push({
        id: createId('DUP'),
        incidentId: candidate.id,
        potentialDuplicateId: other.id,
        similarityScore: score,
        textSimilarity: Math.round(textSimilarity * 100) / 100,
        distanceKm,
        timeDeltaMinutes,
        categoryMatch,
        sharedTerms: uniqueTerms,
        reason: `Potential overlap flagged: ${parts.join('; ')}. Requires human review before linking.`,
        reviewStatus: 'Pending Review',
        reviewedBy: null,
        reviewedAt: null,
        createdAt: new Date().toISOString(),
      });
    }
  }

  return results.sort((a, b) => b.similarityScore - a.similarityScore);
}

const CATEGORY_TO_RESOURCE_MAP: Record<EmergencyCategory, ResourceCategory[]> = {
  'Medical Assistance': ['Medical Teams', 'Essential Supplies', 'Transportation'],
  'Food and Water': ['Drinking Water', 'Food Supplies', 'Essential Supplies'],
  'Rescue Assistance': ['Rescue Teams', 'Transportation', 'Medical Teams'],
  Shelter: ['Temporary Shelters', 'Essential Supplies', 'Food Supplies'],
  Transportation: ['Transportation', 'Rescue Teams'],
  'Infrastructure Damage': ['Rescue Teams', 'Transportation', 'Essential Supplies'],
  'General Assistance': ['Essential Supplies', 'Food Supplies', 'Drinking Water'],
};

export function recommendResourcesForIncident(
  incident: Incident,
  resources: Resource[]
): ResourceRecommendation[] {
  const preferred = CATEGORY_TO_RESOURCE_MAP[incident.category] || ['Essential Supplies'];
  const recommendations: ResourceRecommendation[] = [];

  for (const res of resources) {
    if (res.availabilityStatus === 'Offline' || res.quantity <= 0) continue;

    const categoryIndex = preferred.indexOf(res.category);
    const categoryAligned = categoryIndex === 0;
    const partialAlign = categoryIndex > 0;
    const distanceKm = calculateDistanceKm(
      incident.latitude,
      incident.longitude,
      res.latitude,
      res.longitude
    );

    let score = 0;
    if (categoryAligned) score += 50;
    else if (partialAlign) score += 26;
    else score += 8;

    if (res.availabilityStatus === 'Available') score += 22;
    else if (res.availabilityStatus === 'Limited') score += 12;
    else score += 4;

    if (distanceKm !== null) {
      if (distanceKm <= 3) score += 25;
      else if (distanceKm <= 8) score += 18;
      else if (distanceKm <= 20) score += 10;
      else score += 3;
    } else {
      score += 8;
    }

    const matchScore = Math.min(99, Math.round(score));
    const reasonParts: string[] = [];
    if (categoryAligned) reasonParts.push(`direct match for ${incident.category}`);
    else if (partialAlign) reasonParts.push(`supporting resource for ${incident.category}`);
    else reasonParts.push(`general standby resource`);

    if (distanceKm !== null) reasonParts.push(`${distanceKm} km from incident coordinates`);
    reasonParts.push(`${res.quantity} ${res.unit} ${res.availabilityStatus.toLowerCase()}`);

    recommendations.push({
      resource: res,
      matchScore,
      distanceKm,
      categoryAligned: categoryAligned || partialAlign,
      reason: `Suggested because: ${reasonParts.join(', ')}. Confirmation by an authorised admin required.`,
    });
  }

  return recommendations.sort((a, b) => b.matchScore - a.matchScore).slice(0, 6);
}

function formatAlertTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return iso;
  }
}

export function buildRescueAlertTemplate(
  incident: Incident,
  contact: RescueTeamContact,
  sender: { name: string; role: string; organization?: string }
): string {
  const priority = incident.priorityRecommendation;
  const location = incident.locationText
    ? `${incident.locationText} (${incident.region}${incident.state ? `, ${incident.state}` : ''})`
    : `${incident.region}${incident.state ? `, ${incident.state}` : ''} — exact landmark pending confirmation`;
  const reportedAt = formatAlertTimestamp(incident.createdAt);
  const additionalNeeds =
    incident.aiAnalysis?.additional_needs?.length > 0
      ? `, ${incident.aiAnalysis.additional_needs.join(', ')}`
      : '';
  const peopleLine = incident.peopleAffected
    ? `${incident.peopleAffected} person(s) reported affected`
    : 'Exact headcount not yet confirmed';
  const responderLine = incident.assignedResponderName
    ? incident.assignedResponderName
    : `${sender.name} (Coordinating Responder)`;

  const headerByPriority: Record<PriorityLevel, { banner: string; closing: string }> = {
    CRITICAL: {
      banner: 'URGENT CRITICAL DISASTER ALERT — IMMEDIATE DISPATCH REVIEW REQUESTED',
      closing:
        'Action Requested: Immediate human review and field team readiness confirmation required. Acknowledge receipt in ReliefNet AI as soon as possible.',
    },
    HIGH: {
      banner: 'HIGH-PRIORITY RESCUE ASSISTANCE REQUEST',
      closing:
        'Action Requested: Prioritise assessment and coordinate available rescue/medical unit assignment promptly. Please confirm team ETA.',
    },
    MEDIUM: {
      banner: 'STANDARD DISASTER ASSISTANCE NOTIFICATION',
      closing:
        'Action Requested: Schedule coordinated field assistance with local relief partners and update ReliefNet status once assigned.',
    },
    LOW: {
      banner: 'ROUTINE DISASTER SUPPORT NOTIFICATION',
      closing:
        'Action Requested: Log for routine follow-up during the next operational dispatch cycle.',
    },
  };

  const tone = headerByPriority[priority] || headerByPriority.MEDIUM;

  return [
    `[${tone.banner}]`,
    `To: ${contact.name} (${contact.designation} · ${contact.team})`,
    '',
    `Incident ID: ${incident.id}`,
    `Priority Level: ${priority} (Admin Verified: ${incident.verificationStatus})`,
    `Category: ${incident.category}`,
    `Disaster Type: ${incident.disasterType}`,
    `Location: ${location}`,
    `People Affected: ${peopleLine}`,
    `Required Assistance: ${incident.category}${additionalNeeds}`,
    `Reported Time: ${reportedAt}`,
    '',
    `Situation Description:`,
    `${incident.description}`,
    '',
    `Assigned Responder: ${responderLine}`,
    `Sent By: ${sender.name} (${sender.role.toUpperCase()}${sender.organization ? ` · ${sender.organization}` : ''})`,
    '',
    tone.closing,
    '',
    'Notice: Prepared inside ReliefNet AI decision-support platform (Demonstration Alert — human verification required before field dispatch).',
  ].join('\n');
}

export async function generateRescueAlertMessage(
  incident: Incident,
  contact: RescueTeamContact,
  sender: { name: string; role: string; organization?: string },
  preferDemoMode?: boolean
): Promise<GeneratedRescueAlert> {
  const baseMessage = buildRescueAlertTemplate(incident, contact, sender);
  const now = new Date().toISOString();

  if (preferDemoMode || !isGeminiLiveAvailable() || !aiClient) {
    return {
      incidentId: incident.id,
      priority: incident.priorityRecommendation,
      message: baseMessage,
      mode: 'template_fallback',
      generatedAt: now,
    };
  }

  try {
    const interaction = await aiClient.interactions.create({
      model: MODEL_NAME,
      input: [
        'Rewrite this disaster coordination message for clarity and conciseness for WhatsApp/Email transmission to a Rescue Team Coordinator.',
        'Strict rules:',
        '- Preserve EVERY factual field exactly: Incident ID, Priority Level, Category, Location, People Affected, Required Assistance, Reported Time, Assigned Responder, Sent By.',
        '- Do NOT invent any ETA, phone number, resource count, or medical diagnosis.',
        '- Keep the tone appropriate to the priority level (CRITICAL = urgent, HIGH = high priority, MEDIUM = standard, LOW = routine).',
        '- Keep the short demonstration/human-verification disclaimer at the end.',
        '- Return plain text only (no markdown headings or backticks).',
        '',
        baseMessage,
      ].join('\n'),
      system_instruction:
        'You are ReliefNet AI, an emergency coordination message assistant. Format crisp, accurate, human-reviewed rescue notifications without fabricating details.',
      store: false,
    });

    const polished = interaction.output_text?.trim();
    if (!polished || !polished.includes(incident.id)) {
      throw new Error('Model response omitted required Incident ID.');
    }

    return {
      incidentId: incident.id,
      priority: incident.priorityRecommendation,
      message: polished,
      mode: 'gemini_live',
      generatedAt: now,
    };
  } catch (err) {
    console.warn(
      '[ReliefNet AI] Rescue alert live wording fallback:',
      err instanceof Error ? err.message : 'Unknown error'
    );
    return {
      incidentId: incident.id,
      priority: incident.priorityRecommendation,
      message: baseMessage,
      mode: 'template_fallback',
      generatedAt: now,
    };
  }
}

export async function transcribeAudioClip(input: {
  audioBase64: string;
  mimeType: string;
  language?: SupportedLanguage;
}): Promise<{ transcript: string; mode: 'gemini_transcribe' }> {
  if (!isGeminiLiveAvailable() || !audioAiClient) {
    throw new Error('Server speech transcription is not configured (GEMINI_API_KEY missing).');
  }

  const langLabel =
    input.language === 'hi' ? 'Hindi' : input.language === 'te' ? 'Telugu' : 'English';

  const interaction = await audioAiClient.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: input.audioBase64,
        mime_type: input.mimeType,
      },
      {
        type: 'text',
        text: `Transcribe this emergency voice report accurately in ${langLabel} (or the exact language spoken). Output only the spoken transcript with no extra commentary.`,
      },
    ],
    store: false,
  });

  const transcript = interaction.output_text?.trim() || '';
  return { transcript, mode: 'gemini_transcribe' };
}

