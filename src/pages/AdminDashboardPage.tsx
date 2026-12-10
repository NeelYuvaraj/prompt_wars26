import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AgentActivityPanel } from '../components/AgentActivityPanel';
import { StatusBanner } from '../components/StatusBanner';
import { AdminVerificationCard, type AdminSessionItem } from '../components/AdminVerificationCard';
import type {
  AgentExecutionLog,
  FoundReport,
  LostReport,
  PlatformStats,
  PotentialMatch,
  RecoveryRecord,
  UserProfile,
} from '../shared/types';

type AdminTab = 'verifications' | 'reports' | 'recoveries' | 'users' | 'logs';
const TAB_ORDER: AdminTab[] = ['verifications', 'reports', 'recoveries', 'users', 'logs'];

export function AdminDashboardPage() {
  const { user, refreshUnreadCount } = useAuth();
  const [tab, setTab] = useState<AdminTab>('verifications');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});

  const [data, setData] = useState<{
    stats: PlatformStats;
    users: UserProfile[];
    lost_reports: LostReport[];
    found_reports: FoundReport[];
    matches: PotentialMatch[];
    sessions: AdminSessionItem[];
    recovery_records: RecoveryRecord[];
    logs: AgentExecutionLog[];
  } | null>(null);

  const load = useCallback(async () => {
    if (!user || (user.role !== 'admin' && user.role !== 'staff')) {
      setLoading(false);
      return;
    }
    try {
      const res = await api.getAdminOverview();
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin overview.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDecision = async (
    sessionId: string,
    decision: 'approve_recovery' | 'flag_dispute' | 'reject'
  ) => {
    setError(null);
    setFeedback(null);
    try {
      await api.submitAdminDecision(sessionId, decision, notesMap[sessionId] || '');
      await Promise.all([load(), refreshUnreadCount()]);
      setFeedback(
        decision === 'approve_recovery'
          ? 'Recovery authorized. Linked lost & found reports and recovery logs updated.'
          : `Verification updated (${decision.replace('_', ' ')}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decision failed.');
    }
  };

  const handleRoleChange = async (userId: string, role: 'student' | 'staff' | 'admin') => {
    setError(null);
    try {
      await api.updateUserRole(userId, role);
      await load();
      setFeedback('User role updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, currentKey: AdminTab) => {
    const idx = TAB_ORDER.indexOf(currentKey);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = TAB_ORDER[(idx + 1) % TAB_ORDER.length];
      setTab(next);
      document.getElementById(`admin-tab-${next}`)?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length];
      setTab(prev);
      document.getElementById(`admin-tab-${prev}`)?.focus();
    }
  };

  if (!user || (user.role !== 'admin' && user.role !== 'staff')) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-white">
          Staff &amp; Administrator Console
        </h1>
        <p className="text-sm text-slate-400">
          This area requires a Staff or Administrator account. Use the Demo Role Switcher on the
          Sign In page to inspect admin operations.
        </p>
        <Link
          to="/auth"
          className="inline-flex px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-lg"
        >
          Switch to Staff / Admin Account
        </Link>
      </div>
    );
  }

  const chartData = data
    ? [
        { name: 'Lost', count: data.stats.total_lost },
        { name: 'Found', count: data.stats.total_found },
        { name: 'Matches', count: data.stats.potential_matches },
        { name: 'Pending', count: data.stats.pending_verification },
        { name: 'Disputes', count: data.stats.disputes },
        { name: 'Recovered', count: data.stats.recovered_items },
      ]
    : [];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Admin Operations Console
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Review confidential ownership claims, resolve disputes, manage campus roles, and audit
            all agent logs.
          </p>
        </div>
      </div>

      <StatusBanner variant="error" message={error} />
      <StatusBanner variant="success" message={feedback} />

      {loading || !data ? (
        <div className="h-64 bg-[#111319] border border-white/[0.08] rounded-xl animate-pulse" />
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-4">
              <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-4">
                <div className="text-xs text-slate-400">Pending Verification</div>
                <div className="text-2xl font-display font-bold text-indigo-400 tabular-nums mt-1">
                  {data.stats.pending_verification}
                </div>
              </div>
              <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-4">
                <div className="text-xs text-slate-400">Disputes Flagged</div>
                <div className="text-2xl font-display font-bold text-amber-300 tabular-nums mt-1">
                  {data.stats.disputes}
                </div>
              </div>
              <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-4">
                <div className="text-xs text-slate-400">Recovered Items</div>
                <div className="text-2xl font-display font-bold text-emerald-400 tabular-nums mt-1">
                  {data.stats.recovered_items}
                </div>
              </div>
              <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-4">
                <div className="text-xs text-slate-400">Registered Users</div>
                <div className="text-2xl font-display font-bold text-white tabular-nums mt-1">
                  {data.users.length}
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 bg-[#111319] border border-white/[0.08] rounded-xl p-5">
              <div className="text-sm font-semibold text-white mb-3">
                Case Distribution Overview
              </div>
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="name" stroke="#94A3B8" fontSize={12} />
                    <YAxis stroke="#94A3B8" fontSize={12} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#111319',
                        borderColor: 'rgba(255,255,255,0.12)',
                        borderRadius: '8px',
                        color: '#F8FAFC',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="count" fill="#6366F1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Admin sections"
            className="inline-flex flex-wrap p-1 bg-[#111319] border border-white/[0.08] rounded-lg gap-1"
          >
            {(
              [
                ['verifications', `Verifications & Disputes (${data.sessions.length})`],
                ['reports', `Reports (${data.lost_reports.length + data.found_reports.length})`],
                ['recoveries', `Recovered (${data.recovery_records.length})`],
                ['users', `Users (${data.users.length})`],
                ['logs', `Agent Logs (${data.logs.length})`],
              ] as Array<[AdminTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                id={`admin-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={tab === key}
                aria-controls={`admin-panel-${key}`}
                tabIndex={tab === key ? 0 : -1}
                onKeyDown={(e) => handleTabKeyDown(e, key)}
                onClick={() => setTab(key)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  tab === key ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'verifications' && (
            <div
              id="admin-panel-verifications"
              role="tabpanel"
              aria-labelledby="admin-tab-verifications"
              className="space-y-4"
            >
              {data.sessions.length === 0 ? (
                <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-6 text-sm text-slate-400">
                  No verification claims pending or recorded yet.
                </div>
              ) : (
                data.sessions.map((s) => (
                  <AdminVerificationCard
                    key={s.id}
                    session={s}
                    notes={notesMap[s.id] || ''}
                    onNotesChange={(val) =>
                      setNotesMap((prev) => ({ ...prev, [s.id]: val }))
                    }
                    onDecision={(sessionId, decision) => void handleDecision(sessionId, decision)}
                  />
                ))
              )}
            </div>
          )}

          {tab === 'reports' && (
            <div
              id="admin-panel-reports"
              role="tabpanel"
              aria-labelledby="admin-tab-reports"
              className="bg-[#111319] border border-white/[0.08] rounded-xl overflow-x-auto"
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.08] text-slate-400">
                  <tr>
                    <th scope="col" className="py-3 px-4">Type</th>
                    <th scope="col" className="py-3 px-4">Item</th>
                    <th scope="col" className="py-3 px-4">Category</th>
                    <th scope="col" className="py-3 px-4">Location</th>
                    <th scope="col" className="py-3 px-4">Reporter</th>
                    <th scope="col" className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {data.lost_reports.map((r) => (
                    <tr key={`l-${r.id}`} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 text-amber-300">Lost</td>
                      <td className="py-3 px-4 text-white font-medium">
                        <Link to={`/items/lost/${r.id}`} className="hover:underline">
                          {r.item_name}
                        </Link>
                      </td>
                      <td className="py-3 px-4 text-slate-300">{r.category}</td>
                      <td className="py-3 px-4 text-slate-300">{r.location}</td>
                      <td className="py-3 px-4 text-slate-400">{r.reporter_name}</td>
                      <td className="py-3 px-4 font-mono capitalize text-slate-200">{r.status}</td>
                    </tr>
                  ))}
                  {data.found_reports.map((r) => (
                    <tr key={`f-${r.id}`} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 text-emerald-300">Found</td>
                      <td className="py-3 px-4 text-white font-medium">
                        <Link to={`/items/found/${r.id}`} className="hover:underline">
                          {r.item_name}
                        </Link>
                      </td>
                      <td className="py-3 px-4 text-slate-300">{r.category}</td>
                      <td className="py-3 px-4 text-slate-300">{r.location}</td>
                      <td className="py-3 px-4 text-slate-400">{r.reporter_name}</td>
                      <td className="py-3 px-4 font-mono capitalize text-slate-200">{r.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'recoveries' && (
            <div
              id="admin-panel-recoveries"
              role="tabpanel"
              aria-labelledby="admin-tab-recoveries"
              className="bg-[#111319] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06]"
            >
              {data.recovery_records.length === 0 ? (
                <div className="p-6 text-sm text-slate-400">No completed recoveries yet.</div>
              ) : (
                data.recovery_records.map((rec) => (
                  <div key={rec.id} className="p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
                    <div className="space-y-1">
                      <div className="text-sm font-medium text-white">
                        Recovery #{rec.id.slice(0, 8)}
                      </div>
                      <p className="text-slate-300">{rec.handover_notes}</p>
                    </div>
                    <div className="font-mono text-slate-400 tabular-nums">
                      {new Date(rec.recovered_at).toLocaleString()}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'users' && (
            <div
              id="admin-panel-users"
              role="tabpanel"
              aria-labelledby="admin-tab-users"
              className="bg-[#111319] border border-white/[0.08] rounded-xl overflow-x-auto"
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.08] text-slate-400">
                  <tr>
                    <th scope="col" className="py-3 px-4">Name</th>
                    <th scope="col" className="py-3 px-4">Email</th>
                    <th scope="col" className="py-3 px-4">Department</th>
                    <th scope="col" className="py-3 px-4">Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {data.users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 px-4 text-white font-medium">{u.full_name}</td>
                      <td className="py-3 px-4 font-mono text-slate-300">{u.email}</td>
                      <td className="py-3 px-4 text-slate-400">{u.department || '—'}</td>
                      <td className="py-3 px-4">
                        {user.role === 'admin' ? (
                          <select
                            aria-label={`Role for ${u.full_name}`}
                            value={u.role}
                            onChange={(e) =>
                              void handleRoleChange(
                                u.id,
                                e.target.value as 'student' | 'staff' | 'admin'
                              )
                            }
                            className="px-2.5 py-1 bg-[#090A0D] border border-white/[0.12] rounded text-slate-200"
                          >
                            <option value="student">student</option>
                            <option value="staff">staff</option>
                            <option value="admin">admin</option>
                          </select>
                        ) : (
                          <span className="capitalize text-slate-200">{u.role}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'logs' && (
            <div
              id="admin-panel-logs"
              role="tabpanel"
              aria-labelledby="admin-tab-logs"
            >
              <AgentActivityPanel logs={data.logs} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
