import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Download,
  IndianRupee,
  Layers,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { EmergencyCategory, Incident, Resource } from '../../types/domain';
import { EmptyState, PriorityLabel, StatusLabel } from '../ui/Primitives';

interface BudgetPlanningPanelProps {
  incidents: Incident[];
  resources: Resource[];
}

interface MarketRatesINR {
  waterPackPerPerson: number; // 20L clean water + ORS / purifier sachets
  foodRationPerPerson: number; // Basic dry ration + cooked meal kit (2 days)
  medicalKitPerPerson: number; // First-aid, bandages, basic OTC/antibiotic pack
  shelterKitPerFamily: number; // Tarpaulin sheet + mat/blanket (per 4 people)
  hygieneKitPerFamily: number; // Soap, sanitizer, disinfectant (per 4 people)
  infraClearanceBase: number; // Basic debris clearance / patch material
  ambulanceTripFare: number; // Local emergency ambulance / patient transfer
  goodsTransportFare: number; // Mini-truck / tempo freight per dispatch
  rescueCrewDeployment: number; // Rescue boat / crew fuel & gear per incident
  volunteerAllowance: number; // Basic field allowance per volunteer per shift
  contingencyPct: number; // Price spike / fuel buffer %
  bulkDiscountPct: number; // Group procurement savings %
}

const DEFAULT_RATES_INR: MarketRatesINR = {
  waterPackPerPerson: 60,
  foodRationPerPerson: 380,
  medicalKitPerPerson: 650,
  shelterKitPerFamily: 1800,
  hygieneKitPerFamily: 320,
  infraClearanceBase: 4500,
  ambulanceTripFare: 1500,
  goodsTransportFare: 2200,
  rescueCrewDeployment: 6500,
  volunteerAllowance: 600,
  contingencyPct: 10,
  bulkDiscountPct: 12,
};

const RATE_FIELDS: Array<{ key: keyof MarketRatesINR; label: string; unit: string }> = [
  { key: 'waterPackPerPerson', label: 'Drinking Water Pack (20L + ORS)', unit: '₹ / person' },
  { key: 'foodRationPerPerson', label: 'Basic Food Ration Kit (2 days)', unit: '₹ / person' },
  { key: 'medicalKitPerPerson', label: 'First-Aid & Basic Medicine Kit', unit: '₹ / person' },
  { key: 'shelterKitPerFamily', label: 'Tarpaulin & Bedding Kit', unit: '₹ / family (4)' },
  { key: 'hygieneKitPerFamily', label: 'Sanitation & Hygiene Kit', unit: '₹ / family (4)' },
  { key: 'infraClearanceBase', label: 'Minor Debris / Access Clearance', unit: '₹ / incident' },
  { key: 'ambulanceTripFare', label: 'Ambulance / Emergency Vehicle Fare', unit: '₹ / trip' },
  { key: 'goodsTransportFare', label: 'Mini-Truck / Goods Freight Fare', unit: '₹ / trip' },
  { key: 'rescueCrewDeployment', label: 'Rescue Crew / Boat Fuel & Gear', unit: '₹ / incident' },
  { key: 'volunteerAllowance', label: 'Volunteer Field Allowance', unit: '₹ / shift' },
  { key: 'contingencyPct', label: 'Contingency Buffer', unit: '%' },
  { key: 'bulkDiscountPct', label: 'Group Bulk Savings', unit: '%' },
];

type BudgetViewMode = 'individual' | 'grouped' | 'critical';
type GroupByMode = 'region' | 'category';

interface IncidentBudgetRow {
  incident: Incident;
  people: number;
  families: number;
  suppliesCost: number;
  transportFare: number;
  crewAndFieldCost: number;
  subtotal: number;
  contingency: number;
  totalIndividual: number;
  itemSummary: string;
}

interface GroupedBudgetRow {
  groupKey: string;
  incidentCount: number;
  criticalCount: number;
  people: number;
  individualTotal: number;
  suppliesAfterBulk: number;
  consolidatedTransport: number;
  consolidatedCrew: number;
  contingency: number;
  groupTotal: number;
  savings: number;
}

function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

