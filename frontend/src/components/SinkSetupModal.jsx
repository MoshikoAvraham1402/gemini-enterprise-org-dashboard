import React, { useEffect, useId, useRef } from 'react';
import { X, Radio, CheckCircle2, Database, Shield } from 'lucide-react';
import { formatNumber } from '../utils/formatters';

export default function SinkSetupModal({ open, onClose, meta }) {
  const dialogRef = useRef(null);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();
  const sink = meta?.sink_status || {};

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const isOutsideDialog = (e) => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  const handlePointerDown = (e) => {
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      pressedOutsideRef.current = isOutsideDialog(e);
    }
  };

  const handlePointerUp = (e) => {
    if (!('closedBy' in HTMLDialogElement.prototype) && pressedOutsideRef.current && isOutsideDialog(e)) {
      dialogRef.current?.close();
    }
    pressedOutsideRef.current = false;
  };

  return (
    <dialog
      ref={dialogRef}
      {...{ closedby: 'any' }}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose?.();
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      className="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-3xl border border-[#DDE3EA] dark:border-[#3C4043] bg-white dark:bg-[#1E1F20] p-6 text-[#1F1F1F] dark:text-[#E3E3E3] shadow-2xl"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="h-10 w-10 rounded-2xl bg-[#E6F4EA] dark:bg-[#0D2818] text-[#188038] dark:text-[#81C995] flex items-center justify-center shrink-0">
            <Radio className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h1 id={titleId} className="text-base font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
              Live Telemetry, Org Sink & Quota Pipeline
            </h1>
            <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              Project <span className="font-mono">{meta?.project_id || '—'}</span> · Org{' '}
              <span className="font-mono">{meta?.org_id || 'Project-scoped'}</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          autoFocus
          onClick={() => dialogRef.current?.close()}
          aria-label="Close modal"
          className="rounded-full p-2 text-[#5F6368] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] transition-colors"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-[#EEF3F8] dark:border-[#333537] p-3.5 bg-[#F8FAFD] dark:bg-[#282A2C]/70">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
            <Database className="w-3.5 h-3.5 text-[#1A73E8] dark:text-[#8AB4F8]" aria-hidden="true" />
            Historical Events
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
            {formatNumber(sink.hist_rows || 0)}
          </p>
          <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] truncate font-mono">{sink.hist_fqn}</p>
        </div>

        <div className="rounded-2xl border border-[#EEF3F8] dark:border-[#333537] p-3.5 bg-[#F8FAFD] dark:bg-[#282A2C]/70">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#188038] dark:text-[#81C995]" aria-hidden="true" />
            Live Sink Activity
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
            {sink.raw_dataset_isolated ? 'Isolated' : formatNumber(sink.live_activity_rows || 0)}
          </p>
          <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
            {sink.raw_dataset_isolated
              ? 'Authorized View only (zero direct raw read)'
              : sink.live_activity_exists
              ? 'Streaming table active'
              : 'Awaiting next turn'}
          </p>
        </div>

        <div className="rounded-2xl border border-[#EEF3F8] dark:border-[#333537] p-3.5 bg-[#F8FAFD] dark:bg-[#282A2C]/70">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
            <Shield className="w-3.5 h-3.5 text-[#9334E6] dark:text-[#C58AF9]" aria-hidden="true" />
            Privacy Boundary
          </div>
          <p className="mt-1.5 text-xs font-bold text-[#137333] dark:text-[#81C995]">
            Authorized View Isolated
          </p>
          <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
            Runtime SA reads metadata-only v_ge_events with zero direct access to raw logs.
          </p>
        </div>
      </div>

      <div className="mt-5 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F8FAFD] dark:bg-[#131314] p-4">
        <p className="text-xs font-bold text-[#1F1F1F] dark:text-[#E3E3E3] mb-1.5">
          Aggregated Org Cloud Logging Filter ({meta?.logging_sink_name || 'gemini-enterprise-org-bq-sink'})
        </p>
        <pre className="text-[11px] font-mono text-[#444746] dark:text-[#C4C7C5] whitespace-pre-wrap break-all">
{`logName:"discoveryengine.googleapis.com%2Fgemini_enterprise_user_activity"
OR logName:"discoveryengine.googleapis.com%2Fgen_ai.client.inference.operation.details"
OR logName:"discoveryengine.googleapis.com%2Fconnector_activity"`}
        </pre>
      </div>
    </dialog>
  );
}
