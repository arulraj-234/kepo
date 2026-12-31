import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  LogOut,
  MessageSquareWarning,
  Radio,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, clearAuthSession, getStoredUser, getToken, setAuthSession } from '../../shared/api';
import { useToast } from '../../shared/ToastContext';
import type { User } from '../../shared/types';
import { audioEngine, type EqSettings } from '../player/audioEngine';
import { EqualizerModal } from '../player/EqualizerModal';
import { usePlayer } from '../player/PlayerContext';

const QUALITY_OPTIONS = [
  { id: 'high', label: 'High (320 kbps)', desc: 'Best AAC studio sound quality' },
  { id: 'medium', label: 'Medium (160 kbps)', desc: 'Balanced speed and clarity' },
  { id: 'low', label: 'Low (96 kbps)', desc: 'Uses minimal mobile data' },
  { id: 'auto', label: 'Auto', desc: 'Adapts to your network connection' },
] as const;

const MONOGRAM_COLORS = [
  '#f4f4f5',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#a855f7',
] as const;

function AvatarBadge({
  avatarUrl,
  label,
}: {
  avatarUrl: string;
  label: string;
}) {
  const initial = (label.trim()[0] || 'K').toUpperCase();
  if (avatarUrl.startsWith('monogram:#')) {
    const color = avatarUrl.slice('monogram:'.length);
    const isLight = color.toLowerCase() === '#f4f4f5' || color.toLowerCase() === '#eab308';
    return (
      <div
        className="w-14 h-14 rounded-full flex items-center justify-center text-xl font-black shrink-0 border border-white/15 shadow-lg select-none"
        style={{ backgroundColor: color, color: isLight ? '#0a0a0a' : '#ffffff' }}
      >
        {initial}
      </div>
    );
  }
  if (avatarUrl.startsWith('http://') || avatarUrl.startsWith('https://')) {
    return (
      <img
        src={avatarUrl}
        alt={label}
        className="w-14 h-14 rounded-full object-cover shrink-0 border border-white/15 shadow-lg bg-white/[0.06]"
      />
    );
  }
  return (
    <div className="w-14 h-14 rounded-full bg-white text-black flex items-center justify-center text-xl font-black shrink-0 select-none">
      {initial}
    </div>
  );
}

