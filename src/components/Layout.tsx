import React, { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, capabilities, unreadNotifications, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `text-sm font-medium whitespace-nowrap shrink-0 transition-colors py-1 border-b-2 ${
      isActive
        ? 'text-white border-indigo-400'
        : 'text-slate-400 border-transparent hover:text-white hover:border-white/20'
    }`;

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#090A0D] text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:bg-indigo-600 focus:text-white focus:rounded-lg focus:shadow-lg"
      >
        Skip to main content
      </a>
      {/* Top Bar Contract: 3 clean zones (Wordmark — 4-5 nav links — 1 primary action) */}
      <header className="sticky top-0 z-40 bg-[#090A0D]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <Link
            to="/"
            className="font-display text-base sm:text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            The Lost &amp; Found Detective
          </Link>

          {/* Zone 2: Concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-6" aria-label="Primary navigation">
            <NavLink to="/dashboard" className={navLinkClass}>
              Dashboard
            </NavLink>
            <NavLink to="/browse" className={navLinkClass}>
              Browse
            </NavLink>
            <NavLink to="/matches" className={navLinkClass}>
              Matches
            </NavLink>
            <NavLink to="/notifications" className={navLinkClass}>
              Notifications{unreadNotifications > 0 ? ` (${unreadNotifications})` : ''}
            </NavLink>
            {(user?.role === 'admin' || user?.role === 'staff') && (
              <NavLink to="/admin" className={navLinkClass}>
                Admin
              </NavLink>
            )}
          </nav>

          {/* Zone 3: Single Primary Action + mobile toggle */}
          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <div className="hidden md:flex items-center gap-4">
                <Link
                  to="/auth"
                  className="text-xs text-slate-300 hover:text-white whitespace-nowrap shrink-0"
                >
                  {user.full_name} · {user.role}
                </Link>
                <Link
                  to="/report/lost"
                  className="px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Report Item
                </Link>
              </div>
            ) : (
              <Link
                to="/auth"
                className="hidden md:inline-flex px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </Link>
            )}

            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-drawer"
              className="md:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.06] min-h-[44px] min-w-[44px] flex items-center justify-center"
            >
              {mobileOpen ? (
                <X className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <nav
            id="mobile-nav-drawer"
            aria-label="Mobile navigation"
            className="md:hidden border-t border-white/[0.08] bg-[#0D0F14] px-4 py-4 space-y-2"
          >
            <div className="flex flex-col space-y-1">
              <Link
                to="/dashboard"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2.5 text-sm text-slate-200 hover:bg-white/[0.05] rounded-lg"
              >
                Dashboard
              </Link>
              <Link
                to="/browse"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2.5 text-sm text-slate-200 hover:bg-white/[0.05] rounded-lg"
              >
                Browse Items
              </Link>
              <Link
                to="/matches"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2.5 text-sm text-slate-200 hover:bg-white/[0.05] rounded-lg"
              >
                Matches
              </Link>
              <Link
                to="/notifications"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2.5 text-sm text-slate-200 hover:bg-white/[0.05] rounded-lg"
              >
                Notifications{unreadNotifications > 0 ? ` (${unreadNotifications})` : ''}
              </Link>
              <Link
                to="/report/lost"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2.5 text-sm text-slate-200 hover:bg-white/[0.05] rounded-lg"
              >
                Report Lost Item
              </Link>
              <Link
                to="/report/found"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2.5 text-sm text-slate-200 hover:bg-white/[0.05] rounded-lg"
              >
                Report Found Item
              </Link>
              {(user?.role === 'admin' || user?.role === 'staff') && (
                <Link
                  to="/admin"
                  onClick={() => setMobileOpen(false)}
                  className="px-3 py-2.5 text-sm text-indigo-300 hover:bg-white/[0.05] rounded-lg"
                >
                  Admin Dashboard
                </Link>
              )}
            </div>
            <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between">
              <Link
                to="/auth"
                onClick={() => setMobileOpen(false)}
                className="text-sm text-indigo-300 font-medium"
              >
                {user ? `${user.full_name} (${user.role})` : 'Sign In / Switch Account'}
              </Link>
              {user && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    void handleLogout();
                  }}
                  className="text-xs text-slate-400 hover:text-white px-3 py-1.5 border border-white/10 rounded-md"
                >
                  Sign Out
                </button>
              )}
            </div>
          </nav>
        )}
      </header>

      {/* Honest Capability Indicator when running without external Gemini/Supabase credentials */}
      {capabilities &&
        (capabilities.ai_mode === 'demo-mock' ||
          capabilities.persistence_mode !== 'supabase' ||
          capabilities.supabase_needs_migration) && (
          <div
            className={`border-b px-4 sm:px-6 py-2 ${
              capabilities.persistence_mode === 'unconfigured'
                ? 'bg-rose-950/60 border-rose-500/30'
                : 'bg-[#111319] border-white/[0.06]'
            }`}
          >
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
              <span>
                {capabilities.ai_mode === 'demo-mock'
                  ? 'Demo AI Mode active (configure GEMINI_API_KEY for live Gemini Vision)'
                  : `Gemini Vision active (${capabilities.gemini_model})`}
                <span aria-hidden="true" className="mx-2 text-slate-600">
                  ·
                </span>
                {capabilities.persistence_mode === 'unconfigured'
                  ? `Database unavailable: ${capabilities.supabase_error || 'Configure and migrate Supabase for production.'}`
                  : capabilities.supabase_needs_migration
                    ? `Local Demo Database active (${
                        capabilities.supabase_missing_tables?.length
                          ? `missing table(s): ${capabilities.supabase_missing_tables.join(', ')}`
                          : 'Supabase schema missing'
                      } — apply supabase/migrations/001_initial_schema.sql & 002_rls_and_storage.sql)`
                    : capabilities.persistence_mode === 'local-demo-db'
                      ? 'Local Demo Database active (configure SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY for cloud PostgreSQL)'
                      : 'Supabase PostgreSQL & Storage connected'}
              </span>
              {capabilities.persistence_mode !== 'unconfigured' && (
                <Link to="/auth" className="text-indigo-400 hover:text-indigo-300 font-medium whitespace-nowrap">
                  Switch demo role
                </Link>
              )}
            </div>
          </div>
        )}

      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>

      <footer className="border-t border-white/[0.08] bg-[#090A0D] mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
          <div>
            <span className="text-slate-200 font-medium">The Lost &amp; Found Detective</span>
            <span aria-hidden="true" className="mx-2">
              ·
            </span>
            <span>Campus Lost &amp; Found Recovery Platform</span>
          </div>
          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-5">
            <Link to="/browse" className="hover:text-white transition-colors">
              Browse Reports
            </Link>
            <Link to="/report/lost" className="hover:text-white transition-colors">
              Report Lost
            </Link>
            <Link to="/report/found" className="hover:text-white transition-colors">
              Report Found
            </Link>
            <Link to="/matches" className="hover:text-white transition-colors">
              Verification
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