function safeCsv(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function estimatePeople(inc: Incident): number {
  if (typeof inc.peopleAffected === 'number' && inc.peopleAffected > 0) {
    return inc.peopleAffected;
  }
  if (inc.priorityRecommendation === 'CRITICAL') return 12;
  if (inc.priorityRecommendation === 'HIGH') return 8;
  if (inc.priorityRecommendation === 'MEDIUM') return 5;
  return 3;
}

function calculateIncidentBudget(inc: Incident, rates: MarketRatesINR): IncidentBudgetRow {
  const people = estimatePeople(inc);
  const families = Math.max(1, Math.ceil(people / 4));
  const category = inc.category as EmergencyCategory;

  let suppliesCost = 0;
  let transportFare = 0;
  let crewAndFieldCost = 0;
  const parts: string[] = [];

  if (category === 'Medical Assistance') {
    suppliesCost = people * rates.medicalKitPerPerson + people * rates.waterPackPerPerson;
    transportFare = rates.ambulanceTripFare * (inc.priorityRecommendation === 'CRITICAL' ? 2 : 1);
    crewAndFieldCost = rates.volunteerAllowance * 2;
    parts.push(`${people} medical + water kits`, `${transportFare > rates.ambulanceTripFare ? '2' : '1'} ambulance trip`);
  } else if (category === 'Food and Water') {
    suppliesCost =
      people * rates.foodRationPerPerson +
      people * rates.waterPackPerPerson +
      families * rates.hygieneKitPerFamily;
    transportFare = rates.goodsTransportFare;
    crewAndFieldCost = rates.volunteerAllowance * 2;
    parts.push(`${people} food/water kits`, `${families} hygiene kits`, '1 freight trip');
  } else if (category === 'Rescue Assistance') {
    suppliesCost = people * rates.waterPackPerPerson + Math.ceil(people / 2) * rates.medicalKitPerPerson;
    transportFare = rates.ambulanceTripFare + rates.goodsTransportFare;
    crewAndFieldCost =
      rates.rescueCrewDeployment * (inc.priorityRecommendation === 'CRITICAL' ? 1.5 : 1) +
      rates.volunteerAllowance * 3;
    parts.push('Rescue crew/boat fuel', 'Ambulance + freight', 'First-aid & water');
  } else if (category === 'Shelter') {
    suppliesCost =
      families * rates.shelterKitPerFamily +
      families * rates.hygieneKitPerFamily +
      people * rates.foodRationPerPerson;
    transportFare = rates.goodsTransportFare;
    crewAndFieldCost = rates.volunteerAllowance * 2;
    parts.push(`${families} shelter/bedding kits`, `${people} ration kits`);
  } else if (category === 'Transportation') {
    suppliesCost = people * rates.waterPackPerPerson;
    transportFare = rates.goodsTransportFare * (people > 10 ? 2 : 1);
    crewAndFieldCost = rates.volunteerAllowance * 2;
    parts.push('Shuttle/evacuation transport', 'Water packs');
  } else if (category === 'Infrastructure Damage') {
    suppliesCost = rates.infraClearanceBase + families * rates.hygieneKitPerFamily;
    transportFare = rates.goodsTransportFare;
    crewAndFieldCost = rates.rescueCrewDeployment * 0.75 + rates.volunteerAllowance * 3;
    parts.push('Clearance materials', 'Field crew + freight');
  } else {
    suppliesCost = people * rates.foodRationPerPerson + people * rates.waterPackPerPerson;
    transportFare = rates.goodsTransportFare;
    crewAndFieldCost = rates.volunteerAllowance * 2;
    parts.push(`${people} essential supply kits`);
  }

  // Slight scale factor for severe multi-family incidents
  const priorityMult = inc.priorityRecommendation === 'CRITICAL' ? 1.15 : 1.0;
  suppliesCost = Math.round(suppliesCost * priorityMult);

  const subtotal = suppliesCost + transportFare + crewAndFieldCost;
  const contingency = Math.round(subtotal * (rates.contingencyPct / 100));
  const totalIndividual = subtotal + contingency;

  return {
    incident: inc,
    people,
    families,
    suppliesCost,
    transportFare,
    crewAndFieldCost,
    subtotal,
    contingency,
    totalIndividual,
    itemSummary: parts.join(' · '),
  };
}

export function BudgetPlanningPanel({ incidents, resources }: BudgetPlanningPanelProps) {
  const [rates, setRates] = useState<MarketRatesINR>(DEFAULT_RATES_INR);
  const [showRatesEditor, setShowRatesEditor] = useState(false);
  const [viewMode, setViewMode] = useState<BudgetViewMode>('individual');
  const [groupBy, setGroupBy] = useState<GroupByMode>('region');
  const [includeResolved, setIncludeResolved] = useState(false);

  const scopedIncidents = useMemo(
    () => (includeResolved ? incidents : incidents.filter((i) => i.status !== 'Resolved')),
    [incidents, includeResolved]
  );

  const individualRows = useMemo(
    () => scopedIncidents.map((inc) => calculateIncidentBudget(inc, rates)),
    [scopedIncidents, rates]
  );

  const criticalRows = useMemo(
    () => individualRows.filter((row) => row.incident.priorityRecommendation === 'CRITICAL'),
    [individualRows]
  );

  const groupedRows = useMemo<GroupedBudgetRow[]>(() => {
    const map = new Map<string, IncidentBudgetRow[]>();
    for (const row of individualRows) {
      const key = groupBy === 'region' ? row.incident.region : row.incident.category;
      const list = map.get(key) || [];
      list.push(row);
      map.set(key, list);
    }

    const bulkFactor = 1 - Math.min(40, Math.max(0, rates.bulkDiscountPct)) / 100;

    return Array.from(map.entries())
      .map(([groupKey, rows]) => {
        const incidentCount = rows.length;
        const criticalCount = rows.filter(
          (r) => r.incident.priorityRecommendation === 'CRITICAL'
        ).length;
        const people = rows.reduce((sum, r) => sum + r.people, 0);
        const individualTotal = rows.reduce((sum, r) => sum + r.totalIndividual, 0);

        const rawSupplies = rows.reduce((sum, r) => sum + r.suppliesCost, 0);
        const rawTransport = rows.reduce((sum, r) => sum + r.transportFare, 0);
        const rawCrew = rows.reduce((sum, r) => sum + r.crewAndFieldCost, 0);

        // Shared dispatch: multiple incidents in one region/category consolidate transport & crew trips
        const transportConsolidation = incidentCount > 1 ? 0.65 : 1;
        const crewConsolidation = incidentCount > 1 ? 0.8 : 1;

        const suppliesAfterBulk = Math.round(rawSupplies * (incidentCount > 1 ? bulkFactor : 1));
        const consolidatedTransport = Math.round(rawTransport * transportConsolidation);
        const consolidatedCrew = Math.round(rawCrew * crewConsolidation);
        const subtotal = suppliesAfterBulk + consolidatedTransport + consolidatedCrew;
        const contingency = Math.round(subtotal * (rates.contingencyPct / 100));
        const groupTotal = subtotal + contingency;
        const savings = Math.max(0, individualTotal - groupTotal);

        return {
          groupKey,
          incidentCount,
          criticalCount,
          people,
          individualTotal,
          suppliesAfterBulk,
          consolidatedTransport,
          consolidatedCrew,
          contingency,
          groupTotal,
          savings,
        };
      })
      .sort((a, b) => b.groupTotal - a.groupTotal);
  }, [individualRows, groupBy, rates.bulkDiscountPct, rates.contingencyPct]);

  const totals = useMemo(() => {
    const individualTotal = individualRows.reduce((s, r) => s + r.totalIndividual, 0);
    const groupedTotal = groupedRows.reduce((s, g) => s + g.groupTotal, 0);
    const totalSavings = Math.max(0, individualTotal - groupedTotal);
    const criticalTotal = criticalRows.reduce((s, r) => s + r.totalIndividual, 0);
    const totalPeople = individualRows.reduce((s, r) => s + r.people, 0);
    const avgPerIncident =
      individualRows.length > 0 ? Math.round(individualTotal / individualRows.length) : 0;
    const criticalSharePct =
      individualTotal > 0 ? Math.round((criticalTotal / individualTotal) * 100) : 0;

    return {
      individualTotal,
      groupedTotal,
      totalSavings,
      criticalTotal,
      totalPeople,
      avgPerIncident,
      criticalSharePct,
    };
  }, [individualRows, groupedRows, criticalRows]);

  const handleRateChange = (key: keyof MarketRatesINR, raw: string) => {
    const val = Math.max(0, Number(raw) || 0);
    const clamped =
      key === 'contingencyPct' || key === 'bulkDiscountPct' ? Math.min(40, val) : val;
    setRates((prev) => ({ ...prev, [key]: clamped }));
  };

  const handleExportCsv = () => {
    const header = [
      'Incident ID',
      'Problem',
      'Category',
      'Region',
      'Priority',
      'Status',
      'Estimated People',
      'Supplies Cost (INR)',
      'Transport Fare (INR)',
      'Crew & Field Cost (INR)',
      'Contingency Buffer (INR)',
      'Total Individual Cost (INR)',
      'Cost Components',
    ];
    const lines = [
      header.map(safeCsv).join(','),
      ...individualRows.map((r) =>
        [
          r.incident.id,
          r.incident.title,
          r.incident.category,
          r.incident.region,
          r.incident.priorityRecommendation,
          r.incident.status,
          r.people,
          r.suppliesCost,
          r.transportFare,
          r.crewAndFieldCost,
          r.contingency,
          r.totalIndividual,
          r.itemSummary,
        ]
          .map(safeCsv)
          .join(',')
      ),
      [
        'SUMMARY',
        `Individual Total (${individualRows.length} problems)`,
        '',
        '',
        '',
        '',
        totals.totalPeople,
        '',
        '',
        '',
        '',
        totals.individualTotal,
        `Grouped Total (${groupBy}): INR ${totals.groupedTotal} | Critical Only: INR ${totals.criticalTotal}`,
      ]
        .map(safeCsv)
        .join(','),
    ];

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'reliefnet-ngo-budget-plan-inr.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#163B2B] flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[#15803D]" />
            NGO Budget Planning (INR Basic Market Rates)
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Estimated funds needed per problem, as a group, and for critical emergencies only.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#163B2B] bg-white border border-emerald-950/15 rounded-md cursor-pointer">
            <input
              type="checkbox"
              checked={includeResolved}
              onChange={(e) => setIncludeResolved(e.target.checked)}
              className="rounded accent-[#15803D]"
            />
            Include Resolved
          </label>
          <button
            type="button"
            onClick={() => setShowRatesEditor((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#163B2B] bg-white border border-emerald-950/20 rounded-md hover:bg-[#F1F8F2]"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#15803D]" />
            {showRatesEditor ? 'Hide Market Rates' : 'Market Rates (₹)'}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={individualRows.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export Plan (CSV)
          </button>
        </div>
      </div>

      {/* KPI Overview Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-emerald-950/15 rounded-md p-4">
          <p className="text-[11px] font-medium text-slate-500">Individual Problems Total</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#163B2B] mt-1">
            {formatINR(totals.individualTotal)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {individualRows.length} problems · {totals.totalPeople} est. people
          </p>
        </div>

        <div className="bg-[#F1F8F2] border border-emerald-700/25 rounded-md p-4">
          <p className="text-[11px] font-medium text-[#166534]">
            Grouped Budget ({groupBy === 'region' ? 'By Region' : 'By Category'})
          </p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#15803D] mt-1">
            {formatINR(totals.groupedTotal)}
          </p>
          <p className="text-[11px] text-[#166534] mt-1 font-medium">
            Saves {formatINR(totals.totalSavings)} via shared dispatch
          </p>
        </div>

        <div className="bg-red-50/70 border border-red-200 rounded-md p-4">
          <p className="text-[11px] font-medium text-[#B91C1C] flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" />
            Critical Problems Only
          </p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#B91C1C] mt-1">
            {formatINR(totals.criticalTotal)}
          </p>
          <p className="text-[11px] text-[#991B1B] mt-1">
            {criticalRows.length} critical · {totals.criticalSharePct}% of total budget
          </p>
        </div>

        <div className="bg-white border border-emerald-950/15 rounded-md p-4">
          <p className="text-[11px] font-medium text-slate-500">Avg. Cost Per Problem</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#163B2B] mt-1">
            {formatINR(totals.avgPerIncident)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {resources.filter((r) => r.availabilityStatus === 'Available').length} active supply stocks
          </p>
        </div>
      </div>

      {/* Editable Basic Market Price Reference Table */}
      {showRatesEditor && (
        <div className="bg-white border border-emerald-950/15 rounded-md p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-emerald-950/10">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#163B2B]">
              <IndianRupee className="w-4 h-4 text-[#15803D]" />
              Basic Market Price &amp; Fare Assumptions (INR)
            </div>
            <button
              type="button"
              onClick={() => setRates(DEFAULT_RATES_INR)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D] hover:underline"
            >
              <RotateCcw className="w-3 h-3" />
              Reset defaults
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {RATE_FIELDS.map((field) => (
              <label key={field.key} className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-600">{field.label}</span>
                <div className="flex items-center border border-emerald-950/20 rounded-md overflow-hidden bg-white">
                  <input
                    type="number"
                    min={0}
                    max={field.unit === '%' ? 40 : 500000}
                    value={rates[field.key]}
                    onChange={(e) => handleRateChange(field.key, e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono text-xs focus:outline-none"
                  />
                  <span className="px-2 py-1.5 bg-[#F1F8F2] text-[10px] text-slate-500 border-l border-emerald-950/10 whitespace-nowrap">
                    {field.unit}
                  </span>
                </div>
              </label>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">
            Reference estimates use basic Indian market prices in INR. Adjust any rate above to match local vendor quotes.
          </p>
        </div>
      )}

      {/* Mode Switcher */}
      <div className="bg-white border border-emerald-950/15 rounded-md overflow-hidden">
        <div className="px-4 py-3 bg-[#F1F8F2] border-b border-emerald-950/10 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap gap-1">
            {(
              [
                { id: 'individual', label: `Individual (${individualRows.length})` },
                { id: 'grouped', label: `Grouped (${groupedRows.length})` },
                { id: 'critical', label: `Critical Only (${criticalRows.length})` },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded border transition-colors ${
                  viewMode === m.id
                    ? m.id === 'critical'
                      ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                      : 'bg-[#163B2B] text-white border-[#163B2B]'
                    : 'bg-white text-slate-600 border-emerald-950/15 hover:text-[#163B2B]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {viewMode === 'grouped' && (
            <div className="inline-flex items-center gap-2 text-xs">
              <Layers className="w-3.5 h-3.5 text-[#15803D]" />
              <span className="text-slate-600 font-medium">Group by:</span>
              <select
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as GroupByMode)}
                className="px-2.5 py-1 text-xs border border-emerald-950/20 rounded bg-white"
              >
                <option value="region">Region / Zone</option>
                <option value="category">Emergency Category</option>
              </select>
            </div>
          )}
        </div>

        {/* View 1: Individual Problems */}
        {viewMode === 'individual' &&
          (individualRows.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No incidents in budget scope"
                description="Enable Include Resolved or await approved emergency incidents."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs min-w-[960px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Problem &amp; Location</th>
                    <th className="py-2.5 px-3">Priority</th>
                    <th className="py-2.5 px-3 text-right">People</th>
                    <th className="py-2.5 px-3 text-right">Supplies (₹)</th>
                    <th className="py-2.5 px-3 text-right">Transport Fare (₹)</th>
                    <th className="py-2.5 px-3 text-right">Crew / Field (₹)</th>
                    <th className="py-2.5 px-3 text-right">Buffer ({rates.contingencyPct}%)</th>
                    <th className="py-2.5 px-4 text-right">Total (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {individualRows.map((row) => (
                    <tr key={row.incident.id} className="hover:bg-[#F1F8F2]/50">
                      <td className="py-3 px-4 max-w-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#163B2B]">
                            {row.incident.id}
                          </span>
                          <StatusLabel status={row.incident.status} />
                        </div>
                        <p className="font-medium text-[#1F2937] mt-0.5 line-clamp-1">
                          {row.incident.title}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {row.incident.category} · {row.incident.region} · {row.itemSummary}
                        </p>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <PriorityLabel priority={row.incident.priorityRecommendation} />
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {row.people}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatINR(row.suppliesCost)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatINR(row.transportFare)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatINR(row.crewAndFieldCost)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-500">
                        {formatINR(row.contingency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#163B2B] whitespace-nowrap">
                        {formatINR(row.totalIndividual)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#F1F8F2] border-t border-emerald-950/15 font-bold text-[#163B2B]">
                    <td className="py-3 px-4" colSpan={2}>
                      Grand Total (All Problems Solved Individually)
                    </td>
                    <td className="py-3 px-3 text-right font-mono">{totals.totalPeople}</td>
                    <td className="py-3 px-3 text-right font-mono">
                      {formatINR(individualRows.reduce((s, r) => s + r.suppliesCost, 0))}
                    </td>
                    <td className="py-3 px-3 text-right font-mono">
                      {formatINR(individualRows.reduce((s, r) => s + r.transportFare, 0))}
                    </td>
                    <td className="py-3 px-3 text-right font-mono">
                      {formatINR(individualRows.reduce((s, r) => s + r.crewAndFieldCost, 0))}
                    </td>
                    <td className="py-3 px-3 text-right font-mono">
                      {formatINR(individualRows.reduce((s, r) => s + r.contingency, 0))}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-sm">
                      {formatINR(totals.individualTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ))}

        {/* View 2: Grouped Budget */}
        {viewMode === 'grouped' && (
          <div className="p-5 space-y-5">
            {groupedRows.length === 0 ? (
              <EmptyState
                title="No groups to display"
                description="No approved incidents match the selected scope."
              />
            ) : (
              <>
                <div className="h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={groupedRows.map((g) => ({
                        name: g.groupKey.length > 18 ? `${g.groupKey.slice(0, 16)}…` : g.groupKey,
                        Individual: g.individualTotal,
                        Grouped: g.groupTotal,
                      }))}
                      margin={{ left: 12, right: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis
                        tick={{ fontSize: 10 }}
                        tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`}
                      />
                      <Tooltip
                        formatter={(value: unknown) => formatINR(Number(value) || 0)}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="Individual" fill="#94A3B8" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="Grouped" fill="#15803D" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="overflow-x-auto border border-emerald-950/10 rounded-md">
                  <table className="w-full text-left border-collapse text-xs min-w-[840px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                        <th className="py-2.5 px-4">
                          {groupBy === 'region' ? 'Region / Zone' : 'Emergency Category'}
                        </th>
                        <th className="py-2.5 px-3 text-right">Problems</th>
                        <th className="py-2.5 px-3 text-right">People</th>
                        <th className="py-2.5 px-3 text-right">Individual Total (₹)</th>
                        <th className="py-2.5 px-3 text-right">Bulk Supplies (₹)</th>
                        <th className="py-2.5 px-3 text-right">Shared Freight (₹)</th>
                        <th className="py-2.5 px-3 text-right">Group Total (₹)</th>
                        <th className="py-2.5 px-4 text-right text-[#15803D]">Est. Savings</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {groupedRows.map((g) => (
                        <tr key={g.groupKey} className="hover:bg-[#F1F8F2]/50">
                          <td className="py-3 px-4 font-semibold text-[#163B2B]">
                            {g.groupKey}
                            {g.criticalCount > 0 && (
                              <span className="ml-2 text-[10px] font-mono text-[#B91C1C]">
                                ({g.criticalCount} critical)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono">{g.incidentCount}</td>
                          <td className="py-3 px-3 text-right font-mono">{g.people}</td>
                          <td className="py-3 px-3 text-right font-mono text-slate-500">
                            {formatINR(g.individualTotal)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono">
                            {formatINR(g.suppliesAfterBulk)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono">
                            {formatINR(g.consolidatedTransport)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-[#163B2B]">
                            {formatINR(g.groupTotal)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-[#15803D]">
                            {g.savings > 0 ? `−${formatINR(g.savings)}` : '₹0'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#F1F8F2] border-t border-emerald-950/15 font-bold text-[#163B2B]">
                        <td className="py-3 px-4">Combined Grouped Total</td>
                        <td className="py-3 px-3 text-right font-mono">{individualRows.length}</td>
                        <td className="py-3 px-3 text-right font-mono">{totals.totalPeople}</td>
                        <td className="py-3 px-3 text-right font-mono text-slate-500">
                          {formatINR(totals.individualTotal)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          {formatINR(groupedRows.reduce((s, g) => s + g.suppliesAfterBulk, 0))}
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          {formatINR(groupedRows.reduce((s, g) => s + g.consolidatedTransport, 0))}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-sm">
                          {formatINR(totals.groupedTotal)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-[#15803D]">
                          −{formatINR(totals.totalSavings)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* View 3: Critical Problems Only */}
        {viewMode === 'critical' && (
          <div className="p-5 space-y-4">
            <div className="p-4 rounded-md bg-red-50 border border-red-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[#991B1B] uppercase tracking-wide">
                  Immediate Critical Response Requirement
                </p>
                <p className="text-xs text-red-800 mt-0.5">
                  Funds needed exclusively to resolve {criticalRows.length} critical-priority{' '}
                  {criticalRows.length === 1 ? 'problem' : 'problems'}.
                </p>
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#B91C1C]">
                {formatINR(totals.criticalTotal)}
              </p>
            </div>

            {criticalRows.length === 0 ? (
              <EmptyState
                title="No critical problems pending"
                description="All critical incidents are resolved or none are currently flagged."
              />
            ) : (
              <div className="overflow-x-auto border border-red-200 rounded-md">
                <table className="w-full text-left border-collapse text-xs min-w-[820px]">
                  <thead>
                    <tr className="bg-red-50/70 border-b border-red-200 text-[11px] font-semibold text-[#991B1B]">
                      <th className="py-2.5 px-4">Critical Incident</th>
                      <th className="py-2.5 px-3">Location</th>
                      <th className="py-2.5 px-3 text-right">People</th>
                      <th className="py-2.5 px-3 text-right">Supplies (₹)</th>
                      <th className="py-2.5 px-3 text-right">Emergency Fares (₹)</th>
                      <th className="py-2.5 px-3 text-right">Crew / Field (₹)</th>
                      <th className="py-2.5 px-4 text-right">Required (INR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-red-100">
                    {criticalRows.map((row) => (
                      <tr key={row.incident.id} className="hover:bg-red-50/40">
                        <td className="py-3 px-4 max-w-xs">
                          <span className="font-mono font-bold text-[#B91C1C]">
                            {row.incident.id}
                          </span>
                          <p className="font-semibold text-[#1F2937] mt-0.5">
                            {row.incident.title}
                          </p>
                          <p className="text-[10px] text-slate-500 mt-0.5">{row.itemSummary}</p>
                        </td>
                        <td className="py-3 px-3 text-slate-700">
                          {row.incident.locationText || row.incident.region}
                        </td>
                        <td className="py-3 px-3 text-right font-mono">{row.people}</td>
                        <td className="py-3 px-3 text-right font-mono">
                          {formatINR(row.suppliesCost)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          {formatINR(row.transportFare)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          {formatINR(row.crewAndFieldCost)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-[#B91C1C]">
                          {formatINR(row.totalIndividual)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-red-50 border-t border-red-200 font-bold text-[#991B1B]">
                      <td className="py-3 px-4" colSpan={2}>
                        Total Critical Priority Budget
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        {criticalRows.reduce((s, r) => s + r.people, 0)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        {formatINR(criticalRows.reduce((s, r) => s + r.suppliesCost, 0))}
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        {formatINR(criticalRows.reduce((s, r) => s + r.transportFare, 0))}
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        {formatINR(criticalRows.reduce((s, r) => s + r.crewAndFieldCost, 0))}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-sm">
                        {formatINR(totals.criticalTotal)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      <p className="text-[11px] text-slate-500">
        Estimates are based on basic Indian market reference prices in INR ({rates.contingencyPct}% contingency buffer; {rates.bulkDiscountPct}% bulk discount and shared freight when grouped). Confirm final vendor quotes prior to disbursement.
      </p>
    </div>
  );
}
