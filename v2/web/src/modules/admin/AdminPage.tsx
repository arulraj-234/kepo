import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity, AlertTriangle, BarChart2, CheckCircle, Eye, Flag, LayoutDashboard,
  LogOut, MessageSquare, Music, RefreshCw, Target, Trash2, TrendingUp,
  Users, X, XCircle,
} from 'lucide-react';
import { clearAuthSession, getStoredUser, getToken } from '../../shared/api';
import type { User } from '../../shared/types';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/$/, '');

async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {};
  if (init.headers instanceof Headers) {
    init.headers.forEach((value, key) => {
      headers[key] = value;
    });
  } else if (init.headers && !Array.isArray(init.headers)) {
    Object.assign(headers, init.headers);
  }
  if (init.body && !(init.body instanceof FormData) && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json() : null;
  if (!res.ok) {
    throw new Error((data && (data.error || data.detail)) || `Request failed (${res.status})`);
  }
  return data as T;
}

const fmtDate = (v?: string, withTime = false) => {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return withTime ? d.toLocaleString() : d.toLocaleDateString();
};

type TabId = 'overview' | 'users' | 'songs' | 'flags' | 'issues' | 'roadmap';

const TABS: { id: TabId; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'songs', label: 'Songs', icon: Music },
  { id: 'flags', label: 'Flags', icon: Flag },
  { id: 'issues', label: 'Issues', icon: MessageSquare },
  { id: 'roadmap', label: 'Roadmap', icon: Target },
];

