import React from 'react';
import { X, Info } from 'lucide-react';
import {
  getAvailabilityMeta,
  getPriorityMeta,
  getStatusMeta,
  getVerificationMeta,
} from '../../utils/format';
import type {
  AvailabilityStatus,
  IncidentStatus,
  PriorityLevel,
  VerificationStatus,
} from '../../types/domain';

export function PriorityLabel({ priority }: { priority: PriorityLevel }) {
  const meta = getPriorityMeta(priority);
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${meta.textColor}`}>
      <span className={`w-2 h-2 rounded-[2px] shrink-0 ${meta.dotColor}`} aria-hidden="true" />
      {meta.label}
    </span>
  );
}

export function StatusLabel({ status }: { status: IncidentStatus }) {
  const meta = getStatusMeta(status);
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${meta.textColor}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.markerColor}`} aria-hidden="true" />
      {status}
    </span>
  );
}

export function VerificationLabel({ status }: { status: VerificationStatus }) {
  const meta = getVerificationMeta(status);
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${meta.textColor}`}>
      <span className={`w-1.5 h-1.5 rounded-[1px] shrink-0 ${meta.markerColor}`} aria-hidden="true" />
      {status}
    </span>
  );
}

export function AvailabilityLabel({ status }: { status: AvailabilityStatus }) {
  const meta = getAvailabilityMeta(status);
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${meta.textColor}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.markerColor}`} aria-hidden="true" />
      {status}
    </span>
  );
}

export function DecisionSupportNote({ text }: { text?: string }) {
  return (
    <div className="flex items-start gap-2.5 px-3.5 py-2.5 bg-[#F5F7FA] border border-slate-200 rounded-md text-xs text-slate-700 leading-relaxed">
      <Info className="w-4 h-4 text-[#3B82F6] shrink-0 mt-0.5" aria-hidden="true" />
      <span>
        {text ||
          'Decision-support only. Human authorisation is required before dispatch.'}
      </span>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#101B2D]">{title}</h1>
        <p className="text-[13px] text-slate-600 mt-1 max-w-2xl leading-snug">{subtitle}</p>
      </div>
      {action && <div className="shrink-0 flex items-center gap-2.5">{action}</div>}
    </div>
  );
}

export function StatMetric({
  label,
  value,
  sublabel,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  tone?: 'default' | 'danger' | 'warning' | 'success' | 'info';
}) {
  const valueTone =
    tone === 'danger'
      ? 'text-[#B91C1C]'
      : tone === 'warning'
        ? 'text-[#B45309]'
        : tone === 'success'
          ? 'text-[#15803D]'
          : tone === 'info'
            ? 'text-[#1D4ED8]'
            : 'text-[#101B2D]';

  return (
    <div className="bg-white border border-slate-200 rounded-md px-5 py-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={`text-2xl font-semibold tracking-tight mt-1.5 font-mono tabular-nums ${valueTone}`}>
        {value}
      </p>
      {sublabel && <p className="text-xs text-slate-500 mt-1">{sublabel}</p>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-14 px-6 text-center bg-white border border-slate-200 rounded-md">
      <h3 className="text-base font-semibold text-[#101B2D]">{title}</h3>
      <p className="text-[13px] text-slate-500 mt-1 max-w-md mx-auto leading-snug">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-[#101B2D]/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className={`w-full ${maxWidth} bg-white border border-slate-200 rounded-md shadow-xl overflow-hidden max-h-[90vh] flex flex-col`}>
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-[#101B2D]">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#101B2D] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
