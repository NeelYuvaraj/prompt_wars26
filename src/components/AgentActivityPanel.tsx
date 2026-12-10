import {
  Bell,
  CheckCircle2,
  Cpu,
  Eye,
  GitCompareArrows,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { AgentExecutionLog, AgentName } from '../shared/types';

const AGENTS: Array<{
  name: AgentName;
  role: string;
  Icon: typeof Eye;
}> = [
  { name: 'Image Agent', role: 'Vision attribute extraction & hash caching', Icon: Eye },
  { name: 'Matching Agent', role: 'Weighted 5-factor candidate scoring', Icon: GitCompareArrows },
  { name: 'Verification Agent', role: 'Confidential Q&A generation & scoring', Icon: ShieldCheck },
  { name: 'Notification Agent', role: 'Owner & reviewer alert dispatch', Icon: Bell },
  { name: 'Orchestrator', role: 'Deterministic end-to-end coordination', Icon: Cpu },
];

export function AgentActivityPanel({
  logs,
  compact = false,
}: {
  logs: AgentExecutionLog[];
  compact?: boolean;
}) {
  const latestByAgent = new Map<AgentName, AgentExecutionLog>();
  for (const log of logs) {
    if (!latestByAgent.has(log.agent_name)) {
      latestByAgent.set(log.agent_name, log);
    }
  }

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  return (
    <section
      aria-label="AI Agent Activity"
      className="bg-[#111319] border border-white/[0.08] rounded-xl overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">Multi-Agent Orchestration Activity</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Live backend execution logs from the five coordinated agents
          </p>
        </div>
        <span className="text-xs font-mono text-slate-400 tabular-nums">
          {logs.length} recorded events
        </span>
      </div>

      {/* Five Specialised Agents Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06] border-b border-white/[0.08]">
        {AGENTS.map(({ name, role, Icon }) => {
          const latest = latestByAgent.get(name);
          const statusLabel = latest ? latest.status : 'idle';
          return (
            <div key={name} className="p-4 flex flex-col justify-between gap-3 bg-[#111319] min-w-0">
              <div>
                <div className="flex items-center gap-2 text-sm font-medium text-white">
                  <Icon className="w-4 h-4 text-indigo-400 shrink-0" aria-hidden="true" />
                  <span className="truncate">{name}</span>
                </div>
                <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-mono text-slate-300">
                  {statusLabel === 'completed' ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
                  ) : statusLabel === 'failed' ? (
                    <XCircle className="w-3 h-3 text-rose-400 shrink-0" aria-hidden="true" />
                  ) : null}
                  <span className="capitalize">{statusLabel}</span>
                </div>
                <p className="text-xs text-slate-400 mt-1.5">{role}</p>
              </div>

              {latest ? (
                <div className="pt-2 border-t border-white/[0.06] space-y-1">
                  <div className="text-xs text-slate-200 font-medium line-clamp-1">
                    {latest.task_name}
                  </div>
                  <div className="text-xs text-slate-400 line-clamp-2">{latest.result_summary}</div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums pt-1">
                    <span>{formatTime(latest.created_at)}</span>
                    <span>
                      {latest.duration_ms}ms · {latest.ai_mode}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="pt-2 border-t border-white/[0.06] text-xs text-slate-400">
                  Awaiting next workflow event
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Recent Execution History */}
      {!compact && (
        <div className="divide-y divide-white/[0.06] max-h-72 overflow-y-auto">
          {logs.slice(0, 12).map((log) => (
            <div
              key={log.id}
              className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-white/[0.02] transition-colors"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-indigo-300">{log.agent_name}</span>
                  <span aria-hidden="true" className="text-slate-500">
                    →
                  </span>
                  <span className="text-slate-200">{log.task_name}</span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5 truncate">{log.result_summary}</p>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono text-slate-400 tabular-nums shrink-0">
                <span>{log.status}</span>
                <span aria-hidden="true">·</span>
                <span>{log.duration_ms}ms</span>
                <span aria-hidden="true">·</span>
                <span>{formatTime(log.created_at)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