export function AdminPage() {
  const navigate = useNavigate();
  const user = getStoredUser<User>();
  const [tab, setTab] = useState<TabId>('overview');
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const [stats, setStats] = useState({ users: 0, songs: 0, streams: 0, db: 'Checking' });
  const [platform, setPlatform] = useState<any>(null);

  const loadOverview = useCallback(async () => {
    try {
      const [h, p] = await Promise.all([
        adminFetch<any>('/api/health'),
        adminFetch<any>('/api/stats/platform').catch(() => null),
      ]);
      const fallback = p ? null : await adminFetch<any>('/api/admin/stats');
      setError('');
      setStats({
        users: Number(p?.stats?.total_users ?? fallback?.users) || 0,
        songs: Number(p?.stats?.total_songs ?? fallback?.songs) || 0,
        streams: Number(p?.stats?.total_streams ?? fallback?.streams) || 0,
        db: h?.database === 'connected' ? 'Connected' : 'Disconnected',
      });
      setPlatform(p);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to reach admin API');
      setStats((prev) => ({ ...prev, db: 'Unreachable' }));
    }
  }, []);

  useEffect(() => {
    if (!getToken()) {
      navigate('/login', { replace: true });
      return;
    }
    loadOverview();
  }, [navigate, loadOverview, refreshTick]);

  if (user && user.role !== 'admin') {
    return (
      <div className="min-h-screen bg-[#0a0a0c] text-white flex flex-col items-center justify-center p-6 text-center">
        <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#ff3b3f]">/ ACCESS DENIED /</p>
        <h1 className="text-2xl font-bold mt-2">Admin access required</h1>
        <p className="text-xs text-white/50 mt-2">Signed in as {user.email} ({user.role})</p>
        <Link to="/discover" className="mt-6 px-5 py-2 border border-white/25 font-mono text-xs uppercase hover:bg-white hover:text-black">
          Back to Kepo
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#0a0a0c] text-[#f4f4f2]">
      <aside className="hidden md:flex w-56 shrink-0 flex-col border-r border-white/[0.08] bg-[#0e0e11] sticky top-0 h-screen">
        <div className="px-5 py-5 border-b border-white/[0.08] flex items-center justify-between">
          <Link to="/discover" className="inline-flex items-center gap-2">
            <img src="/kepo-logo-light.png" alt="Kepo" className="h-7 w-auto object-contain" />
            <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-[#ff3b3f] border border-[#d92027]/40 px-1.5 py-0.5">
              Admin
            </span>
          </Link>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 border font-mono text-[11px] uppercase tracking-[0.12em] transition-colors cursor-pointer ${
                  active
                    ? 'border-[#d92027]/60 bg-[#d92027]/12 text-white'
                    : 'border-transparent text-white/55 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <t.icon className={`w-4 h-4 ${active ? 'text-[#ff3b3f]' : 'text-white/40'}`} />
                {t.label}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/[0.08] space-y-2">
          <Link
            to="/discover"
            className="w-full flex items-center justify-center py-2 border border-white/15 font-mono text-[10px] uppercase tracking-wider text-white/70 hover:text-white hover:border-white"
          >
            Open Player →
          </Link>
          <button
            type="button"
            onClick={() => {
              clearAuthSession();
              navigate('/login', { replace: true });
            }}
            className="w-full flex items-center justify-center gap-2 py-2 border border-white/10 font-mono text-[10px] uppercase tracking-wider text-white/55 hover:border-[#d92027] hover:text-[#ff3b3f] cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 px-4 md:px-8 py-3.5 border-b border-white/[0.08] bg-[#0a0a0c]/95 backdrop-blur-md flex items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[9px] uppercase tracking-[0.22em] text-white/40">
              / KEPO / ADMIN / {tab.toUpperCase()} /
            </p>
            <h1 className="text-lg font-bold tracking-tight mt-0.5">
              {TABS.find((t) => t.id === tab)?.label}
            </h1>
          </div>
          <div className="flex items-center gap-2.5">
            <span className={`hidden sm:inline-flex items-center gap-1.5 font-mono text-[10px] uppercase px-2 py-1 border ${stats.db === 'Connected' ? 'border-emerald-500/40 text-emerald-300' : 'border-[#d92027]/40 text-[#ff5c60]'}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${stats.db === 'Connected' ? 'bg-emerald-400' : 'bg-[#d92027]'}`} />
              DB: {stats.db}
            </span>
            <button
              type="button"
              onClick={() => setRefreshTick((n) => n + 1)}
              className="px-3 py-1.5 border border-white/20 font-mono text-[10px] uppercase tracking-wider hover:border-[#d92027] flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-8 pb-24 md:pb-10 max-w-7xl w-full mx-auto space-y-6">
          {error && (
            <div className="border border-[#d92027]/60 bg-[#d92027]/10 px-4 py-3 flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-[#ff3b3f] shrink-0 mt-0.5" />
              <p className="font-mono text-xs text-white/85 break-words">{error}</p>
            </div>
          )}

          {tab === 'overview' && <OverviewSection stats={stats} platform={platform} />}
          {tab === 'users' && <UsersSection refreshTick={refreshTick} />}
          {tab === 'songs' && <SongsSection refreshTick={refreshTick} />}
          {tab === 'flags' && <FlagsSection refreshTick={refreshTick} />}
          {tab === 'issues' && <IssuesSection refreshTick={refreshTick} />}
          {tab === 'roadmap' && <RoadmapSection refreshTick={refreshTick} />}
        </main>

        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0e0e11]/95 border-t border-white/10 flex overflow-x-auto px-1">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`shrink-0 flex flex-col items-center gap-1 py-2.5 px-3 border-t-2 min-w-[64px] ${
                  active ? 'border-[#d92027] text-white' : 'border-transparent text-white/45'
                }`}
              >
                <t.icon className={`w-4 h-4 ${active ? 'text-[#ff3b3f]' : ''}`} />
                <span className="font-mono text-[9px] uppercase">{t.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

function OverviewSection({ stats, platform }: { stats: any; platform: any }) {
  const daily = platform?.daily_streams || [];
  const maxD = Math.max(1, ...daily.map((d: any) => Number(d.daily_streams) || 0));
  const topArtists = platform?.top_artists || [];
  const maxA = Math.max(1, Number(topArtists[0]?.total_plays) || 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Total Users', value: platform?.stats?.total_users ?? stats.users, icon: Users },
          { label: 'Total Songs', value: platform?.stats?.total_songs ?? stats.songs, icon: Music },
          { label: 'Total Streams', value: platform?.stats?.total_streams ?? stats.streams, icon: Activity },
          { label: 'DB Health', value: stats.db, icon: stats.db === 'Connected' ? CheckCircle : XCircle, ok: stats.db === 'Connected' },
        ].map((k) => (
          <div key={k.label} className="bg-[#111113] border border-white/[0.08] p-5">
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-white/45">
              <span>{k.label}</span>
              <k.icon className={`w-4 h-4 ${k.ok === true ? 'text-emerald-400' : k.ok === false ? 'text-[#ff3b3f]' : 'text-[#ff3b3f]'}`} />
            </div>
            <p className="text-2xl md:text-3xl font-bold mt-3 tabular-nums">{typeof k.value === 'number' ? k.value.toLocaleString() : k.value}</p>
          </div>
        ))}
      </div>

      {platform && (
        <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 bg-[#111113] border border-white/[0.08] p-5">
            <h3 className="font-mono text-[10px] uppercase tracking-wider text-white/45 flex items-center gap-2 mb-4">
              <BarChart2 className="w-3.5 h-3.5 text-[#ff3b3f]" /> 30-Day Streams
            </h3>
            {daily.length > 0 ? (
              <div className="flex items-end gap-1 h-32">
                {daily.map((d: any, i: number) => (
                  <div
                    key={i}
                    className="flex-1 bg-white/20 hover:bg-[#d92027] transition-colors"
                    style={{ height: `${Math.max(4, ((Number(d.daily_streams) || 0) / maxD) * 100)}%` }}
                    title={`${d.stream_date}: ${d.daily_streams}`}
                  />
                ))}
              </div>
            ) : (
              <p className="font-mono text-xs text-white/35 py-10 text-center">No stream activity yet.</p>
            )}
          </div>

          <div className="bg-[#111113] border border-white/[0.08] p-5">
            <h3 className="font-mono text-[10px] uppercase tracking-wider text-white/45 flex items-center gap-2 mb-4">
              <TrendingUp className="w-3.5 h-3.5 text-[#ff3b3f]" /> Top Artists
            </h3>
            <div className="space-y-3">
              {topArtists.slice(0, 6).map((a: any, i: number) => (
                <div key={i}>
                  <div className="flex justify-between text-xs mb-1 gap-2">
                    <span className="truncate font-semibold">{a.artist_name}</span>
                    <span className="font-mono text-[10px] text-white/45 shrink-0">{a.total_plays}</span>
                  </div>
                  <div className="h-[2px] bg-white/[0.08]">
                    <div className="h-full bg-[#d92027]" style={{ width: `${(Number(a.total_plays) / maxA) * 100}%` }} />
                  </div>
                </div>
              ))}
              {topArtists.length === 0 && <p className="font-mono text-xs text-white/35">No plays yet.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function UsersSection({ refreshTick }: { refreshTick: number }) {
  const [users, setUsers] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [detail, setDetail] = useState<any>(null);
  const [pendingDelete, setPendingDelete] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch<{ users: any[] }>('/api/admin/users');
      setUsers(res.users || []);
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load users');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  const filtered = users.filter(
    (u) =>
      (u.username || '').toLowerCase().includes(q.toLowerCase()) ||
      (u.email || '').toLowerCase().includes(q.toLowerCase())
  );

  return (
    <div className="space-y-4">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search users by username or email..."
        className="w-full bg-[#111113] border border-white/10 focus:border-[#d92027] px-4 py-2.5 text-sm outline-none"
      />
      {err && <p className="font-mono text-xs text-[#ff5c60]">{err}</p>}
      <div className="bg-[#111113] border border-white/[0.08] overflow-x-auto">
        <table className="w-full text-left text-xs whitespace-nowrap">
          <thead>
            <tr className="border-b border-white/[0.08] font-mono text-[10px] uppercase text-white/40 bg-[#0e0e11]">
              <th className="px-5 py-3">User</th>
              <th className="px-5 py-3">Role</th>
              <th className="px-5 py-3">Joined</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {filtered.map((u) => (
              <tr key={u.user_id} className="hover:bg-white/[0.02]">
                <td className="px-5 py-3">
                  <p className="font-semibold">{u.username}</p>
                  <p className="font-mono text-[10px] text-white/45">{u.email}</p>
                </td>
                <td className="px-5 py-3">
                  <span className={`font-mono text-[10px] uppercase px-2 py-0.5 border ${u.role === 'admin' ? 'border-[#d92027]/60 text-[#ff5c60]' : 'border-white/15 text-white/65'}`}>
                    {u.role}
                  </span>
                </td>
                <td className="px-5 py-3 font-mono text-[11px] text-white/45">{fmtDate(u.created_at)}</td>
                <td className="px-5 py-3 text-right space-x-1">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        setDetail(await adminFetch<any>(`/api/admin/users/${u.user_id}/details`));
                        setErr('');
                      } catch (e) {
                        setErr(e instanceof Error ? e.message : 'Failed to load user details');
                      }
                    }}
                    className="p-1.5 text-white/50 hover:text-white cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDelete(u)}
                    className="p-1.5 text-white/45 hover:text-[#ff3b3f] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pendingDelete && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setPendingDelete(null); }}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-[#111113] border border-white/15 p-5 space-y-4">
            <p className="font-mono text-[10px] uppercase text-[#ff3b3f]">Confirm Delete</p>
            <p className="text-sm font-semibold">Delete user &ldquo;{pendingDelete.username}&rdquo;?</p>
            <p className="text-xs text-white/50">This permanently removes their account and library data.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPendingDelete(null)} className="px-3 py-1.5 border border-white/20 font-mono text-[10px] uppercase cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = pendingDelete;
                  setPendingDelete(null);
                  try {
                    await adminFetch(`/api/admin/users/${target.user_id}`, { method: 'DELETE' });
                    load();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Failed to delete user');
                  }
                }}
                className="px-3 py-1.5 bg-[#d92027] text-white font-mono text-[10px] uppercase cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] bg-[#111113] border border-white/15 flex flex-col">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <p className="font-mono text-[10px] uppercase text-[#ff3b3f]">User Inspector</p>
                <p className="font-bold">{detail.user?.username} · {detail.user?.email}</p>
              </div>
              <button type="button" onClick={() => setDetail(null)} className="p-1.5 border border-white/20 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-3 gap-2">
                {[
                  ['Streams', detail.stats?.total_streams ?? 0],
                  ['Likes', detail.stats?.total_likes ?? 0],
                  ['Playlists', detail.stats?.total_playlists ?? 0],
                ].map(([label, val]) => (
                  <div key={String(label)} className="bg-[#0a0a0c] border border-white/[0.08] p-3">
                    <p className="font-mono text-[9px] uppercase text-white/40">{label}</p>
                    <p className="text-xl font-bold mt-1">{val}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SongsSection({ refreshTick }: { refreshTick: number }) {
  const [songs, setSongs] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const [pendingDelete, setPendingDelete] = useState<any>(null);
  const [uploading, setUploading] = useState(false);
  const [title, setTitle] = useState('');
  const [artistName, setArtistName] = useState('');
  const [genre, setGenre] = useState('');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch<{ songs: any[] }>('/api/songs');
      setSongs(res.songs || []);
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load songs');
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, refreshTick]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!audioFile) return;
    setUploading(true);
    setErr('');
    try {
      const fd = new FormData();
      fd.append('audio_file', audioFile);
      fd.append('title', title.trim());
      fd.append('artist_name', artistName.trim());
      fd.append('genre', genre.trim());
      if (coverFile) fd.append('cover_image_file', coverFile);
      await adminFetch('/api/songs', { method: 'POST', body: fd });
      setTitle('');
      setArtistName('');
      setGenre('');
      setAudioFile(null);
      setCoverFile(null);
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleUpload} className="bg-[#111113] border border-white/[0.08] p-4 space-y-3">
        <p className="font-mono text-[10px] uppercase tracking-wider text-white/45">Upload Original Track</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Track title" className="bg-[#0a0a0c] border border-white/10 px-3 py-2 text-xs outline-none focus:border-[#d92027]" />
          <input value={artistName} onChange={(e) => setArtistName(e.target.value)} placeholder="Album / Credit" className="bg-[#0a0a0c] border border-white/10 px-3 py-2 text-xs outline-none focus:border-[#d92027]" />
          <input value={genre} onChange={(e) => setGenre(e.target.value)} placeholder="Genre" className="bg-[#0a0a0c] border border-white/10 px-3 py-2 text-xs outline-none focus:border-[#d92027]" />
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="font-mono text-[10px] text-white/60">
            Audio *{' '}
            <input type="file" accept="audio/*" required onChange={(e) => setAudioFile(e.target.files?.[0] || null)} className="ml-1 text-[10px]" />
          </label>
          <label className="font-mono text-[10px] text-white/60">
            Cover{' '}
            <input type="file" accept="image/*" onChange={(e) => setCoverFile(e.target.files?.[0] || null)} className="ml-1 text-[10px]" />
          </label>
          <button type="submit" disabled={uploading || !audioFile} className="ml-auto px-4 py-1.5 bg-[#d92027] text-white font-mono text-[10px] uppercase disabled:opacity-50 cursor-pointer">
            {uploading ? 'Uploading...' : 'Upload'}
          </button>
        </div>
      </form>

      {err && <p className="font-mono text-xs text-[#ff5c60]">{err}</p>}
      <div className="bg-[#111113] border border-white/[0.08] overflow-x-auto">
        <table className="w-full text-left text-xs whitespace-nowrap">
          <thead>
            <tr className="border-b border-white/[0.08] font-mono text-[10px] uppercase text-white/40 bg-[#0e0e11]">
              <th className="px-5 py-3">Title</th>
              <th className="px-5 py-3">Artist</th>
              <th className="px-5 py-3">Genre</th>
              <th className="px-5 py-3">Plays</th>
              <th className="px-5 py-3 text-right">Delete</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {songs.map((s) => (
              <tr key={s.song_id} className="hover:bg-white/[0.02]">
                <td className="px-5 py-3 font-semibold">{s.title}</td>
                <td className="px-5 py-3 text-white/65">{s.artist_name || '—'}</td>
                <td className="px-5 py-3 font-mono text-white/50">{s.genre || '—'}</td>
                <td className="px-5 py-3 font-mono">{s.play_count || 0}</td>
                <td className="px-5 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => setPendingDelete(s)}
                    className="p-1.5 text-white/45 hover:text-[#ff3b3f] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
            {songs.length === 0 && (
              <tr><td colSpan={5} className="p-10 text-center font-mono text-xs text-white/35">No songs uploaded yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {pendingDelete && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setPendingDelete(null); }}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-[#111113] border border-white/15 p-5 space-y-4">
            <p className="font-mono text-[10px] uppercase text-[#ff3b3f]">Confirm Delete</p>
            <p className="text-sm font-semibold">Delete &ldquo;{pendingDelete.title}&rdquo;?</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPendingDelete(null)} className="px-3 py-1.5 border border-white/20 font-mono text-[10px] uppercase cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = pendingDelete;
                  setPendingDelete(null);
                  try {
                    await adminFetch(`/api/songs/${target.song_id}`, { method: 'DELETE' });
                    load();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Failed to delete song');
                  }
                }}
                className="px-3 py-1.5 bg-[#d92027] text-white font-mono text-[10px] uppercase cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function FlagsSection({ refreshTick }: { refreshTick: number }) {
  const [flags, setFlags] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch<{ flags: any[] }>('/api/admin/flags');
      setFlags(res.flags || []);
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load flagged tracks');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  const setStatus = async (id: number, status: 'open' | 'hidden' | 'dismissed') => {
    setBusyId(id);
    try {
      await adminFetch(`/api/admin/flags/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to update flag');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-3">
      {err && <p className="font-mono text-xs text-[#ff5c60]">{err}</p>}
      <p className="font-mono text-[10px] uppercase tracking-wider text-white/45">
        Hiding a track suppresses it globally across Search, Playlists, Albums, and Home mixes immediately.
      </p>
      {flags.map((f) => {
        const badgeCls =
          f.status === 'hidden'
            ? 'border-[#d92027]/60 text-[#ff5c60] bg-[#d92027]/10'
            : f.status === 'dismissed'
              ? 'border-white/15 text-white/45'
              : 'border-amber-500/50 text-amber-300 bg-amber-500/10';
        return (
          <div key={f.id} className="bg-[#111113] border border-white/[0.08] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`font-mono text-[9px] uppercase px-2 py-0.5 border ${badgeCls}`}>{f.status}</span>
                <span className="font-mono text-[9px] uppercase px-2 py-0.5 border border-white/15 text-white/75">
                  {String(f.reason || '').replace('_', ' ')}
                </span>
                <span className="font-mono text-[10px] text-white/40">{f.source}:{f.external_id}</span>
              </div>
              <p className="text-sm font-bold mt-2 truncate">{f.title || f.external_id}</p>
              <p className="text-xs text-white/60 truncate">
                {f.artist_name || 'Unknown artist'} · reported by @{f.username || 'guest'} · {fmtDate(f.created_at, true)}
              </p>
              {f.note && <p className="text-xs text-white/50 mt-1 italic">&ldquo;{f.note}&rdquo;</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {f.status !== 'hidden' && (
                <button
                  type="button"
                  disabled={busyId === f.id}
                  onClick={() => setStatus(f.id, 'hidden')}
                  className="px-3 py-1.5 bg-[#d92027] hover:bg-[#b81b21] text-white font-mono text-[10px] uppercase cursor-pointer disabled:opacity-50"
                >
                  Hide globally
                </button>
              )}
              {f.status !== 'dismissed' && (
                <button
                  type="button"
                  disabled={busyId === f.id}
                  onClick={() => setStatus(f.id, 'dismissed')}
                  className="px-3 py-1.5 border border-white/25 hover:border-white text-white/85 font-mono text-[10px] uppercase cursor-pointer disabled:opacity-50"
                >
                  Dismiss
                </button>
              )}
              {f.status !== 'open' && (
                <button
                  type="button"
                  disabled={busyId === f.id}
                  onClick={() => setStatus(f.id, 'open')}
                  className="px-3 py-1.5 border border-white/15 text-white/55 hover:text-white font-mono text-[10px] uppercase cursor-pointer disabled:opacity-50"
                >
                  Re-open
                </button>
              )}
            </div>
          </div>
        );
      })}
      {flags.length === 0 && (
        <div className="p-12 text-center font-mono text-xs text-white/35 bg-[#111113] border border-white/[0.08]">
          No flagged tracks reported yet.
        </div>
      )}
    </div>
  );
}

function IssuesSection({ refreshTick }: { refreshTick: number }) {
  const [issues, setIssues] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    try {
      const res = await adminFetch<{ issues: any[] }>('/api/issues/');
      setIssues(res.issues || []);
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load issues');
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, refreshTick]);

  return (
    <div className="space-y-3">
      {err && <p className="font-mono text-xs text-[#ff5c60]">{err}</p>}
      {issues.map((i) => (
        <div key={i.issue_id} className="bg-[#111113] border border-white/[0.08] p-4 flex items-start justify-between gap-4">
          <div>
            <span className="font-mono text-[9px] uppercase px-2 py-0.5 border border-white/20">{i.status}</span>
            <p className="text-sm font-semibold mt-2">{i.description}</p>
            <p className="font-mono text-[10px] text-white/45 mt-1">@{i.username || 'unknown'} · {fmtDate(i.created_at, true)}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                await adminFetch(`/api/issues/${i.issue_id}/resolve`, {
                  method: 'PUT',
                  body: JSON.stringify({ status: i.status === 'open' ? 'resolved' : 'open' }),
                });
                load();
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed to update issue');
              }
            }}
            className="px-3 py-1.5 border border-white/25 font-mono text-[10px] uppercase cursor-pointer"
          >
            {i.status === 'open' ? 'Resolve' : 'Re-open'}
          </button>
        </div>
      ))}
      {issues.length === 0 && (
        <div className="p-12 text-center font-mono text-xs text-white/35 bg-[#111113] border border-white/[0.08]">
          No issues reported.
        </div>
      )}
    </div>
  );
}

