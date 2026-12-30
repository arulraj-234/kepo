import { Component, Suspense, lazy, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Home,
  Library,
  LogIn,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Shield,
  WifiOff,
} from 'lucide-react';
import { BrowserRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LandingPage } from '../modules/landing/LandingPage';
import { BottomPlayer } from '../modules/player/BottomPlayer';
import { PlayerProvider, usePlayer } from '../modules/player/PlayerContext';
import { ToastProvider } from '../shared/ToastContext';
import { apiRequest, clearAuthSession, getStoredUser, getToken } from '../shared/api';
import { prefetchPlaylist } from '../shared/prefetch';
import type { PlaylistSummary, User } from '../shared/types';

const AdminPage = lazy(() => import('../modules/admin/AdminPage').then((m) => ({ default: m.AdminPage })));
const AuthCallbackPage = lazy(() => import('../modules/auth/AuthPages').then((m) => ({ default: m.AuthCallbackPage })));
const OnboardingPage = lazy(() => import('../modules/auth/AuthPages').then((m) => ({ default: m.OnboardingPage })));
const RegisterPage = lazy(() => import('../modules/auth/AuthPages').then((m) => ({ default: m.RegisterPage })));
const AlbumDetailPage = lazy(() => import('../modules/listener/DetailPages').then((m) => ({ default: m.AlbumDetailPage })));
const ArtistDetailPage = lazy(() => import('../modules/listener/DetailPages').then((m) => ({ default: m.ArtistDetailPage })));
const PlaylistDetailPage = lazy(() => import('../modules/listener/DetailPages').then((m) => ({ default: m.PlaylistDetailPage })));
const HomePage = lazy(() => import('../modules/listener/HomePage').then((m) => ({ default: m.HomePage })));
const LibraryPage = lazy(() => import('../modules/listener/LibraryPage').then((m) => ({ default: m.LibraryPage })));
const SearchPage = lazy(() => import('../modules/listener/SearchPage').then((m) => ({ default: m.SearchPage })));
const SettingsPage = lazy(() => import('../modules/listener/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const StatsPage = lazy(() => import('../modules/listener/StatsPage').then((m) => ({ default: m.StatsPage })));

function OfflineBanner() {
  const [offline, setOffline] = useState(() => (typeof navigator !== 'undefined' ? !navigator.onLine : false));
  useEffect(() => {
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);
  if (!offline) return null;
  return (
    <div className="fixed top-0 inset-x-0 z-[80] bg-[#1a1112] border-b border-[#d92027]/60 text-[#ff9fa2] text-[11px] font-medium py-1.5 px-4 flex items-center justify-center gap-2">
      <WifiOff className="w-3.5 h-3.5" /> You are offline — reconnect to stream music
    </div>
  );
}

/** Press "/" anywhere (outside inputs) to jump straight to Search. */
function GlobalSearchShortcut() {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) {
        return;
      }
      e.preventDefault();
      navigate('/search');
      window.setTimeout(() => {
        document.querySelector<HTMLInputElement>('[data-kepo-search-input]')?.focus();
      }, 120);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);
  return null;
}

/** Close Now Playing / Queue overlays on Android hardware Back or browser Back before leaving page. */
function BackButtonOverlayGuard() {
  const { isNowPlayingOpen, isQueueOpen, setIsNowPlayingOpen, toggleQueue } = usePlayer();
  useEffect(() => {
    if (!isNowPlayingOpen && !isQueueOpen) return;
    const onPop = () => {
      if (isNowPlayingOpen) setIsNowPlayingOpen(false);
      else if (isQueueOpen) toggleQueue();
    };
    if (!window.history.state?.kepoOverlay) {
      window.history.pushState({ kepoOverlay: true }, '');
    }
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [isNowPlayingOpen, isQueueOpen, setIsNowPlayingOpen, toggleQueue]);
  return null;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled UI error:', error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-brand-dark text-white flex flex-col items-center justify-center p-6 text-center gap-3">
          <p className="text-lg font-bold">Something went wrong</p>
          <p className="text-xs text-brand-muted">Please reload the page to continue listening.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-2 px-5 py-2 rounded-full bg-white text-black text-xs font-bold"
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function RouteFallback() {
  return (
    <div className="space-y-6 animate-pulse pt-2">
      <div className="h-8 w-44 rounded-lg bg-white/[0.06]" />
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-14 rounded-lg bg-white/[0.05]" />
        ))}
      </div>
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="w-40 shrink-0 space-y-2">
            <div className="aspect-square rounded-lg bg-white/[0.06]" />
            <div className="h-3 w-3/4 rounded bg-white/[0.06]" />
            <div className="h-2.5 w-1/2 rounded bg-white/[0.04]" />
          </div>
        ))}
      </div>
    </div>
  );
}

