import React from 'react';
import { X, Radio, CheckCircle2, Database, Shield } from 'lucide-react';
import { formatNumber } from '../utils/formatters';

export default function SinkSetupModal({ open, onClose, meta }) {
  if (!open) return null;
  const sink = meta?.sink_status || {};

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Radio className="w-5 h-5 text-emerald-500" />
            <div>
              <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                Live Telemetry, Org Sink & Quota Pipeline
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Project <span className="font-mono">{meta?.project_id || '—'}</span> · Org{' '}
                <span className="font-mono">{meta?.org_id || 'Project-scoped'}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 bg-zinc-50 dark:bg-zinc-900/50">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              <Database className="w-3.5 h-3.5 text-blue-500" />
              Historical Events
            </div>
            <p className="mt-1 font-mono text-xl font-bold text-zinc-950 dark:text-zinc-50">
              {formatNumber(sink.hist_rows || 0)}
            </p>
            <p className="text-[11px] text-zinc-500 truncate font-mono">{sink.hist_fqn}</p>
          </div>

          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 bg-zinc-50 dark:bg-zinc-900/50">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              Live Sink Activity
            </div>
            <p className="mt-1 font-mono text-xl font-bold text-zinc-950 dark:text-zinc-50">
              {formatNumber(sink.live_activity_rows || 0)}
            </p>
            <p className="text-[11px] text-zinc-500">
              {sink.live_activity_exists ? 'Streaming table active' : 'Awaiting next turn'}
            </p>
          </div>

          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 bg-zinc-50 dark:bg-zinc-900/50">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              <Shield className="w-3.5 h-3.5 text-violet-500" />
              Privacy Guarantee
            </div>
            <p className="mt-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              Zero Prompt Content
            </p>
            <p className="text-[11px] text-zinc-500">
              Only tokens, models, users, quotas & latency metadata are stored.
            </p>
          </div>
        </div>

        <div className="mt-5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3.5">
          <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
            Aggregated Org Cloud Logging Filter ({meta?.logging_sink_name || 'gemini-enterprise-org-bq-sink'})
          </p>
          <pre className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400 whitespace-pre-wrap break-all">
{`logName:"discoveryengine.googleapis.com%2Fgemini_enterprise_user_activity"
OR logName:"discoveryengine.googleapis.com%2Fgen_ai.client.inference.operation.details"
OR logName:"discoveryengine.googleapis.com%2Fconnector_activity"`}
          </pre>
        </div>
      </div>
    </div>
  );
}
