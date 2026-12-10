import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AgentActivityPanel } from '../components/AgentActivityPanel';
import type {
  AgentExecutionLog,
  FoundReport,
  LostReport,
  NotificationRecord,
  PlatformStats,
} from '../shared/types';

export function DashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [lost, setLost] = useState<LostReport[]>([]);
  const [found, setFound] = useState<FoundReport[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [logs, setLogs] = useState<AgentExecutionLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [statsRes, itemsRes, logsRes] = await Promise.all([
          api.getStats(),
          api.getItems(),
          api.getAgentLogs(),
        ]);
        if (!active) return;
        setStats(statsRes);
        setLost(itemsRes.lost);
        setFound(itemsRes.found);
        setLogs(logsRes.logs);

        if (user) {
          const notifRes = await api.getNotifications();
          if (active) setNotifications(notifRes.notifications);
        } else {
          setNotifications([]);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [user]);

  const recentReports = [
    ...lost.map((l) => ({
      id: l.id,
      type: 'lost' as const,
      title: l.item_name,
      category: l.category,
      location: l.location,
      status: l.status,
      is_demo: l.is_demo,
      date: l.created_at,
    })),
    ...found.map((f) => ({
      id: f.id,
      type: 'found' as const,
      title: f.item_name,
      category: f.category,
      location: f.location,
      status: f.status,
      is_demo: f.is_demo,
      date: f.created_at,
    })),
  ]
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, 6);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Operations Dashboard
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {user
              ? `Signed in as ${user.full_name} · ${user.role}`
              : 'Live campus Lost & Found overview and agent orchestration logs'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/report/lost"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Report Lost Item</span>
          </Link>
          <Link
            to="/report/found"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#141720] hover:bg-[#1C202C] text-slate-100 border border-white/[0.12] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Report Found Item</span>
          </Link>
        </div>
      </div>

      {/* KPI Metrics */}
      <section aria-label="Key metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-5">
          <div className="text-xs text-slate-400">Total Lost Items</div>
          <div className="text-3xl font-display font-bold text-white tabular-nums mt-2">
            {loading ? '—' : stats?.total_lost ?? 0}
          </div>
        </div>
        <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-5">
          <div className="text-xs text-slate-400">Total Found Items</div>
          <div className="text-3xl font-display font-bold text-white tabular-nums mt-2">
            {loading ? '—' : stats?.total_found ?? 0}
          </div>
        </div>
        <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-5">
          <div className="text-xs text-slate-400">Potential Matches</div>
          <div className="text-3xl font-display font-bold text-indigo-400 tabular-nums mt-2">
            {loading ? '—' : stats?.potential_matches ?? 0}
          </div>
        </div>
        <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-5">
          <div className="text-xs text-slate-400">Recovered Items</div>
          <div className="text-3xl font-display font-bold text-emerald-400 tabular-nums mt-2">
            {loading ? '—' : stats?.recovered_items ?? 0}
          </div>
        </div>
      </section>

      {/* Recent Reports & Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-[#111319] border border-white/[0.08] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Recent Reports</h2>
            <Link
              to="/browse"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              <span>Browse all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {recentReports.length === 0 ? (
              <div className="p-6 text-sm text-slate-400">
                No reports logged yet. Report a lost or found item to begin AI analysis and matching.
              </div>
            ) : (
              recentReports.map((item) => (
                <Link
                  key={`${item.type}-${item.id}`}
                  to={`/items/${item.type}/${item.id}`}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate">{item.title}</div>
                    <div className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                      <span className="capitalize">{item.type}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.location}</span>
                      {item.is_demo && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-500">Demo record</span>
                        </>
                      )}
                    </div>
                  </div>
                  <span className="text-xs font-mono text-slate-300 capitalize shrink-0">
                    {item.status}
                  </span>
                </Link>
              ))
            )}
          </div>
        </section>

        <section className="lg:col-span-5 bg-[#111319] border border-white/[0.08] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Notifications</h2>
            <Link
              to="/notifications"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {!user ? (
            <div className="p-6 space-y-3">
              <p className="text-sm text-slate-400">
                Sign in or select a demo role to inspect your personal match alerts and verification
                prompts.
              </p>
              <Link
                to="/auth"
                className="inline-flex px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors"
              >
                Sign In
              </Link>
            </div>
          ) : notifications.length === 0 ? (
            <div className="p-6 text-sm text-slate-400">No notifications yet.</div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {notifications.slice(0, 5).map((n) => (
                <div key={n.id} className="px-5 py-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-white">{n.title}</span>
                    {!n.is_read && (
                      <span className="text-[11px] font-mono text-indigo-400 shrink-0">Unread</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 line-clamp-2">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Dedicated 5-Agent Activity Panel */}
      <AgentActivityPanel logs={logs} />
    </div>
  );
}
