import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type {
  ExcelDatabaseRecord,
  ExcelDatabaseScale,
  ExcelFolderFile,
  ExcelSummaryStats,
  ExcelSupplyRow,
  PriorityLevel,
} from '../types/domain';
import { EmptyState, PageHeader, PriorityLabel } from '../components/ui/Primitives';
import { formatDateTime } from '../utils/format';

type ActiveSheet = 'incidents' | 'supplies' | 'summary';

const SCALE_OPTIONS: ExcelDatabaseScale[] = ['Minor', 'Moderate', 'Severe', 'Catastrophic'];
const PRIORITY_OPTIONS: PriorityLevel[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const STATUS_OPTIONS = [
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
const CATEGORY_OPTIONS = [
  'Medical Assistance',
  'Food and Water',
  'Rescue Assistance',
  'Shelter',
  'Transportation',
  'Infrastructure Damage',
  'General Assistance',
];
const DISASTER_OPTIONS = ['Flood', 'Cyclone', 'Earthquake', 'Landslide', 'Wildfire', 'Other'];

interface RecordFormState {
  problem: string;
  category: string;
  disasterType: string;
  location: string;
  region: string;
  state: string;
  scale: ExcelDatabaseScale;
  peopleAffected: string;
  priority: PriorityLevel;
  resolved: boolean;
  suppliesSent: string;
  assignedTeam: string;
  status: string;
  reporterContact: string;
  notes: string;
}

const EMPTY_FORM: RecordFormState = {
  problem: '',
  category: 'Food and Water',
  disasterType: 'Flood',
  location: '',
  region: '',
  state: 'Telangana',
  scale: 'Moderate',
  peopleAffected: '',
  priority: 'HIGH',
  resolved: false,
  suppliesSent: '',
  assignedTeam: 'Unassigned',
  status: 'Reported',
  reporterContact: '',
  notes: '',
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getScaleStyle(scale: ExcelDatabaseScale): string {
  if (scale === 'Catastrophic') return 'bg-red-50 text-[#B91C1C] border-red-200';
  if (scale === 'Severe') return 'bg-orange-50 text-[#C2410C] border-orange-200';
  if (scale === 'Moderate') return 'bg-amber-50 text-[#A16207] border-amber-200';
  return 'bg-emerald-50 text-[#15803D] border-emerald-200';
}

export function ExcelDatabasePage() {
  const { user, subscribeWS, pushToast } = useAuth();
  const [folderName, setFolderName] = useState('database');
  const [files, setFiles] = useState<ExcelFolderFile[]>([]);
  const [records, setRecords] = useState<ExcelDatabaseRecord[]>([]);
  const [supplies, setSupplies] = useState<ExcelSupplyRow[]>([]);
  const [summary, setSummary] = useState<ExcelSummaryStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('incidents');
  const [search, setSearch] = useState('');
  const [resolvedFilter, setResolvedFilter] = useState<'all' | 'yes' | 'no'>('all');
  const [scaleFilter, setScaleFilter] = useState<'all' | ExcelDatabaseScale>('all');

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<ExcelDatabaseRecord | null>(null);
  const [form, setForm] = useState<RecordFormState>(EMPTY_FORM);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<ExcelDatabaseRecord | null>(null);

  const canAccess = user?.role === 'admin' || user?.role === 'responder' || user?.role === 'ngo';
  const isAdmin = user?.role === 'admin';

  const loadDatabase = useCallback(async () => {
    setError(null);
    try {
      const res = await api.getExcelDatabase();
      setFolderName(res.folderName);
      setFiles(res.files);
      setRecords(res.records);
      setSupplies(res.supplies);
      setSummary(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Excel database folder.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canAccess) {
      void loadDatabase();
    } else {
      setLoading(false);
    }
  }, [canAccess, loadDatabase]);

  useEffect(() => {
    if (!canAccess) return;
    return subscribeWS((msg) => {
      if (msg.type === 'incident:created') {
        pushToast(`New report ${msg.payload.id} added to Excel Database.`, 'info');
        void loadDatabase();
      } else if (
        msg.type === 'excel_db:updated' ||
        msg.type === 'incident:updated' ||
        msg.type === 'assignment:created' ||
        msg.type === 'assignment:updated'
      ) {
        void loadDatabase();
      }
    });
  }, [canAccess, subscribeWS, loadDatabase, pushToast]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (resolvedFilter === 'yes' && !r.resolved) return false;
      if (resolvedFilter === 'no' && r.resolved) return false;
      if (scaleFilter !== 'all' && r.scale !== scaleFilter) return false;
      if (q) {
        const hay = [
          r.id,
          r.problem,
          r.category,
          r.disasterType,
          r.location,
          r.region,
          r.state,
          r.suppliesSent,
          r.assignedTeam,
          r.status,
          r.notes,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, search, resolvedFilter, scaleFilter]);

  const filteredSupplies = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return supplies;
    return supplies.filter((s) =>
      [s.supplyId, s.itemName, s.category, s.location, s.region, s.organization, s.linkedIncidentId, s.dispatchStatus]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [supplies, search]);

  if (!canAccess) {
    return (
      <div className="bg-white border border-emerald-950/10 rounded-md p-8 text-center">
        <ShieldCheck className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-base font-semibold text-[#163B2B] mt-3">
          Authorised access required
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          The Excel Database folder is restricted to administrators, responders, and NGO coordinators.
        </p>
      </div>
    );
  }

  const openAddModal = () => {
    setEditingRecord(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEditModal = (rec: ExcelDatabaseRecord) => {
    setEditingRecord(rec);
    setForm({
      problem: rec.problem,
      category: rec.category,
      disasterType: rec.disasterType,
      location: rec.location,
      region: rec.region,
      state: rec.state,
      scale: rec.scale,
      peopleAffected: rec.peopleAffected !== null ? String(rec.peopleAffected) : '',
      priority: rec.priority,
      resolved: rec.resolved,
      suppliesSent: rec.suppliesSent,
      assignedTeam: rec.assignedTeam,
      status: rec.status,
      reporterContact: rec.reporterContact,
      notes: rec.notes,
    });
    setModalOpen(true);
  };

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.problem.trim() || !form.location.trim() || !form.region.trim()) {
      pushToast('Problem, Location, and Region are required.', 'warning');
      return;
    }
    const parsedPeople =
      form.peopleAffected.trim() === '' ? null : Math.max(0, Number(form.peopleAffected) || 0);

    const payload = {
      problem: form.problem.trim(),
      category: form.category,
      disasterType: form.disasterType,
      location: form.location.trim(),
      region: form.region.trim(),
      state: form.state.trim() || 'Telangana',
      scale: form.scale,
      peopleAffected: parsedPeople,
      priority: form.priority,
      resolved: form.resolved,
      suppliesSent: form.suppliesSent.trim() || 'Pending dispatch',
      assignedTeam: form.assignedTeam.trim() || 'Unassigned',
      status: form.status,
      reporterContact: form.reporterContact.trim() || 'Not provided',
      notes: form.notes.trim(),
    };

    setSaving(true);
    try {
      if (editingRecord) {
        const res = await api.updateExcelRecord(editingRecord.id, payload);
        setRecords((prev) => prev.map((r) => (r.id === res.record.id ? res.record : r)));
        setFiles(res.files);
        setSummary(res.summary);
        pushToast(`Updated ${res.record.id} and refreshed Excel folder.`, 'success');
      } else {
        const res = await api.createExcelRecord(payload);
        setRecords((prev) => [res.record, ...prev]);
        setFiles(res.files);
        setSummary(res.summary);
        pushToast(`Added ${res.record.id} and saved to Excel folder.`, 'success');
      }
      setModalOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to save record.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleResolved = async (rec: ExcelDatabaseRecord) => {
    const nextResolved = !rec.resolved;
    try {
      const res = await api.updateExcelRecord(rec.id, {
        resolved: nextResolved,
        status: nextResolved ? 'Resolved' : 'In Progress',
      });
      setRecords((prev) => prev.map((r) => (r.id === res.record.id ? res.record : r)));
      setFiles(res.files);
      setSummary(res.summary);
      pushToast(
        `${rec.id} marked as ${nextResolved ? 'Resolved (Yes)' : 'Unresolved (No)'}.`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update status.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await api.deleteExcelRecord(deleteTarget.id);
      setRecords((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      setFiles(res.files);
      setSummary(res.summary);
      pushToast(`Deleted ${deleteTarget.id} from Excel database.`, 'info');
      setDeleteTarget(null);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to delete record.', 'error');
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await api.syncExcelDatabase();
      setFiles(res.files);
      setRecords(res.records);
      setSupplies(res.supplies);
      setSummary(res.summary);
      pushToast(
        `Synced Excel folder (${res.added} added, ${res.updated} updated).`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to sync Excel database.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleDownloadXlsx = async (key: ExcelFolderFile['key'], fileName: string) => {
    setDownloadingKey(key);
    try {
      await api.downloadExcelFile(key, fileName);
      pushToast(`Downloaded ${fileName}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Excel download failed.', 'error');
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleDownloadCsv = async (sheet: 'incidents' | 'supplies') => {
    setDownloadingKey(`csv-${sheet}`);
    try {
      await api.downloadExcelCsv(sheet);
      pushToast(`Downloaded ${sheet === 'supplies' ? '02_Supplies_Sent.csv' : '01_Incident_Records.csv'}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'CSV download failed.', 'error');
    } finally {
      setDownloadingKey(null);
    }
  };

  const severeCount = (summary?.byScale.Severe ?? 0) + (summary?.byScale.Catastrophic ?? 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Excel Database Folder"
        subtitle="Structured workbook tracking problems, locations, scale, resolution, supplies, and status."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#163B2B] bg-white border border-emerald-950/20 rounded-md hover:bg-[#F1F8F2] disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing…' : 'Sync Live Data'}
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadXlsx('master', 'ReliefNet_Master_Database.xlsx')}
              disabled={downloadingKey === 'master'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              {downloadingKey === 'master' ? 'Preparing…' : 'Download Full Workbook (.xlsx)'}
            </button>
          </div>
        }
      />

      {error && (
        <div className="p-4 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Database Folder Explorer */}
      <div className="bg-white border border-emerald-950/15 rounded-md overflow-hidden">
        <div className="px-4 py-3 bg-[#163B2B] text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <FolderOpen className="w-4 h-4 text-[#86EFAC]" />
            <span>Folder: /{folderName}/</span>
          </div>
          <span className="text-[11px] font-mono text-emerald-100/80">
            {files.length} Excel workbooks · auto-updated on every edit
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-emerald-950/10">
          {files.map((file) => {
            const isSheetActive =
              (file.key === 'incidents' && activeSheet === 'incidents') ||
              (file.key === 'supplies' && activeSheet === 'supplies') ||
              (file.key === 'summary' && activeSheet === 'summary');
            return (
              <div
                key={file.key}
                className={`p-4 flex flex-col justify-between gap-3 transition-colors ${
                  isSheetActive ? 'bg-[#F1F8F2]' : 'bg-white hover:bg-slate-50/70'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <FileSpreadsheet className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                    <span className="text-[10px] font-mono text-slate-500">
                      {formatFileSize(file.sizeBytes)}
                    </span>
                  </div>
                  <p className="text-xs font-bold font-mono text-[#163B2B] break-all">
                    {file.fileName}
                  </p>
                  <p className="text-[11px] text-slate-600 leading-snug">{file.label}</p>
                  <p className="text-[10px] text-slate-400">
                    {file.rowCount} rows · {formatDateTime(file.updatedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  {file.key !== 'master' && (
                    <button
                      type="button"
                      onClick={() => setActiveSheet(file.key as ActiveSheet)}
                      className={`flex-1 px-2.5 py-1.5 text-[11px] font-semibold rounded border transition-colors ${
                        isSheetActive
                          ? 'bg-[#163B2B] text-white border-[#163B2B]'
                          : 'bg-white text-[#163B2B] border-emerald-950/20 hover:bg-[#F1F8F2]'
                      }`}
                    >
                      {isSheetActive ? 'Viewing' : 'Open Sheet'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={downloadingKey === file.key}
                    onClick={() => void handleDownloadXlsx(file.key, file.fileName)}
                    className={`${
                      file.key === 'master' ? 'w-full' : 'shrink-0'
                    } inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded bg-[#15803D] hover:bg-[#166534] text-white disabled:opacity-60`}
                  >
                    <Download className="w-3 h-3" />
                    {file.key === 'master' ? 'Download .xlsx' : '.xlsx'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Summary KPI Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total Records', val: summary?.totalRecords ?? 0, color: 'text-[#163B2B]' },
          { label: 'Resolved (Yes)', val: summary?.resolvedCount ?? 0, color: 'text-[#15803D]' },
          { label: 'Unresolved (No)', val: summary?.unresolvedCount ?? 0, color: 'text-[#B91C1C]' },
          { label: 'Resolution Rate', val: `${summary?.resolutionRatePct ?? 0}%`, color: 'text-[#166534]' },
          { label: 'Severe / Catastrophic', val: severeCount, color: 'text-[#C2410C]' },
          { label: 'Supplies Sent', val: summary?.withSuppliesCount ?? 0, color: 'text-[#163B2B]' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white border border-emerald-950/10 rounded-md px-4 py-3"
          >
            <p className="text-[11px] text-slate-500 font-medium">{kpi.label}</p>
            <p className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${kpi.color}`}>
              {kpi.val}
            </p>
          </div>
        ))}
      </div>

      {/* Sheet Tabs + Toolbar */}
      <div className="bg-white border border-emerald-950/15 rounded-md overflow-hidden">
        <div className="px-4 pt-3 border-b border-emerald-950/10 bg-[#F1F8F2] flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap gap-1">
            {[
              { id: 'incidents' as const, label: '01_Incident_Records', count: records.length },
              { id: 'supplies' as const, label: '02_Supplies_Sent', count: supplies.length },
              { id: 'summary' as const, label: '03_Resolution_Summary', count: null },
            ].map((tab) => {
              const active = activeSheet === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSheet(tab.id)}
                  className={`px-3.5 py-2 text-xs font-semibold font-mono rounded-t border-t border-l border-r transition-colors ${
                    active
                      ? 'bg-white text-[#15803D] border-emerald-950/15 -mb-px'
                      : 'bg-emerald-50/70 text-slate-600 border-transparent hover:text-[#163B2B]'
                  }`}
                >
                  {tab.label}
                  {tab.count !== null ? ` (${tab.count})` : ''}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 pb-2">
            {activeSheet === 'incidents' && (
              <>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#163B2B] hover:bg-[#15803D] rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Record
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadCsv('incidents')}
                  disabled={downloadingKey === 'csv-incidents'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#163B2B] bg-white border border-emerald-950/20 rounded-md hover:bg-emerald-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </>
            )}
            {activeSheet === 'supplies' && (
              <button
                type="button"
                onClick={() => void handleDownloadCsv('supplies')}
                disabled={downloadingKey === 'csv-supplies'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#163B2B] bg-white border border-emerald-950/20 rounded-md hover:bg-emerald-50"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            )}
          </div>
        </div>

        {/* Search & Filters */}
        {activeSheet !== 'summary' && (
          <div className="p-4 border-b border-emerald-950/10 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  activeSheet === 'incidents'
                    ? 'Search problem, location, region, supplies sent, status…'
                    : 'Search supply item, category, destination, organization…'
                }
                className="w-full pl-9 pr-3 py-2 text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md focus:outline-none focus:border-[#15803D]"
              />
            </div>
            {activeSheet === 'incidents' && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  value={resolvedFilter}
                  onChange={(e) => setResolvedFilter(e.target.value as 'all' | 'yes' | 'no')}
                  className="text-xs border border-emerald-950/20 rounded-md px-3 py-2 bg-white"
                  aria-label="Filter by resolved status"
                >
                  <option value="all">Resolved: All</option>
                  <option value="yes">Resolved: Yes</option>
                  <option value="no">Resolved: No</option>
                </select>
                <select
                  value={scaleFilter}
                  onChange={(e) =>
                    setScaleFilter(e.target.value as 'all' | ExcelDatabaseScale)
                  }
                  className="text-xs border border-emerald-950/20 rounded-md px-3 py-2 bg-white"
                  aria-label="Filter by scale"
                >
                  <option value="all">Scale: All</option>
                  {SCALE_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      Scale: {s}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {/* Sheet Body */}
        {loading ? (
          <div className="p-8 space-y-2.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="h-10 bg-emerald-50 rounded animate-pulse" />
            ))}
          </div>
        ) : activeSheet === 'incidents' ? (
          filteredRecords.length === 0 ? (
            <div className="p-8">
              <EmptyState
                title="No matching rows in Incident Records"
                description="Adjust your search or filters, or add a new record."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs min-w-[1380px]">
                <thead>
                  <tr className="bg-slate-100 text-[10px] font-mono text-slate-500 border-b border-slate-200">
                    <th className="w-10 px-2 py-1 text-center border-r border-slate-200">#</th>
                    <th className="px-3 py-1 text-left border-r border-slate-200">A</th>
                    <th className="px-3 py-1 text-left border-r border-slate-200">B</th>
                    <th className="px-3 py-1 text-left border-r border-slate-200">C</th>
                    <th className="px-3 py-1 text-left border-r border-slate-200">D</th>
                    <th className="px-3 py-1 text-left border-r border-slate-200">E</th>
                    <th className="px-3 py-1 text-left border-r border-slate-200">F</th>
                    <th className="px-3 py-1 text-left border-r border-slate-200">G</th>
                    <th className="px-3 py-1 text-left border-r border-slate-200">H</th>
                    <th className="px-3 py-1 text-left border-r border-slate-200">I</th>
                    <th className="px-3 py-1 text-left border-r border-slate-200">J</th>
                    <th className="px-3 py-1 text-center">Actions</th>
                  </tr>
                  <tr className="bg-[#F1F8F2] text-[11px] font-semibold text-[#163B2B] border-b border-emerald-950/15">
                    <th className="px-2 py-2.5 text-center border-r border-emerald-950/10 font-mono text-slate-400">
                      Row
                    </th>
                    <th className="px-3 py-2.5 text-left border-r border-emerald-950/10 whitespace-nowrap">
                      Record ID
                    </th>
                    <th className="px-3 py-2.5 text-left border-r border-emerald-950/10 min-w-[230px]">
                      Problem
                    </th>
                    <th className="px-3 py-2.5 text-left border-r border-emerald-950/10 min-w-[170px]">
                      Location
                    </th>
                    <th className="px-3 py-2.5 text-left border-r border-emerald-950/10 whitespace-nowrap">
                      Scale
                    </th>
                    <th className="px-3 py-2.5 text-left border-r border-emerald-950/10 whitespace-nowrap">
                      Affected
                    </th>
                    <th className="px-3 py-2.5 text-left border-r border-emerald-950/10 whitespace-nowrap">
                      Priority
                    </th>
                    <th className="px-3 py-2.5 text-left border-r border-emerald-950/10 whitespace-nowrap">
                      Resolved?
                    </th>
                    <th className="px-3 py-2.5 text-left border-r border-emerald-950/10 min-w-[210px]">
                      Supplies Sent
                    </th>
                    <th className="px-3 py-2.5 text-left border-r border-emerald-950/10 whitespace-nowrap">
                      Status
                    </th>
                    <th className="px-3 py-2.5 text-left border-r border-emerald-950/10 whitespace-nowrap">
                      Assigned Team
                    </th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Edit / Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredRecords.map((rec, idx) => (
                    <tr
                      key={rec.id}
                      className={idx % 2 === 1 ? 'bg-[#F8FCF9] hover:bg-emerald-50/60' : 'bg-white hover:bg-emerald-50/60'}
                    >
                      <td className="px-2 py-2.5 text-center font-mono text-[11px] text-slate-400 border-r border-slate-200 bg-slate-50">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-[#163B2B] border-r border-slate-200 whitespace-nowrap">
                        {rec.id}
                      </td>
                      <td className="px-3 py-2.5 border-r border-slate-200">
                        <p className="font-medium text-[#1F2937] leading-snug">{rec.problem}</p>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {rec.category} · {rec.disasterType}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 border-r border-slate-200">
                        <p className="text-[#1F2937] leading-snug">{rec.location}</p>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {rec.region}
                          {rec.state ? `, ${rec.state}` : ''}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 border-r border-slate-200 whitespace-nowrap">
                        <span
                          className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded border ${getScaleStyle(
                            rec.scale
                          )}`}
                        >
                          {rec.scale}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-slate-700 border-r border-slate-200 whitespace-nowrap">
                        {rec.peopleAffected ?? '—'}
                      </td>
                      <td className="px-3 py-2.5 border-r border-slate-200 whitespace-nowrap">
                        <PriorityLabel priority={rec.priority} />
                      </td>
                      <td className="px-3 py-2.5 border-r border-slate-200 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleToggleResolved(rec)}
                          title="Click to toggle Resolved status"
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors ${
                            rec.resolved
                              ? 'bg-emerald-50 text-[#15803D] border-emerald-300 hover:bg-emerald-100'
                              : 'bg-red-50 text-[#B91C1C] border-red-200 hover:bg-red-100'
                          }`}
                        >
                          {rec.resolved ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <XCircle className="w-3 h-3" />
                          )}
                          {rec.resolved ? 'Yes' : 'No'}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 border-r border-slate-200 leading-snug">
                        {rec.suppliesSent || 'Pending dispatch'}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-[#163B2B] border-r border-slate-200 whitespace-nowrap">
                        {rec.status}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 border-r border-slate-200 whitespace-nowrap">
                        {rec.assignedTeam}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(rec)}
                            className="p-1.5 text-[#163B2B] hover:bg-emerald-100 rounded border border-emerald-950/15"
                            title="Edit row"
                            aria-label={`Edit ${rec.id}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(rec)}
                              className="p-1.5 text-[#B91C1C] hover:bg-red-50 rounded border border-red-200"
                              title="Delete row"
                              aria-label={`Delete ${rec.id}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : activeSheet === 'supplies' ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs min-w-[1050px]">
              <thead>
                <tr className="bg-[#F1F8F2] text-[11px] font-semibold text-[#163B2B] border-b border-emerald-950/15">
                  <th className="px-2 py-2.5 text-center border-r border-emerald-950/10 font-mono text-slate-400">
                    Row
                  </th>
                  <th className="px-3 py-2.5 text-left border-r border-emerald-950/10">Supply ID</th>
                  <th className="px-3 py-2.5 text-left border-r border-emerald-950/10">Supply Item</th>
                  <th className="px-3 py-2.5 text-left border-r border-emerald-950/10">Category</th>
                  <th className="px-3 py-2.5 text-left border-r border-emerald-950/10">Quantity</th>
                  <th className="px-3 py-2.5 text-left border-r border-emerald-950/10">Destination</th>
                  <th className="px-3 py-2.5 text-left border-r border-emerald-950/10">Organization</th>
                  <th className="px-3 py-2.5 text-left border-r border-emerald-950/10">Linked Incident</th>
                  <th className="px-3 py-2.5 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredSupplies.map((s, idx) => (
                  <tr
                    key={`${s.supplyId}-${idx}`}
                    className={idx % 2 === 1 ? 'bg-[#F8FCF9]' : 'bg-white'}
                  >
                    <td className="px-2 py-2.5 text-center font-mono text-[11px] text-slate-400 border-r border-slate-200 bg-slate-50">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold text-[#163B2B] border-r border-slate-200 whitespace-nowrap">
                      {s.supplyId}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-[#1F2937] border-r border-slate-200">
                      {s.itemName}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 border-r border-slate-200 whitespace-nowrap">
                      {s.category}
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-[#163B2B] border-r border-slate-200 whitespace-nowrap">
                      {s.quantity} {s.unit}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 border-r border-slate-200">
                      {s.location} ({s.region})
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 border-r border-slate-200">
                      {s.organization}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-[#166534] border-r border-slate-200 whitespace-nowrap">
                      {s.linkedIncidentId}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-[#163B2B] whitespace-nowrap">
                      {s.dispatchStatus}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="border border-emerald-950/15 rounded-md overflow-hidden">
              <div className="px-3.5 py-2.5 bg-[#F1F8F2] border-b border-emerald-950/10 text-xs font-semibold text-[#163B2B]">
                Breakdown by Scale
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-200">
                  {SCALE_OPTIONS.map((scale) => (
                    <tr key={scale}>
                      <td className="px-3.5 py-2.5 font-medium text-[#1F2937]">{scale}</td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-bold text-[#163B2B]">
                        {summary?.byScale[scale] ?? 0}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="border border-emerald-950/15 rounded-md overflow-hidden">
              <div className="px-3.5 py-2.5 bg-[#F1F8F2] border-b border-emerald-950/10 text-xs font-semibold text-[#163B2B]">
                Breakdown by Category
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 text-[10px] text-slate-500 border-b border-slate-200">
                    <th className="px-3 py-2 text-left">Category</th>
                    <th className="px-2 py-2 text-right">Total</th>
                    <th className="px-2 py-2 text-right">Yes</th>
                    <th className="px-3 py-2 text-right">No</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(summary?.byCategory ?? []).map((row) => (
                    <tr key={row.category}>
                      <td className="px-3 py-2 font-medium text-[#1F2937]">{row.category}</td>
                      <td className="px-2 py-2 text-right font-mono">{row.total}</td>
                      <td className="px-2 py-2 text-right font-mono text-[#15803D]">{row.resolved}</td>
                      <td className="px-3 py-2 text-right font-mono text-[#B91C1C]">{row.unresolved}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="border border-emerald-950/15 rounded-md overflow-hidden">
              <div className="px-3.5 py-2.5 bg-[#F1F8F2] border-b border-emerald-950/10 text-xs font-semibold text-[#163B2B]">
                Breakdown by Region
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 text-[10px] text-slate-500 border-b border-slate-200">
                    <th className="px-3 py-2 text-left">Region</th>
                    <th className="px-2 py-2 text-right">Total</th>
                    <th className="px-2 py-2 text-right">Yes</th>
                    <th className="px-3 py-2 text-right">No</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(summary?.byRegion ?? []).map((row) => (
                    <tr key={row.region}>
                      <td className="px-3 py-2 font-medium text-[#1F2937]">{row.region}</td>
                      <td className="px-2 py-2 text-right font-mono">{row.total}</td>
                      <td className="px-2 py-2 text-right font-mono text-[#15803D]">{row.resolved}</td>
                      <td className="px-3 py-2 text-right font-mono text-[#B91C1C]">{row.unresolved}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Record Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[1100] bg-[#163B2B]/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveRecord}
            className="bg-white border border-emerald-950/20 rounded-md shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="px-5 py-3.5 bg-[#163B2B] text-white flex items-center justify-between sticky top-0">
              <h3 className="text-sm font-bold">
                {editingRecord ? `Edit Record (${editingRecord.id})` : 'Add New Excel Record'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-emerald-100 hover:text-white"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#163B2B] mb-1">Problem *</label>
                <input
                  type="text"
                  required
                  value={form.problem}
                  onChange={(e) => setForm((f) => ({ ...f, problem: e.target.value }))}
                  placeholder="Describe the emergency or relief issue"
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md bg-[#F1F8F2]/50 focus:outline-none focus:border-[#15803D]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#163B2B] mb-1">Category</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md bg-white"
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[#163B2B] mb-1">Disaster Type</label>
                <select
                  value={form.disasterType}
                  onChange={(e) => setForm((f) => ({ ...f, disasterType: e.target.value }))}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md bg-white"
                >
                  {DISASTER_OPTIONS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[#163B2B] mb-1">Location *</label>
                <input
                  type="text"
                  required
                  value={form.location}
                  onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                  placeholder="Street, ward, or landmark"
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#163B2B] mb-1">Region *</label>
                <input
                  type="text"
                  required
                  value={form.region}
                  onChange={(e) => setForm((f) => ({ ...f, region: e.target.value }))}
                  placeholder="e.g. LB Nagar Zone"
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#163B2B] mb-1">State</label>
                <input
                  type="text"
                  value={form.state}
                  onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#163B2B] mb-1">Scale</label>
                <select
                  value={form.scale}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, scale: e.target.value as ExcelDatabaseScale }))
                  }
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md bg-white"
                >
                  {SCALE_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[#163B2B] mb-1">People Affected</label>
                <input
                  type="number"
                  min={0}
                  value={form.peopleAffected}
                  onChange={(e) => setForm((f) => ({ ...f, peopleAffected: e.target.value }))}
                  placeholder="Number of people"
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#163B2B] mb-1">Priority</label>
                <select
                  value={form.priority}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, priority: e.target.value as PriorityLevel }))
                  }
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md bg-white"
                >
                  {PRIORITY_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[#163B2B] mb-1">Status</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md bg-white"
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center pt-5">
                <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-[#163B2B]">
                  <input
                    type="checkbox"
                    checked={form.resolved}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        resolved: e.target.checked,
                        status: e.target.checked ? 'Resolved' : f.status === 'Resolved' ? 'In Progress' : f.status,
                      }))
                    }
                    className="rounded accent-[#15803D]"
                  />
                  Problem Resolved (Yes)
                </label>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#163B2B] mb-1">Supplies Sent</label>
                <input
                  type="text"
                  value={form.suppliesSent}
                  onChange={(e) => setForm((f) => ({ ...f, suppliesSent: e.target.value }))}
                  placeholder="e.g. 200 Water Kits, 50 Food Packs, 1 Medical Team"
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#163B2B] mb-1">Assigned Team</label>
                <input
                  type="text"
                  value={form.assignedTeam}
                  onChange={(e) => setForm((f) => ({ ...f, assignedTeam: e.target.value }))}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#163B2B] mb-1">Reporter / Contact</label>
                <input
                  type="text"
                  value={form.reporterContact}
                  onChange={(e) => setForm((f) => ({ ...f, reporterContact: e.target.value }))}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#163B2B] mb-1">Notes</label>
                <textarea
                  rows={3}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full px-3 py-2 border border-emerald-950/20 rounded-md"
                />
              </div>
            </div>

            <div className="px-5 py-3 bg-[#F1F8F2] border-t border-emerald-950/10 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-emerald-950/20 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-60"
              >
                {saving ? 'Saving…' : editingRecord ? 'Save & Update Excel' : 'Add & Save Excel'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[1100] bg-[#163B2B]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-emerald-950/20 rounded-md shadow-2xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-sm font-bold text-[#163B2B]">
              Delete Record {deleteTarget.id}?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              This removes <strong>{deleteTarget.problem}</strong> from the Excel Database and
              regenerates the workbook files in <span className="font-mono">/{folderName}/</span>.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-600 bg-white border border-emerald-950/20 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-md"
              >
                Delete Row
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