function ShellLayout({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const { currentTrack } = usePlayer();
  const [quickSearch, setQuickSearch] = useState('');
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('kepo_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const onSearchRoute = location.pathname.startsWith('/search');
  const loggedIn = Boolean(getToken());
  const user = getStoredUser<User>();
  const isAdmin = user?.role === 'admin';

  const toggleSidebar = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('kepo_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    if (!onSearchRoute) setQuickSearch('');
  }, [onSearchRoute, location.pathname]);

  const sidebarPlaylistsQuery = useQuery({
    queryKey: ['library', 'playlists'],
    queryFn: () => apiRequest<{ owned: PlaylistSummary[]; saved: PlaylistSummary[] }>('/v2/library/playlists'),
    enabled: loggedIn,
  });

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center ${collapsed ? 'justify-center px-0' : 'gap-3 px-3'} h-10 rounded-xl text-sm font-semibold transition-colors ${
      isActive ? 'bg-white/[0.11] text-white' : 'text-brand-muted hover:text-white hover:bg-white/[0.05]'
    }`;

  const mobileNavClass = ({ isActive }: { isActive: boolean }) =>
    `relative flex-1 h-full flex flex-col items-center justify-center text-[10px] font-semibold transition-colors ${
      isActive ? 'text-white' : 'text-brand-muted'
    }`;

  const handleLogout = () => {
    clearAuthSession();
    qc.clear();
    navigate('/login');
  };

  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden flex bg-black text-brand-primary md:p-2 md:gap-2">
      {/* Desktop Collapsible Bento Sidebar (Spotify-style #121212 rounded panel) */}
      <aside
        className={`hidden md:flex shrink-0 flex-col rounded-xl bg-[#121212] border border-white/[0.04] transition-[width] duration-200 ease-out overflow-hidden ${
          collapsed ? 'w-[72px] p-2.5' : 'w-60 p-3'
        } ${currentTrack ? 'mb-[84px]' : ''}`}
      >
        <div className={`flex items-center ${collapsed ? 'flex-col gap-2 justify-center' : 'justify-between px-1'} mb-3`}>
          <NavLink to="/discover" className="inline-flex items-center shrink-0" title="Kepo Home">
            {collapsed ? (
              <img src="/kepo-mark-light.png" alt="Kepo" className="h-7 w-7 object-contain select-none" />
            ) : (
              <img src="/kepo-logo-light.png" alt="Kepo" className="h-8 w-auto object-contain select-none" />
            )}
          </NavLink>
          <button
            type="button"
            onClick={toggleSidebar}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="w-8 h-8 rounded-lg text-brand-muted hover:text-white hover:bg-white/[0.07] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className="space-y-1">
          <NavLink to="/discover" className={navClass} title="Discover">
            <Home className="w-4.5 h-4.5 shrink-0" />
            {!collapsed && <span>Discover</span>}
          </NavLink>
          <NavLink to="/search" className={navClass} title="Search">
            <Search className="w-4.5 h-4.5 shrink-0" />
            {!collapsed && <span>Search</span>}
          </NavLink>
          <NavLink to="/library" className={navClass} title="Library">
            <Library className="w-4.5 h-4.5 shrink-0" />
            {!collapsed && <span>Library</span>}
          </NavLink>
          <NavLink to="/stats" className={navClass} title="Stats">
            <BarChart3 className="w-4.5 h-4.5 shrink-0" />
            {!collapsed && <span>Stats</span>}
          </NavLink>
          {loggedIn && (
            <NavLink to="/settings" className={navClass} title="Settings">
              <Settings className="w-4.5 h-4.5 shrink-0" />
              {!collapsed && <span>Settings</span>}
            </NavLink>
          )}
          {isAdmin && (
            <NavLink to="/admin" className={navClass} title="Admin">
              <Shield className="w-4.5 h-4.5 shrink-0 text-[#ff3b3f]" />
              {!collapsed && <span>Admin</span>}
            </NavLink>
          )}
        </nav>

        {/* Quick Playlists list (works expanded AND compact cover icons when collapsed!) */}
        {loggedIn && (sidebarPlaylistsQuery.data?.owned?.length ?? 0) > 0 && (
          <div className="mt-3 pt-3 border-t border-white/[0.06] flex-1 min-h-0 flex flex-col">
            {!collapsed && (
              <p className="px-2.5 mb-1.5 text-[10px] font-bold uppercase tracking-widest text-brand-muted">
                Your Playlists
              </p>
            )}
            <div className="flex-1 overflow-y-auto sleek-scroll space-y-1 pr-0.5">
              {sidebarPlaylistsQuery.data!.owned.slice(0, 16).map((pl) => (
                <NavLink
                  key={pl.id}
                  to={`/library/playlist/${pl.id}`}
                  onMouseEnter={() => prefetchPlaylist(qc, pl.id, true)}
                  title={pl.title}
                  className={({ isActive }) =>
                    `flex items-center ${collapsed ? 'justify-center p-1' : 'gap-2.5 px-2 py-1.5'} rounded-lg text-xs transition-colors ${
                      isActive ? 'bg-white/[0.11] text-white font-semibold' : 'text-brand-muted hover:text-white hover:bg-white/[0.05]'
                    }`
                  }
                >
                  {pl.cover_url ? (
                    <img src={pl.cover_url} alt="" className="w-7 h-7 rounded object-cover shrink-0 bg-white/[0.05]" />
                  ) : (
                    <span className="w-7 h-7 rounded bg-white/[0.08] text-[10px] font-bold text-white/75 flex items-center justify-center shrink-0">
                      {pl.title.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  {!collapsed && <span className="truncate">{pl.title}</span>}
                </NavLink>
              ))}
            </div>
          </div>
        )}

        <div className="mt-auto pt-2 border-t border-white/[0.06]">
          {loggedIn ? (
            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              className={`w-full flex items-center ${collapsed ? 'justify-center px-0' : 'gap-3 px-3'} h-10 rounded-xl text-sm font-semibold text-brand-muted hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer`}
            >
              <LogOut className="w-4.5 h-4.5 shrink-0" />
              {!collapsed && <span>Sign Out</span>}
            </button>
          ) : (
            <NavLink to="/login" className={navClass} title="Sign In">
              <LogIn className="w-4.5 h-4.5 shrink-0" />
              {!collapsed && <span>Sign In</span>}
            </NavLink>
          )}
        </div>
      </aside>

      {/* Main Content Bento Panel (independent smooth scroll container on desktop!) */}
      <main
        style={{ paddingTop: 'calc(var(--safe-top) + 0.85rem)', paddingBottom: 'calc(var(--safe-bottom) + 9.25rem)' }}
        className={`flex-1 min-w-0 kepo-top-wash md:bg-[#121212] md:rounded-xl md:border md:border-white/[0.04] md:overflow-y-auto sleek-scroll px-4 md:px-7 md:!pt-0 md:!pb-8 ${
          currentTrack ? 'md:mb-[84px]' : ''
        }`}
      >
        {/* Desktop Sticky Top Utility Bar */}
        <div className="hidden md:flex sticky top-0 z-30 -mx-7 px-7 py-3 mb-4 items-center justify-between gap-4 bg-[#121212]/80 backdrop-blur-xl border-b border-white/[0.05]">
          <div className="flex items-center gap-2 min-w-0 flex-1 max-w-lg">
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label="Go back"
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white/80 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate(1)}
              aria-label="Go forward"
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white/80 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {!onSearchRoute && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = quickSearch.trim();
                  navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
                }}
                className="relative flex-1 ml-2"
              >
                <Search className="w-3.5 h-3.5 text-brand-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={quickSearch}
                  onChange={(e) => setQuickSearch(e.target.value)}
                  placeholder="What do you want to listen to?"
                  className="w-full bg-white/[0.06] hover:bg-white/[0.09] focus:bg-white/[0.11] border border-white/[0.06] focus:border-white/25 rounded-full py-2 pl-9 pr-9 text-xs text-white placeholder:text-brand-muted outline-none transition-colors"
                />
                <kbd className="pointer-events-none hidden lg:inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-white/[0.08] font-mono text-[9px] text-white/50 absolute right-2.5 top-1/2 -translate-y-1/2">
                  /
                </kbd>
              </form>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {loggedIn ? (
              <NavLink
                to="/settings"
                className="inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.12] transition-colors"
                title="Account & Settings"
              >
                <span className="w-6 h-6 rounded-full bg-white text-black text-[11px] font-black flex items-center justify-center">
                  {(user?.first_name || user?.username || 'U').slice(0, 1).toUpperCase()}
                </span>
                <span className="text-xs font-semibold text-white max-w-[100px] truncate">
                  {user?.first_name || user?.username || 'Account'}
                </span>
              </NavLink>
            ) : (
              <NavLink
                to="/login"
                className="px-4 py-1.5 rounded-full bg-white text-black text-xs font-bold hover:bg-white/90 transition-colors"
              >
                Sign In
              </NavLink>
            )}
          </div>
        </div>
        <div className="md:hidden flex items-center justify-between mb-4">
          <NavLink to="/discover" className="inline-flex items-center">
            <img src="/kepo-logo-light.png" alt="Kepo" className="h-8 w-auto object-contain select-none" />
          </NavLink>
          {loggedIn ? (
            <div className="flex items-center gap-2.5">
              {isAdmin && (
                <NavLink to="/admin" className="text-xs font-semibold px-2.5 py-1 border border-[#d92027]/60 text-[#ff3b3f]">
                  Admin
                </NavLink>
              )}
              <NavLink to="/settings" className="p-1.5 text-brand-muted hover:text-white" aria-label="Settings">
                <Settings className="w-4 h-4" />
              </NavLink>
              <button
                type="button"
                onClick={handleLogout}
                className="text-xs font-semibold text-brand-muted hover:text-white"
              >
                Sign Out
              </button>
            </div>
          ) : (
            <NavLink to="/login" className="text-xs font-semibold px-3 py-1.5 rounded-full bg-white/[0.08] text-white">
              Sign In
            </NavLink>
          )}
        </div>
        <div key={location.pathname} className="animate-page-enter">
          {children}
        </div>
      </main>

      <BottomPlayer />

      {/* Mobile Floating Dock Nav */}
      <nav
        style={{ bottom: 'calc(var(--safe-bottom) + 0.5rem)' }}
        className="md:hidden fixed left-3 right-3 z-30 h-[58px] rounded-full bg-brand-surface/94 backdrop-blur-xl border border-white/[0.1] shadow-2xl flex items-center justify-around px-2"
      >
        <NavLink to="/discover" className={mobileNavClass}>
          {({ isActive }) => (
            <>
              <Home
                strokeWidth={isActive ? 2.5 : 1.75}
                className={`w-5 h-5 transition-transform ${isActive ? 'scale-105' : ''}`}
                style={isActive ? { color: 'rgb(var(--kepo-accent))' } : undefined}
              />
              <span className="mt-0.5 leading-none">Discover</span>
              {isActive && (
                <span className="absolute bottom-1 w-1 h-1 rounded-full" style={{ backgroundColor: 'rgb(var(--kepo-accent))' }} />
              )}
            </>
          )}
        </NavLink>
        <NavLink to="/search" className={mobileNavClass}>
          {({ isActive }) => (
            <>
              <Search
                strokeWidth={isActive ? 2.5 : 1.75}
                className={`w-5 h-5 transition-transform ${isActive ? 'scale-105' : ''}`}
                style={isActive ? { color: 'rgb(var(--kepo-accent))' } : undefined}
              />
              <span className="mt-0.5 leading-none">Search</span>
              {isActive && (
                <span className="absolute bottom-1 w-1 h-1 rounded-full" style={{ backgroundColor: 'rgb(var(--kepo-accent))' }} />
              )}
            </>
          )}
        </NavLink>
        <NavLink to="/library" className={mobileNavClass}>
          {({ isActive }) => (
            <>
              <Library
                strokeWidth={isActive ? 2.5 : 1.75}
                className={`w-5 h-5 transition-transform ${isActive ? 'scale-105' : ''}`}
                style={isActive ? { color: 'rgb(var(--kepo-accent))' } : undefined}
              />
              <span className="mt-0.5 leading-none">Library</span>
              {isActive && (
                <span className="absolute bottom-1 w-1 h-1 rounded-full" style={{ backgroundColor: 'rgb(var(--kepo-accent))' }} />
              )}
            </>
          )}
        </NavLink>
      </nav>
    </div>
  );
}

function RootEntry() {
  return getToken() ? (
    <ShellLayout><HomePage /></ShellLayout>
  ) : (
    <LandingPage />
  );
}

export function App() {
  useEffect(() => {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } }).Capacitor;
    if (cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'android') {
      document.documentElement.setAttribute('data-native-android', '1');
    }
  }, []);

  return (
    <AppErrorBoundary>
      <ToastProvider>
        <PlayerProvider>
          <OfflineBanner />
          <BrowserRouter>
            <BackButtonOverlayGuard />
            <GlobalSearchShortcut />
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route path="/login" element={<LandingPage defaultLoginOpen />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/auth/callback" element={<AuthCallbackPage />} />
                <Route path="/onboarding" element={<OnboardingPage />} />
                <Route path="/" element={<RootEntry />} />
                <Route path="/discover" element={<ShellLayout><HomePage /></ShellLayout>} />
                <Route path="/search" element={<ShellLayout><SearchPage /></ShellLayout>} />
                <Route path="/library" element={<ShellLayout><LibraryPage /></ShellLayout>} />
                <Route path="/stats" element={<ShellLayout><StatsPage /></ShellLayout>} />
                <Route path="/settings" element={<ShellLayout><SettingsPage /></ShellLayout>} />
                <Route path="/admin" element={<AdminPage />} />
                <Route path="/library/playlist/:id" element={<ShellLayout><PlaylistDetailPage isLocal /></ShellLayout>} />
                <Route path="/artist/:id" element={<ShellLayout><ArtistDetailPage /></ShellLayout>} />
                <Route path="/album/:id" element={<ShellLayout><AlbumDetailPage /></ShellLayout>} />
                <Route path="/playlist/:id" element={<ShellLayout><PlaylistDetailPage /></ShellLayout>} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </PlayerProvider>
      </ToastProvider>
    </AppErrorBoundary>
  );
}
