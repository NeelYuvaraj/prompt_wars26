import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Shield, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { StatusBanner } from '../components/StatusBanner';

const DEMO_ACCOUNTS = [
  {
    email: 'maya.chen@campus.edu',
    name: 'Maya Chen',
    roleLabel: 'Student (Lost Reporter)',
    note: 'Student account for reporting lost items and answering private ownership checks.',
  },
  {
    email: 'alex.rivera@campus.edu',
    name: 'Alex Rivera',
    roleLabel: 'Student (Finder)',
    note: 'Student account for logging found-item turn-ins and desk storage locations.',
  },
  {
    email: 'staff@campus.edu',
    name: 'Jordan Patel',
    roleLabel: 'Library Staff',
    note: 'Staff coordinator access for reviewing claims and authorizing desk release.',
  },
  {
    email: 'admin@campus.edu',
    name: 'Elena Vance',
    roleLabel: 'Administrator',
    note: 'Full access to users, disputes, verification review, and agent logs.',
  },
];

export function AuthPage() {
  const { user, capabilities, login, signup, demoLogin, logout } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'student' | 'staff'>('student');
  const [campusId, setCampusId] = useState('');
  const [department, setDepartment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await signup({
          email,
          password,
          full_name: fullName,
          role,
          campus_id: campusId || undefined,
          department: department || undefined,
        });
      }
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoSwitch = async (demoEmail: string) => {
    setError(null);
    setSubmitting(true);
    try {
      await demoLogin(demoEmail);
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-10">
      <div className="space-y-2">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
          {user ? 'Account & Campus Profile' : 'Sign In or Create Account'}
        </h1>
        <p className="text-sm text-slate-400">
          Authenticate as a student, staff desk coordinator, or administrator.
        </p>
      </div>

      <StatusBanner variant="error" message={error} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Active Profile OR Login/Signup Form */}
        <div className="lg:col-span-6 bg-[#111319] border border-white/[0.08] rounded-xl p-6 space-y-6">
          {user ? (
            <div className="space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs text-slate-400">Signed in profile</div>
                  <h2 className="text-xl font-semibold text-white mt-1">{user.full_name}</h2>
                  <p className="text-sm text-slate-400">{user.email}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-300">
                  <Shield className="w-4 h-4" />
                  <span className="capitalize">{user.role}</span>
                </span>
              </div>

              <dl className="grid grid-cols-2 gap-4 pt-4 border-t border-white/[0.08] text-sm">
                <div>
                  <dt className="text-xs text-slate-400">Campus ID</dt>
                  <dd className="text-slate-200 font-mono mt-0.5">{user.campus_id || 'Not set'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">Department</dt>
                  <dd className="text-slate-200 mt-0.5">{user.department || 'General Campus'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">Account Type</dt>
                  <dd className="text-slate-200 mt-0.5">
                    {user.is_demo ? 'Demo Seeded Account' : 'Registered Account'}
                  </dd>
                </div>
              </dl>

              <div className="pt-4 border-t border-white/[0.08] flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => navigate('/dashboard')}
                  className="px-4 py-2 text-sm font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors"
                >
                  Open Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#181B24] hover:bg-[#202430] text-slate-200 border border-white/[0.1] rounded-lg transition-colors"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="inline-flex p-1 bg-[#090A0D] border border-white/[0.08] rounded-lg"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => setMode('login')}
                  className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    mode === 'login' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => setMode('signup')}
                  className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    mode === 'signup'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'signup' && (
                  <>
                    <div>
                      <label htmlFor="auth-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                        Full Name
                      </label>
                      <input
                        id="auth-name"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Maya Chen"
                        className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="auth-role" className="block text-xs font-medium text-slate-300 mb-1.5">
                          Campus Role
                        </label>
                        <select
                          id="auth-role"
                          value={role}
                          onChange={(e) => setRole(e.target.value as 'student' | 'staff')}
                          className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:border-indigo-500"
                        >
                          <option value="student">Student</option>
                          <option value="staff">Staff</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="auth-campus-id" className="block text-xs font-medium text-slate-300 mb-1.5">
                          Campus ID (Optional)
                        </label>
                        <input
                          id="auth-campus-id"
                          type="text"
                          value={campusId}
                          onChange={(e) => setCampusId(e.target.value)}
                          placeholder="STU-2026-1042"
                          className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="auth-dept" className="block text-xs font-medium text-slate-300 mb-1.5">
                        Department (Optional)
                      </label>
                      <input
                        id="auth-dept"
                        type="text"
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        placeholder="Computer Science"
                        className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Campus Email
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@campus.edu"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Password
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors"
                >
                  {submitting
                    ? 'Authenticating...'
                    : mode === 'login'
                      ? 'Sign In'
                      : 'Create Account'}
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Right Column: Hackathon Judge Demo Role Switcher */}
        <div className="lg:col-span-6 bg-[#111319] border border-white/[0.08] rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-white">
              Demonstration Role Switcher
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              {capabilities?.supabase_needs_migration
                ? 'Using Local Demo Database until Supabase migrations run. Select any persona to test the full workflow.'
                : 'Select a seeded campus persona to walk through lost reporting, found matching, private verification, and admin authorization.'}
            </p>
          </div>

          <div className="space-y-3">
            {DEMO_ACCOUNTS.map((acc) => {
              const isCurrent = user?.email === acc.email;
              return (
                <div
                  key={acc.email}
                  className={`p-4 rounded-lg border transition-colors flex items-center justify-between gap-4 ${
                    isCurrent
                      ? 'bg-indigo-500/10 border-indigo-500/40'
                      : 'bg-[#090A0D] border-white/[0.07]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-medium text-white">
                      <span>{acc.name}</span>
                      <span aria-hidden="true" className="text-slate-600">
                        ·
                      </span>
                      <span className="text-xs text-indigo-300">{acc.roleLabel}</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">{acc.note}</p>
                    <p className="text-[11px] font-mono text-slate-400 mt-1">{acc.email}</p>
                  </div>

                  <button
                    type="button"
                    aria-label={`Use ${acc.name} account`}
                    disabled={submitting}
                    onClick={() => void handleDemoSwitch(acc.email)}
                    className={`px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                      isCurrent
                        ? 'bg-indigo-600 text-white'
                        : 'bg-[#161922] hover:bg-[#1F2430] text-slate-200 border border-white/[0.1]'
                    }`}
                  >
                    {isCurrent ? (
                      <span className="inline-flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5" />
                        Active
                      </span>
                    ) : (
                      'Use Account'
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