function RoadmapSection({ refreshTick }: { refreshTick: number }) {
  const [items, setItems] = useState<any[]>([]);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    try {
      const res = await adminFetch<{ features: any[] }>('/api/admin/roadmap');
      setItems(res.features || []);
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load roadmap');
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, refreshTick]);

  return (
    <div className="space-y-4">
      {err && <p className="font-mono text-xs text-[#ff5c60]">{err}</p>}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim()) return;
          try {
            await adminFetch('/api/admin/roadmap', {
              method: 'POST',
              body: JSON.stringify({ title: title.trim(), description: desc.trim(), status: 'planned' }),
            });
            setTitle('');
            setDesc('');
            load();
          } catch (e2) {
            setErr(e2 instanceof Error ? e2.message : 'Failed to add roadmap item');
          }
        }}
        className="bg-[#111113] border border-white/[0.08] p-4 flex flex-col sm:flex-row gap-2"
      >
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New roadmap feature..." className="flex-1 bg-[#0a0a0c] border border-white/10 px-3 py-2 text-sm outline-none focus:border-[#d92027]" />
        <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Short description" className="flex-1 bg-[#0a0a0c] border border-white/10 px-3 py-2 text-sm outline-none focus:border-[#d92027]" />
        <button type="submit" className="px-4 py-2 bg-[#d92027] text-white font-mono text-[10px] uppercase cursor-pointer">
          Add
        </button>
      </form>
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
        {items.map((f) => (
          <div key={f.feature_id} className="bg-[#111113] border border-white/[0.08] p-4 flex flex-col">
            <div className="flex justify-between items-center gap-2 mb-2">
              <select
                value={f.status}
                onChange={async (e) => {
                  const status = e.target.value;
                  try {
                    await adminFetch(`/api/admin/roadmap/${f.feature_id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ status }),
                    });
                    load();
                  } catch (e2) {
                    setErr(e2 instanceof Error ? e2.message : 'Failed to update status');
                  }
                }}
                aria-label={`Status for ${f.title}`}
                className="bg-[#0a0a0c] border border-white/15 px-2 py-0.5 font-mono text-[9px] uppercase text-white outline-none focus:border-[#d92027]"
              >
                {['planned', 'in_progress', 'completed', 'shipped', 'cancelled'].map((st) => (
                  <option key={st} value={st}>
                    {st.replace('_', ' ')}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await adminFetch(`/api/admin/roadmap/${f.feature_id}`, { method: 'DELETE' });
                    load();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Failed to delete roadmap item');
                  }
                }}
                className="text-white/40 hover:text-[#ff3b3f] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <h4 className="font-bold text-sm">{f.title}</h4>
            <p className="text-xs text-white/55 mt-1">{f.description || '—'}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
