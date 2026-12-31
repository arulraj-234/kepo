import { Component, Suspense, lazy, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import {
  BarChart3,
  Heart,
  Home,
  Library,
  LogIn,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Plus,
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
import { RightRailPanel } from '../modules/player/RightRailPanel';
import { ToastProvider } from '../shared/ToastContext';
import { CommandPalette } from '../shared/components/CommandPalette';
import { TopSearchBar } from '../shared/components/TopSearchBar';
import { UserAvatar } from '../shared/components/UserAvatar';
import { apiRequest, clearAuthSession, getStoredUser, getToken } from '../shared/api';
import { prefetchArtist, prefetchPlaylist } from '../shared/prefetch';
import type { ArtistSummary, PlaylistSummary, User } from '../shared/types';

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

/** Press "/" anywhere (outside inputs) to focus the centered live search bar (or /search input). */
function GlobalSearchShortcut() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) {
        return;
      }
      const target =
        document.querySelector<HTMLInputElement>('[data-kepo-search-input]') ||
        document.querySelector<HTMLInputElement>('[data-kepo-top-search]');
      if (target) {
        e.preventDefault();
        target.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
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
  const { currentTrack, likedIds } = usePlayer();
  const [railFilter, setRailFilter] = useState<'playlists' | 'artists'>('playlists');
  const [authTick, setAuthTick] = useState(0);
  useEffect(() => {
    const bump = () => setAuthTick((t) => t + 1);
    window.addEventListener('kepo-auth-change', bump);
    window.addEventListener('storage', bump);
    return () => {
      window.removeEventListener('kepo-auth-change', bump);
      window.removeEventListener('storage', bump);
    };
  }, []);
  void authTick;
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

  const sidebarPlaylistsQuery = useQuery({
    queryKey: ['library', 'playlists'],
    queryFn: () => apiRequest<{ owned: PlaylistSummary[]; saved: PlaylistSummary[] }>('/v2/library/playlists'),
    enabled: loggedIn,
  });

  const sidebarArtistsQuery = useQuery({
    queryKey: ['library', 'following'],
    queryFn: () => apiRequest<{ artists: ArtistSummary[] }>('/v2/library/following'),
    enabled: loggedIn && railFilter === 'artists',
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
          <NavLink to="/settings" className={navClass} title="Settings">
            <Settings className="w-4.5 h-4.5 shrink-0" />
            {!collapsed && <span>Settings</span>}
          </NavLink>
          {isAdmin && (
            <NavLink to="/admin" className={navClass} title="Admin">
              <Shield className="w-4.5 h-4.5 shrink-0 text-[#ff3b3f]" />
              {!collapsed && <span>Admin</span>}
            </NavLink>
          )}
        </nav>

        {/* Upgraded Your Library Rail (Pinned Liked Tracks + Filter Pills + Create Shortcut) */}
        {loggedIn && (
          <div className="mt-3 pt-3 border-t border-white/[0.06] flex-1 min-h-0 flex flex-col">
            {!collapsed && (
              <div className="space-y-2 mb-2 px-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-brand-muted">
                    Your Library
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate('/library')}
                    title="Create or manage playlists"
                    aria-label="Open Library to create playlist"
                    className="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-brand-muted hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRailFilter('playlists')}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-semibold transition-colors cursor-pointer ${
                      railFilter === 'playlists'
                        ? 'bg-white text-black'
                        : 'bg-white/[0.06] text-white/80 hover:bg-white/[0.12]'
                    }`}
                  >
                    Playlists
                  </button>
                  <button
                    type="button"
                    onClick={() => setRailFilter('artists')}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-semibold transition-colors cursor-pointer ${
                      railFilter === 'artists'
                        ? 'bg-white text-black'
                        : 'bg-white/[0.06] text-white/80 hover:bg-white/[0.12]'
                    }`}
                  >
                    Artists
                  </button>
                </div>
              </div>
            )}
            <div className="flex-1 overflow-y-auto sleek-scroll space-y-1 pr-0.5">
              {/* Pinned Liked Tracks */}
              {railFilter === 'playlists' && (
                <NavLink
                  to="/library"
                  title="Liked Tracks"
                  className={`flex items-center ${collapsed ? 'justify-center p-1' : 'gap-2.5 px-2 py-1.5'} rounded-lg text-xs text-white/90 hover:text-white hover:bg-white/[0.06] transition-colors`}
                >
                  <span className="w-8 h-8 rounded-md bg-gradient-to-br from-white/25 via-zinc-500/20 to-rose-500/35 border border-white/[0.12] flex items-center justify-center shrink-0">
                    <Heart className="w-3.5 h-3.5 fill-white text-white" />
                  </span>
                  {!collapsed && (
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold truncate leading-tight">Liked Tracks</p>
                      <p className="inline-flex items-center gap-1 text-[10px] text-brand-muted leading-tight mt-0.5">
                        <Pin className="w-2.5 h-2.5" /> {likedIds.size} saved
                      </p>
                    </div>
                  )}
                </NavLink>
              )}

              {railFilter === 'playlists'
                ? (sidebarPlaylistsQuery.data?.owned ?? []).slice(0, 16).map((pl) => (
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
                        <img src={pl.cover_url} alt="" className="w-8 h-8 rounded-md object-cover shrink-0 bg-white/[0.05]" />
                      ) : (
                        <span className="w-8 h-8 rounded-md bg-white/[0.08] text-[10px] font-bold text-white/75 flex items-center justify-center shrink-0">
                          {pl.title.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      {!collapsed && (
                        <div className="min-w-0 flex-1">
                          <p className="truncate leading-tight">{pl.title}</p>
                          <p className="text-[10px] text-brand-muted/80 truncate leading-tight mt-0.5">Playlist</p>
                        </div>
                      )}
                    </NavLink>
                  ))
                : (sidebarArtistsQuery.data?.artists ?? []).slice(0, 16).map((artist) => (
                    <NavLink
                      key={artist.id}
                      to={`/artist/${artist.id}`}
                      onMouseEnter={() => prefetchArtist(qc, artist.id)}
                      title={artist.name}
                      className={({ isActive }) =>
                        `flex items-center ${collapsed ? 'justify-center p-1' : 'gap-2.5 px-2 py-1.5'} rounded-lg text-xs transition-colors ${
                          isActive ? 'bg-white/[0.11] text-white font-semibold' : 'text-brand-muted hover:text-white hover:bg-white/[0.05]'
                        }`
                      }
                    >
                      {artist.image ? (
                        <img src={artist.image} alt="" className="w-8 h-8 rounded-full object-cover shrink-0 bg-white/[0.05]" />
                      ) : (
                        <span className="w-8 h-8 rounded-full bg-white/[0.08] text-[10px] font-bold text-white/75 flex items-center justify-center shrink-0">
                          {artist.name.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      {!collapsed && (
                        <div className="min-w-0 flex-1">
                          <p className="truncate leading-tight">{artist.name}</p>
                          <p className="text-[10px] text-brand-muted/80 truncate leading-tight mt-0.5">Artist</p>
                        </div>
                      )}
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

      {/* Main Content Bento Panel (native document scroll on phones, independent scroll on desktop) */}
      <main
        style={{ paddingBottom: 'calc(var(--safe-bottom) + 9.75rem)' }}
        className={`flex-1 min-w-0 overflow-x-clip kepo-top-wash md:bg-[#121212] md:rounded-xl md:border md:border-white/[0.04] md:overflow-y-auto sleek-scroll px-4 md:px-7 md:!pt-0 md:!pb-8 ${
          currentTrack ? 'md:mb-[84px]' : ''
        }`}
      >
        {/* Desktop Sticky Top Utility Bar — Home pill + centered search bar, balanced actions (no wrapping) */}
        <div className="hidden md:flex sticky top-0 z-30 -mx-7 px-7 py-3 mb-4 items-center justify-between gap-3 bg-[#121212]/80 backdrop-blur-xl border-b border-white/[0.05]">
          <div className="flex items-center gap-2 flex-1 min-w-0 max-w-[32rem]">
            <NavLink
              to="/discover"
              title="Discover Home"
              aria-label="Home"
              className={({ isActive }) =>
                `w-9 h-9 rounded-full shrink-0 flex items-center justify-center transition-colors ${
                  isActive
                    ? 'bg-white text-black'
                    : 'bg-white/[0.07] text-brand-muted hover:text-white hover:bg-white/[0.12]'
                }`
              }
            >
              <Home className="w-4 h-4" />
            </NavLink>
            <div className="flex-1 min-w-0">{!onSearchRoute && <TopSearchBar />}</div>
          </div>
          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))}
              title="Command palette (Ctrl+K)"
              className="hidden lg:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.06] text-[11px] font-medium text-brand-muted hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Actions</span>
              <kbd className="font-mono text-[9px] text-white/55">Ctrl K</kbd>
            </button>
            {loggedIn ? (
              <NavLink
                to="/settings"
                className="inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.12] transition-colors whitespace-nowrap shrink-0"
                title="Account & Settings"
              >
                <UserAvatar
                  avatarUrl={user?.avatar_url}
                  label={user?.first_name || user?.username || 'U'}
                  sizeClass="w-6 h-6 text-[11px]"
                />
                <span className="text-xs font-semibold text-white max-w-[100px] truncate">
                  {user?.first_name || user?.username || 'Account'}
                </span>
              </NavLink>
            ) : (
              <NavLink
                to="/login"
                className="px-4 py-1.5 rounded-full bg-white text-black text-xs font-bold hover:bg-white/90 transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </NavLink>
            )}
          </div>
        </div>
        <div
          style={{ paddingTop: 'calc(var(--safe-top) + 0.625rem)' }}
          className="md:hidden sticky top-0 z-20 -mx-4 px-4 pb-2.5 mb-3 flex items-center justify-between bg-[#050505]/90 backdrop-blur-xl border-b border-white/[0.06]"
        >
          <NavLink to="/discover" className="inline-flex items-center">
            <img src="/kepo-logo-light.png" alt="Kepo" className="h-7 w-auto object-contain select-none" />
          </NavLink>
          {loggedIn ? (
            <div className="flex items-center gap-2">
              {isAdmin && (
                <NavLink to="/admin" className="text-[11px] font-semibold px-2.5 py-1 rounded-full border border-[#d92027]/60 text-[#ff3b3f]">
                  Admin
                </NavLink>
              )}
              <NavLink
                to="/settings"
                aria-label="Profile & Settings"
                className="rounded-full p-0.5 hover:bg-white/10 transition-colors"
              >
                <UserAvatar
                  avatarUrl={user?.avatar_url}
                  label={user?.first_name || user?.username || 'U'}
                  sizeClass="w-7 h-7 text-xs"
                />
              </NavLink>
              <button
                type="button"
                onClick={handleLogout}
                className="p-2 rounded-full text-brand-muted hover:text-white"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <NavLink to="/settings" className="p-2 rounded-full text-brand-muted hover:text-white" aria-label="Settings">
                <Settings className="w-4.5 h-4.5" />
              </NavLink>
              <NavLink to="/login" className="text-xs font-semibold px-3.5 py-1.5 rounded-full bg-white text-black">
                Sign In
              </NavLink>
            </div>
          )}
        </div>
        <div key={location.pathname} className="animate-page-enter">
          {children}
        </div>
      </main>

      <RightRailPanel />

      {/* Soft bottom scrim on phones so scrolling content never peeks starkly behind floating mini-player & dock */}
      <div
        aria-hidden="true"
        className="md:hidden pointer-events-none fixed inset-x-0 bottom-0 z-20 h-40 bg-gradient-to-t from-[#050505] via-[#050505]/92 to-transparent"
      />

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
        <NavLink to="/stats" className={mobileNavClass}>
          {({ isActive }) => (
            <>
              <BarChart3
                strokeWidth={isActive ? 2.5 : 1.75}
                className={`w-5 h-5 transition-transform ${isActive ? 'scale-105' : ''}`}
                style={isActive ? { color: 'rgb(var(--kepo-accent))' } : undefined}
              />
              <span className="mt-0.5 leading-none">Stats</span>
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
    // Prefetch core lazy route chunks during browser idle so clicking Profile/Settings/Library/Stats is instant
    const warm = () => {
      void import('../modules/listener/SettingsPage');
      void import('../modules/listener/LibraryPage');
      void import('../modules/listener/SearchPage');
      void import('../modules/listener/StatsPage');
      void import('../modules/listener/DetailPages');
    };
    const w = window as unknown as { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(warm);
      return () => w.cancelIdleCallback?.(id);
    }
    const tid = window.setTimeout(warm, 900);
    return () => window.clearTimeout(tid);
  }, []);

  return (
    <AppErrorBoundary>
      <ToastProvider>
        <PlayerProvider>
          <OfflineBanner />
          <BrowserRouter>
            <BackButtonOverlayGuard />
            <GlobalSearchShortcut />
            <CommandPalette />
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
