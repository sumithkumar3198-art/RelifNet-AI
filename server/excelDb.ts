import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import type {
  ExcelDatabaseRecord,
  ExcelDatabaseScale,
  ExcelFolderFile,
  ExcelSummaryStats,
  ExcelSupplyRow,
  Incident,
} from '../src/types/domain.ts';
import type { DataStore } from './store.ts';

export const EXCEL_DB_DIR = path.resolve(process.cwd(), 'database');

const FILE_NAMES = {
  master: 'ReliefNet_Master_Database.xlsx',
  incidents: '01_Incident_Records.xlsx',
  supplies: '02_Supplies_Sent.xlsx',
  summary: '03_Resolution_Summary.xlsx',
} as const;

export type ExcelSheetKey = keyof typeof FILE_NAMES;

function ensureDbDir(): void {
  if (!fs.existsSync(EXCEL_DB_DIR)) {
    fs.mkdirSync(EXCEL_DB_DIR, { recursive: true });
  }
}

/**
 * Neutralize spreadsheet formula injection when exporting text cells.
 */
function sanitizeCell(value: unknown): string {
  const str = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (str.length > 0 && /^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function formatDateCell(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').slice(0, 16);
}

function inferScale(inc: Incident): ExcelDatabaseScale {
  const people = inc.peopleAffected ?? 0;
  if (inc.priorityRecommendation === 'CRITICAL' && people >= 50) return 'Catastrophic';
  if (inc.priorityRecommendation === 'CRITICAL' || people >= 25) return 'Severe';
  if (inc.priorityRecommendation === 'HIGH' || people >= 8) return 'Moderate';
  return 'Minor';
}

function buildSuppliesTextForIncident(store: DataStore, incidentId: string): string {
  const linked = store.assignments.filter(
    (a) => a.incidentId === incidentId && a.assignmentStatus !== 'Cancelled'
  );
  if (linked.length === 0) return 'Pending dispatch';
  return linked
    .map((a) => `${a.quantityAllocated}x ${a.resourceName} (${a.assignmentStatus})`)
    .join('; ');
}

function incidentToExcelRecord(store: DataStore, inc: Incident): ExcelDatabaseRecord {
  const contactParts = [inc.reporterName, inc.reporterPhone].filter(Boolean).join(' / ');
  return {
    id: inc.id,
    sourceIncidentId: inc.id,
    problem: inc.title || inc.description.slice(0, 120),
    category: inc.category,
    disasterType: inc.disasterType,
    location: inc.locationText || inc.region,
    region: inc.region,
    state: inc.state || 'Telangana',
    scale: inferScale(inc),
    peopleAffected: inc.peopleAffected,
    priority: inc.priorityRecommendation,
    resolved: inc.status === 'Resolved',
    suppliesSent: buildSuppliesTextForIncident(store, inc.id),
    assignedTeam: inc.assignedResponderName || 'Unassigned',
    status: inc.status,
    reporterContact: contactParts || 'Not provided',
    reportedDate: inc.createdAt,
    lastUpdated: inc.updatedAt || inc.createdAt,
    notes: inc.description.slice(0, 260),
    createdBy: 'ReliefNet Sync',
  };
}

/**
 * Inserts a newly shared citizen report immediately into the Excel database,
 * or modifies the existing row according to the incident's active status,
 * priority, assigned team, and dispatched supplies.
 */
export function upsertIncidentInExcelDb(
  store: DataStore,
  inc: Incident
): { record: ExcelDatabaseRecord; isNew: boolean } {
  if (!Array.isArray(store.excelRecords)) {
    store.excelRecords = [];
  }

  const existing = store.excelRecords.find(
    (row) => row.sourceIncidentId === inc.id || row.id === inc.id
  );
  const freshSupplies = buildSuppliesTextForIncident(store, inc.id);
  const now = inc.updatedAt || new Date().toISOString();

  if (!existing) {
    const created = incidentToExcelRecord(store, inc);
    store.excelRecords.unshift(created);
    return { record: created, isNew: true };
  }

  existing.problem = inc.title || existing.problem;
  existing.category = inc.category;
  existing.disasterType = inc.disasterType;
  existing.location = inc.locationText || inc.region;
  existing.region = inc.region;
  existing.state = inc.state || existing.state;
  existing.scale = inferScale(inc);
  existing.peopleAffected = inc.peopleAffected;
  existing.priority = inc.priorityRecommendation;
  existing.status = inc.status;
  existing.resolved = inc.status === 'Resolved';
  if (freshSupplies !== 'Pending dispatch') {
    existing.suppliesSent = freshSupplies;
  }
  existing.assignedTeam = inc.assignedResponderName || existing.assignedTeam;
  existing.reporterContact =
    [inc.reporterName, inc.reporterPhone].filter(Boolean).join(' / ') || existing.reporterContact;
  existing.lastUpdated = now;
  return { record: existing, isNew: false };
}

/**
 * Ensures store.excelRecords is populated on first run.
 * If forceRefresh is true, syncs new incidents and refreshes linked status/supplies
 * while preserving user notes and custom standalone rows.
 */
export function ensureExcelRecords(store: DataStore, forceRefresh = false): {
  records: ExcelDatabaseRecord[];
  added: number;
  updated: number;
} {
  if (!Array.isArray(store.excelRecords)) {
    store.excelRecords = [];
  }

  let added = 0;
  let updated = 0;

  const existingBySource = new Map<string, ExcelDatabaseRecord>();
  for (const row of store.excelRecords) {
    if (row.sourceIncidentId) {
      existingBySource.set(row.sourceIncidentId, row);
    }
  }

  if (store.excelRecords.length === 0 || forceRefresh) {
    for (const inc of store.incidents) {
      const existing = existingBySource.get(inc.id);
      if (!existing) {
        store.excelRecords.push(incidentToExcelRecord(store, inc));
        added += 1;
      } else if (forceRefresh) {
        const freshSupplies = buildSuppliesTextForIncident(store, inc.id);
        const changed =
          existing.status !== inc.status ||
          existing.resolved !== (inc.status === 'Resolved') ||
          (freshSupplies !== 'Pending dispatch' && existing.suppliesSent !== freshSupplies);

        if (changed) {
          existing.status = inc.status;
          existing.resolved = inc.status === 'Resolved';
          if (freshSupplies !== 'Pending dispatch') {
            existing.suppliesSent = freshSupplies;
          }
          existing.assignedTeam = inc.assignedResponderName || existing.assignedTeam;
          existing.lastUpdated = new Date().toISOString();
          updated += 1;
        }
      }
    }
  }

  // Sort newest updated / highest priority friendly order: unresolved first, then priority
  const rank: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
  store.excelRecords.sort((a, b) => {
    if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
    const pr = (rank[a.priority] ?? 4) - (rank[b.priority] ?? 4);
    if (pr !== 0) return pr;
    return new Date(b.lastUpdated).getTime() - new Date(a.lastUpdated).getTime();
  });

  return { records: store.excelRecords, added, updated };
}

export function buildSupplyRows(store: DataStore): ExcelSupplyRow[] {
  const rows: ExcelSupplyRow[] = [];

  for (const a of store.assignments) {
    const inc = store.incidents.find((i) => i.id === a.incidentId);
    rows.push({
      supplyId: a.id,
      itemName: a.resourceName,
      category: a.resourceCategory,
      quantity: a.quantityAllocated,
      unit: 'allocated units',
      location: inc?.locationText || inc?.region || 'Assigned Field Zone',
      region: inc?.region || 'General',
      organization: a.assignedByName,
      linkedIncidentId: a.incidentId,
      dispatchStatus: a.assignmentStatus,
      lastUpdated: a.updatedAt,
    });
  }

  for (const r of store.resources) {
    rows.push({
      supplyId: r.id,
      itemName: r.name,
      category: r.category,
      quantity: r.quantity,
      unit: r.unit,
      location: r.locationText,
      region: r.region,
      organization: r.organizationName,
      linkedIncidentId: 'Inventory Pool',
      dispatchStatus: r.availabilityStatus,
      lastUpdated: r.lastUpdated,
    });
  }

  return rows;
}

export function computeSummaryStats(records: ExcelDatabaseRecord[]): ExcelSummaryStats {
  const totalRecords = records.length;
  const resolvedCount = records.filter((r) => r.resolved).length;
  const unresolvedCount = totalRecords - resolvedCount;
  const resolutionRatePct =
    totalRecords > 0 ? Math.round((resolvedCount / totalRecords) * 100) : 0;

  const byScale: Record<ExcelDatabaseScale, number> = {
    Minor: 0,
    Moderate: 0,
    Severe: 0,
    Catastrophic: 0,
  };

  const catMap = new Map<string, { total: number; resolved: number; unresolved: number }>();
  const regMap = new Map<string, { total: number; resolved: number; unresolved: number }>();

  let criticalCount = 0;
  let highCount = 0;
  let totalPeopleAffected = 0;
  let withSuppliesCount = 0;

  for (const r of records) {
    if (r.priority === 'CRITICAL') criticalCount += 1;
    if (r.priority === 'HIGH') highCount += 1;
    totalPeopleAffected += r.peopleAffected ?? 0;
    if (r.suppliesSent && r.suppliesSent.toLowerCase() !== 'pending dispatch' && r.suppliesSent.toLowerCase() !== 'none') {
      withSuppliesCount += 1;
    }
    if (byScale[r.scale] !== undefined) {
      byScale[r.scale] += 1;
    }

    const cat = r.category || 'Uncategorised';
    const cEntry = catMap.get(cat) || { total: 0, resolved: 0, unresolved: 0 };
    cEntry.total += 1;
    if (r.resolved) cEntry.resolved += 1;
    else cEntry.unresolved += 1;
    catMap.set(cat, cEntry);

    const reg = r.region || 'Unspecified';
    const rEntry = regMap.get(reg) || { total: 0, resolved: 0, unresolved: 0 };
    rEntry.total += 1;
    if (r.resolved) rEntry.resolved += 1;
    else rEntry.unresolved += 1;
    regMap.set(reg, rEntry);
  }

  return {
    totalRecords,
    resolvedCount,
    unresolvedCount,
    resolutionRatePct,
    criticalCount,
    highCount,
    totalPeopleAffected,
    withSuppliesCount,
    byScale,
    byCategory: Array.from(catMap.entries())
      .map(([category, vals]) => ({ category, ...vals }))
      .sort((a, b) => b.total - a.total),
    byRegion: Array.from(regMap.entries())
      .map(([region, vals]) => ({ region, ...vals }))
      .sort((a, b) => b.total - a.total),
  };
}

function buildIncidentsWorksheet(records: ExcelDatabaseRecord[]): XLSX.WorkSheet {
  const rows = records.map((r) => ({
    'Record ID': sanitizeCell(r.id),
    'Problem': sanitizeCell(r.problem),
    'Category': sanitizeCell(r.category),
    'Disaster Type': sanitizeCell(r.disasterType),
    'Location': sanitizeCell(r.location),
    'Region': sanitizeCell(r.region),
    'State': sanitizeCell(r.state),
    'Scale': sanitizeCell(r.scale),
    'People Affected': r.peopleAffected ?? '',
    'Priority': sanitizeCell(r.priority),
    'Resolved?': r.resolved ? 'Yes' : 'No',
    'Supplies Sent': sanitizeCell(r.suppliesSent),
    'Assigned Team': sanitizeCell(r.assignedTeam),
    'Status': sanitizeCell(r.status),
    'Reporter / Contact': sanitizeCell(r.reporterContact),
    'Reported Date': formatDateCell(r.reportedDate),
    'Last Updated': formatDateCell(r.lastUpdated),
    'Notes': sanitizeCell(r.notes),
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 14 }, // Record ID
    { wch: 36 }, // Problem
    { wch: 20 }, // Category
    { wch: 15 }, // Disaster Type
    { wch: 28 }, // Location
    { wch: 18 }, // Region
    { wch: 14 }, // State
    { wch: 14 }, // Scale
    { wch: 15 }, // People Affected
    { wch: 11 }, // Priority
    { wch: 11 }, // Resolved?
    { wch: 32 }, // Supplies Sent
    { wch: 22 }, // Assigned Team
    { wch: 19 }, // Status
    { wch: 26 }, // Reporter / Contact
    { wch: 18 }, // Reported Date
    { wch: 18 }, // Last Updated
    { wch: 40 }, // Notes
  ];
  return ws;
}

function buildSuppliesWorksheet(supplyRows: ExcelSupplyRow[]): XLSX.WorkSheet {
  const rows = supplyRows.map((s) => ({
    'Supply ID': sanitizeCell(s.supplyId),
    'Supply Item': sanitizeCell(s.itemName),
    'Category': sanitizeCell(s.category),
    'Quantity': s.quantity,
    'Unit': sanitizeCell(s.unit),
    'Location / Destination': sanitizeCell(s.location),
    'Region': sanitizeCell(s.region),
    'Organization': sanitizeCell(s.organization),
    'Linked Incident': sanitizeCell(s.linkedIncidentId),
    'Status': sanitizeCell(s.dispatchStatus),
    'Last Updated': formatDateCell(s.lastUpdated),
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 13 },
    { wch: 30 },
    { wch: 20 },
    { wch: 11 },
    { wch: 16 },
    { wch: 26 },
    { wch: 18 },
    { wch: 28 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
  ];
  return ws;
}

function buildSummaryWorksheet(stats: ExcelSummaryStats): XLSX.WorkSheet {
  const aoa: Array<Array<string | number>> = [
    ['RELIEFNET AI — RESOLUTION SUMMARY REPORT', ''],
    ['Generated At', new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC'],
    [''],
    ['OVERALL METRICS', 'VALUE'],
    ['Total Incident Records', stats.totalRecords],
    ['Resolved (Yes)', stats.resolvedCount],
    ['Unresolved (No)', stats.unresolvedCount],
    ['Resolution Rate (%)', `${stats.resolutionRatePct}%`],
    ['Critical Priority Records', stats.criticalCount],
    ['High Priority Records', stats.highCount],
    ['Total People Affected', stats.totalPeopleAffected],
    ['Records With Supplies Sent', stats.withSuppliesCount],
    [''],
    ['BREAKDOWN BY SCALE', 'COUNT'],
    ['Catastrophic', stats.byScale.Catastrophic],
    ['Severe', stats.byScale.Severe],
    ['Moderate', stats.byScale.Moderate],
    ['Minor', stats.byScale.Minor],
    [''],
    ['BREAKDOWN BY CATEGORY', 'TOTAL', 'RESOLVED', 'UNRESOLVED'],
    ...stats.byCategory.map((c) => [sanitizeCell(c.category), c.total, c.resolved, c.unresolved]),
    [''],
    ['BREAKDOWN BY REGION', 'TOTAL', 'RESOLVED', 'UNRESOLVED'],
    ...stats.byRegion.map((r) => [sanitizeCell(r.region), r.total, r.resolved, r.unresolved]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 30 }, { wch: 22 }, { wch: 14 }, { wch: 14 }];
  return ws;
}

function writeWorkbookFile(fileName: string, wb: XLSX.WorkBook): void {
  ensureDbDir();
  const targetPath = path.join(EXCEL_DB_DIR, fileName);
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const tmpPath = `${targetPath}.tmp`;
  fs.writeFileSync(tmpPath, buf);
  fs.renameSync(tmpPath, targetPath);
}

/**
 * Rebuilds the physical Excel workbook files inside /database/ so the folder
 * always stays in sync with the live database.
 */
export function writeExcelFolder(store: DataStore): ExcelFolderFile[] {
  ensureDbDir();
  const { records } = ensureExcelRecords(store, false);
  const supplyRows = buildSupplyRows(store);
  const summary = computeSummaryStats(records);

  // 1. Incident Records sheet
  const wbIncidents = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbIncidents, buildIncidentsWorksheet(records), 'Incident_Records');
  writeWorkbookFile(FILE_NAMES.incidents, wbIncidents);

  // 2. Supplies Sent sheet
  const wbSupplies = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbSupplies, buildSuppliesWorksheet(supplyRows), 'Supplies_Sent');
  writeWorkbookFile(FILE_NAMES.supplies, wbSupplies);

  // 3. Resolution Summary sheet
  const wbSummary = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbSummary, buildSummaryWorksheet(summary), 'Resolution_Summary');
  writeWorkbookFile(FILE_NAMES.summary, wbSummary);

  // 4. Master multi-sheet workbook
  const wbMaster = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbMaster, buildIncidentsWorksheet(records), 'Incident_Records');
  XLSX.utils.book_append_sheet(wbMaster, buildSuppliesWorksheet(supplyRows), 'Supplies_Sent');
  XLSX.utils.book_append_sheet(wbMaster, buildSummaryWorksheet(summary), 'Resolution_Summary');
  writeWorkbookFile(FILE_NAMES.master, wbMaster);

  // Folder README
  const readmePath = path.join(EXCEL_DB_DIR, 'README.txt');
  fs.writeFileSync(
    readmePath,
    [
      'ReliefNet AI — Excel Database Folder',
      '====================================',
      '',
      `Last Updated: ${new Date().toISOString()}`,
      '',
      'Files in this folder:',
      `1. ${FILE_NAMES.master} — Complete multi-sheet workbook`,
      `2. ${FILE_NAMES.incidents} — Problem, Location, Scale, Resolved?, Supplies Sent, Status, Notes`,
      `3. ${FILE_NAMES.supplies} — Relief supplies dispatched & inventory pool`,
      `4. ${FILE_NAMES.summary} — Auto-calculated resolution & regional summary`,
      '',
      'Changes made in the ReliefNet AI "Excel Database" page automatically update these files.',
    ].join('\n'),
    'utf8'
  );

  return listExcelFolderFiles(store);
}

export function listExcelFolderFiles(store: DataStore): ExcelFolderFile[] {
  ensureDbDir();
  const records = store.excelRecords || [];
  const supplyCount = buildSupplyRows(store).length;
  const nowIso = new Date().toISOString();

  const meta: Array<{
    key: ExcelSheetKey;
    label: string;
    description: string;
    rowCount: number;
  }> = [
    {
      key: 'master',
      label: 'Master Workbook (All 3 Sheets)',
      description: 'Combined Excel workbook with Incidents, Supplies, and Summary tabs.',
      rowCount: records.length + supplyCount,
    },
    {
      key: 'incidents',
      label: 'Incident Records Sheet',
      description: 'Problem, Location, Scale, Resolved?, Supplies Sent, Status, and Notes.',
      rowCount: records.length,
    },
    {
      key: 'supplies',
      label: 'Supplies Sent & Inventory',
      description: 'Dispatched supplies linked to incidents plus available inventory.',
      rowCount: supplyCount,
    },
    {
      key: 'summary',
      label: 'Resolution Summary Report',
      description: 'Auto-calculated counts by resolved status, scale, category, and region.',
      rowCount: computeSummaryStats(records).byCategory.length + 12,
    },
  ];

  return meta.map((item) => {
    const fileName = FILE_NAMES[item.key];
    const fullPath = path.join(EXCEL_DB_DIR, fileName);
    let sizeBytes = 0;
    let updatedAt = nowIso;
    if (fs.existsSync(fullPath)) {
      const stat = fs.statSync(fullPath);
      sizeBytes = stat.size;
      updatedAt = stat.mtime.toISOString();
    }
    return {
      key: item.key,
      fileName,
      label: item.label,
      description: item.description,
      format: 'xlsx',
      sizeBytes,
      updatedAt,
      rowCount: item.rowCount,
    };
  });
}

export function getExcelFilePath(key: string): { filePath: string; fileName: string } | null {
  if (key !== 'master' && key !== 'incidents' && key !== 'supplies' && key !== 'summary') {
    return null;
  }
  const fileName = FILE_NAMES[key];
  return { filePath: path.join(EXCEL_DB_DIR, fileName), fileName };
}

function csvEscape(value: unknown): string {
  const safe = sanitizeCell(value);
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildCsvExport(store: DataStore, sheet: 'incidents' | 'supplies'): string {
  if (sheet === 'supplies') {
    const rows = buildSupplyRows(store);
    const header = [
      'Supply ID',
      'Supply Item',
      'Category',
      'Quantity',
      'Unit',
      'Location / Destination',
      'Region',
      'Organization',
      'Linked Incident',
      'Status',
      'Last Updated',
    ];
    const lines = [
      header.map(csvEscape).join(','),
      ...rows.map((s) =>
        [
          s.supplyId,
          s.itemName,
          s.category,
          s.quantity,
          s.unit,
          s.location,
          s.region,
          s.organization,
          s.linkedIncidentId,
          s.dispatchStatus,
          formatDateCell(s.lastUpdated),
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];
    return lines.join('\r\n');
  }

  const records = ensureExcelRecords(store, false).records;
  const header = [
    'Record ID',
    'Problem',
    'Category',
    'Disaster Type',
    'Location',
    'Region',
    'State',
    'Scale',
    'People Affected',
    'Priority',
    'Resolved?',
    'Supplies Sent',
    'Assigned Team',
    'Status',
    'Reporter / Contact',
    'Reported Date',
    'Last Updated',
    'Notes',
  ];
  const lines = [
    header.map(csvEscape).join(','),
    ...records.map((r) =>
      [
        r.id,
        r.problem,
        r.category,
        r.disasterType,
        r.location,
        r.region,
        r.state,
        r.scale,
        r.peopleAffected ?? '',
        r.priority,
        r.resolved ? 'Yes' : 'No',
        r.suppliesSent,
        r.assignedTeam,
        r.status,
        r.reporterContact,
        formatDateCell(r.reportedDate),
        formatDateCell(r.lastUpdated),
        r.notes,
      ]
        .map(csvEscape)
        .join(',')
    ),
  ];
  return lines.join('\r\n');
}
