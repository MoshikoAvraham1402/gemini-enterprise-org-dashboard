import React from 'react';
import { X, Radio, CheckCircle2, Database, Shield } from 'lucide-react';
import { formatNumber } from '../utils/formatters';

export default function SinkSetupModal({ open, onClose, meta }) {
  if (!open) return null;
  const sink = meta?.sink_status || {};

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1F1F]/45 dark:bg-black/65 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-3xl border border-[#DDE3EA] dark:border-[#3C4043] bg-white dark:bg-[#1E1F20] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="h-10 w-10 rounded-2xl bg-[#E6F4EA] dark:bg-[#0D2818] text-[#188038] dark:text-[#81C995] flex items-center justify-center shrink-0">
              <Radio className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
                Live Telemetry, Org Sink & Quota Pipeline
              </h3>
              <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                Project <span className="font-mono">{meta?.project_id || '—'}</span> · Org{' '}
                <span className="font-mono">{meta?.org_id || 'Project-scoped'}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-full p-2 text-[#5F6368] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl border border-[#EEF3F8] dark:border-[#333537] p-3.5 bg-[#F8FAFD] dark:bg-[#282A2C]/70">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
              <Database className="w-3.5 h-3.5 text-[#1A73E8] dark:text-[#8AB4F8]" />
              Historical Events
            </div>
            <p className="mt-1.5 font-mono text-xl font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
              {formatNumber(sink.hist_rows || 0)}
            </p>
            <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] truncate font-mono">{sink.hist_fqn}</p>
          </div>

          <div className="rounded-2xl border border-[#EEF3F8] dark:border-[#333537] p-3.5 bg-[#F8FAFD] dark:bg-[#282A2C]/70">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#188038] dark:text-[#81C995]" />
              Live Sink Activity
            </div>
            <p className="mt-1.5 font-mono text-xl font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
              {formatNumber(sink.live_activity_rows || 0)}
            </p>
            <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
              {sink.live_activity_exists ? 'Streaming table active' : 'Awaiting next turn'}
            </p>
          </div>

          <div className="rounded-2xl border border-[#EEF3F8] dark:border-[#333537] p-3.5 bg-[#F8FAFD] dark:bg-[#282A2C]/70">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
              <Shield className="w-3.5 h-3.5 text-[#9334E6] dark:text-[#C58AF9]" />
              Privacy Guarantee
            </div>
            <p className="mt-1.5 text-xs font-bold text-[#137333] dark:text-[#81C995]">
              Zero Prompt Content
            </p>
            <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
              Only tokens, models, users, quotas & latency metadata are stored.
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
      </div>
    </div>
  );
}