export function SettingsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const { autoplay, toggleAutoplay, audioQuality, currentTrack, isPlaying } = usePlayer();
  const loggedIn = Boolean(getToken());
  const user = getStoredUser<User>();

  const [eqOpen, setEqOpen] = useState(false);
  const [eqState, setEqState] = useState<EqSettings>(() => audioEngine.getSettings());
  const diagnostics = audioEngine.getDiagnostics();

  const [username, setUsername] = useState(user?.username || '');
  const [firstName, setFirstName] = useState(user?.first_name || '');
  const [lastName, setLastName] = useState(user?.last_name || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatar_url || 'monogram:#f4f4f5');
  const [quality, setQuality] = useState<string>(
    () => user?.streaming_quality || localStorage.getItem('kepo_streaming_quality') || 'high',
  );
  const [profileErr, setProfileErr] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwErr, setPwErr] = useState('');

  const [issueText, setIssueText] = useState('');
  const [issueErr, setIssueErr] = useState('');

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteErr, setDeleteErr] = useState('');

  const updateLocalQuality = (next: string) => {
    setQuality(next);
    try {
      localStorage.setItem('kepo_streaming_quality', next);
    } catch {
      // ignore
    }
    if (!loggedIn) {
      showToast(`Streaming quality set to ${next}`);
    }
  };

  const toggleNormalize = () => {
    const next: EqSettings = { ...eqState, normalize: !eqState.normalize };
    setEqState(next);
    audioEngine.updateSettings(next);
    showToast(next.normalize ? 'Volume normalization enabled' : 'Volume normalization disabled');
  };

  const profileMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ user: User }>('/v2/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          username: username.trim() !== user?.username ? username.trim() : undefined,
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          avatar_url: avatarUrl.trim(),
          streaming_quality: quality,
        }),
      }),
    onSuccess: (res) => {
      const token = getToken();
      if (token) setAuthSession(token, res.user);
      try {
        localStorage.setItem('kepo_streaming_quality', res.user.streaming_quality);
      } catch {
        // ignore
      }
      qc.invalidateQueries({ queryKey: ['home'] });
      setProfileErr('');
      showToast('Settings saved');
    },
    onError: (err) => setProfileErr(err instanceof Error ? err.message : 'Failed to save settings'),
  });

  const passwordMutation = useMutation({
    mutationFn: () =>
      apiRequest('/v2/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setPwErr('');
      showToast('Password updated');
    },
    onError: (err) => setPwErr(err instanceof Error ? err.message : 'Failed to change password'),
  });

  const logoutAllMutation = useMutation({
    mutationFn: () => apiRequest<{ success: boolean; token: string }>('/v2/auth/logout-all', { method: 'POST' }),
    onSuccess: (res) => {
      if (res.token && user) setAuthSession(res.token, user);
      showToast('Signed out of all other devices');
    },
    onError: (err) => showToast(err instanceof Error ? err.message : 'Could not sign out other devices', 'error'),
  });

  const issueMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/issues', {
        method: 'POST',
        body: JSON.stringify({ description: issueText.trim() }),
      }),
    onSuccess: () => {
      setIssueText('');
      setIssueErr('');
      showToast('Issue reported — thank you!');
    },
    onError: (err) => setIssueErr(err instanceof Error ? err.message : 'Failed to submit report'),
  });

  const deleteMutation = useMutation({
    mutationFn: () => apiRequest('/v2/auth/me', { method: 'DELETE' }),
    onSuccess: () => {
      clearAuthSession();
      qc.clear();
      navigate('/login', { replace: true });
    },
    onError: (err) => setDeleteErr(err instanceof Error ? err.message : 'Failed to delete account'),
  });

  return (
    <div className="max-w-2xl space-y-6 pb-10 animate-blur-fade">
      <EqualizerModal
        open={eqOpen}
        isPlaying={isPlaying}
        onClose={() => {
          setEqOpen(false);
          setEqState(audioEngine.getSettings());
        }}
      />

      <div>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 text-xs text-brand-muted hover:text-white mb-2 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <h1 className="text-2xl md:text-3xl font-black tracking-tight">Settings</h1>
        {user ? (
          <p className="text-xs text-brand-muted mt-1 font-mono">
            @{user.username} · {user.email}
          </p>
        ) : (
          <p className="text-xs text-brand-muted mt-1">
            Playback preferences save on this device.{' '}
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="text-white font-semibold underline cursor-pointer"
            >
              Sign in
            </button>{' '}
            to sync your profile.
          </p>
        )}
      </div>

      {/* Playback Settings — always accessible (logged in or out) */}
      <section className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold">Playback</h2>
          <button
            type="button"
            onClick={() => setEqOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" /> Open Equalizer
          </button>
        </div>

        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer select-none">
          <div className="flex items-start gap-2.5">
            <Radio className="w-4 h-4 text-brand-muted mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-white">Autoplay</p>
              <p className="text-xs text-brand-muted">
                Keep playing similar tracks when your queue ends (never interrupts Repeat).
              </p>
            </div>
          </div>
          <input
            type="checkbox"
            checked={autoplay}
            onChange={toggleAutoplay}
            className="accent-white w-4 h-4 rounded cursor-pointer shrink-0"
          />
        </label>

        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer select-none border-t border-white/[0.06] pt-3">
          <div>
            <p className="text-sm font-semibold text-white">Normalize volume</p>
            <p className="text-xs text-brand-muted">
              Gentle peak leveling (-12 dB threshold, 2:1) that preserves acoustic dynamics.
            </p>
          </div>
          <input
            type="checkbox"
            checked={eqState.normalize}
            onChange={toggleNormalize}
            className="accent-white w-4 h-4 rounded cursor-pointer shrink-0"
          />
        </label>

        <div className="space-y-2 border-t border-white/[0.06] pt-3">
          <p className="text-xs text-brand-muted">Streaming quality</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {QUALITY_OPTIONS.map((opt) => {
              const active = quality === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateLocalQuality(opt.id)}
                  className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-black border-white'
                      : 'bg-white/[0.03] text-white border-white/[0.09] hover:border-white/25'
                  }`}
                >
                  <p className="text-xs font-bold">{opt.label}</p>
                  <p className={`text-[11px] ${active ? 'text-black/70' : 'text-brand-muted'}`}>{opt.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-brand-muted pt-1">
          <span>
            Active stream: <strong className="text-white/85">{currentTrack ? audioQuality || 'Resolving…' : 'Idle'}</strong>
          </span>
          <span>{diagnostics.bypassed ? 'DSP: Bypassed' : `Preamp: ${diagnostics.preampDb} dB`}</span>
          {diagnostics.sampleRate && <span>{(diagnostics.sampleRate / 1000).toFixed(1)} kHz</span>}
        </div>
      </section>

      {loggedIn && (
        <>
          {/* Profile & Tastes */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              profileMutation.mutate();
            }}
            className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold">Profile</h2>
              <button
                type="button"
                onClick={() => navigate('/onboarding')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Edit Music Tastes
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <AvatarBadge avatarUrl={avatarUrl} label={firstName || username || 'K'} />
              <div className="space-y-2 flex-1 min-w-[200px]">
                <p className="text-xs text-brand-muted">Avatar badge color</p>
                <div className="flex flex-wrap gap-2">
                  {MONOGRAM_COLORS.map((hex) => {
                    const val = `monogram:${hex}`;
                    const selected = avatarUrl === val;
                    return (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setAvatarUrl(val)}
                        aria-label={`Use ${hex} avatar badge`}
                        className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                          selected ? 'ring-2 ring-white ring-offset-2 ring-offset-[#121216] scale-110' : 'hover:scale-105'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="text-brand-muted">Username</span>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={30}
                  pattern="[A-Za-z0-9_]+"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-white/30"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-brand-muted">Email (read-only)</span>
                <input
                  type="email"
                  disabled
                  value={user?.email || ''}
                  className="w-full bg-white/[0.02] border border-white/[0.06] rounded-xl px-3.5 py-2.5 text-sm text-white/55 cursor-not-allowed"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-brand-muted">First name</span>
                <input
                  type="text"
                  maxLength={60}
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-white/30"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-brand-muted">Last name</span>
                <input
                  type="text"
                  maxLength={60}
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-white/30"
                />
              </label>
            </div>

            {profileErr && <p className="text-xs text-red-300">{profileErr}</p>}
            <button
              type="submit"
              disabled={profileMutation.isPending}
              className="px-5 py-2 rounded-full bg-white text-black text-xs font-bold hover:bg-white/90 disabled:opacity-50 cursor-pointer"
            >
              {profileMutation.isPending ? 'Saving...' : 'Save Profile & Quality'}
            </button>
          </form>

          {/* Security: Change Password + Sign out all devices */}
          <section className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-brand-muted" /> Security
              </h2>
              <button
                type="button"
                disabled={logoutAllMutation.isPending}
                onClick={() => logoutAllMutation.mutate()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                {logoutAllMutation.isPending ? 'Revoking...' : 'Sign out all devices'}
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                passwordMutation.mutate();
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="password"
                  required
                  placeholder="Current password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-white/30"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="New password (min 6 chars)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-white/30"
                />
              </div>
              {pwErr && <p className="text-xs text-red-300">{pwErr}</p>}
              <button
                type="submit"
                disabled={passwordMutation.isPending}
                className="px-5 py-2 rounded-full bg-white/[0.1] hover:bg-white/[0.16] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {passwordMutation.isPending ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </section>

          {/* Report an Issue */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!issueText.trim()) return;
              issueMutation.mutate();
            }}
            className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-5 space-y-3"
          >
            <h2 className="text-base font-bold inline-flex items-center gap-2">
              <MessageSquareWarning className="w-4 h-4 text-brand-muted" /> Report an Issue
            </h2>
            <textarea
              rows={3}
              maxLength={2000}
              placeholder="Broken song, slow playback, UI bug — let us know..."
              value={issueText}
              onChange={(e) => setIssueText(e.target.value)}
              className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-white/30 resize-none"
            />
            {issueErr && <p className="text-xs text-red-300">{issueErr}</p>}
            <button
              type="submit"
              disabled={!issueText.trim() || issueMutation.isPending}
              className="px-5 py-2 rounded-full bg-white/[0.1] hover:bg-white/[0.16] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              {issueMutation.isPending ? 'Sending...' : 'Send Report'}
            </button>
          </form>

          {/* Danger Zone */}
          <section className="rounded-2xl bg-red-500/[0.04] border border-red-500/20 p-5 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-red-200">Delete Account</h2>
              <p className="text-xs text-brand-muted mt-0.5">
                Permanently removes your profile, likes, playlists, and history.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDeleteErr('');
                setDeleteOpen(true);
              }}
              className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-red-500/40 text-red-300 hover:bg-red-500/15 text-xs font-bold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          </section>

          {deleteOpen && (
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setDeleteOpen(false);
              }}
              className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            >
              <div className="w-full max-w-sm rounded-2xl bg-brand-surface border border-white/[0.1] p-5 space-y-4 shadow-2xl">
                <h2 className="text-base font-bold text-white">Delete your account?</h2>
                <p className="text-xs text-brand-muted">
                  This cannot be undone. All playlists, likes, and history will be deleted.
                </p>
                {deleteErr && <p className="text-xs text-red-300">{deleteErr}</p>}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDeleteOpen(false)}
                    className="px-4 py-2 rounded-full text-xs font-semibold text-brand-muted hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate()}
                    className="px-5 py-2 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                  >
                    {deleteMutation.isPending ? 'Deleting...' : 'Delete permanently'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
