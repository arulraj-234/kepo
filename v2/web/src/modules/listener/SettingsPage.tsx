import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Camera,
  Gauge,
  LogOut,
  MessageSquareWarning,
  Radio,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, clearAuthSession, getStoredUser, getToken, setAuthSession } from '../../shared/api';
import { useToast } from '../../shared/ToastContext';
import type { User } from '../../shared/types';
import { UserAvatar } from '../../shared/components/UserAvatar';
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

/** Compress uploaded photo client-side into a crisp 160x160 center-cropped data URI (~5-20 KB).
 * Survives Render redeploys in Supabase PG with zero extra storage buckets or keys.
 */
async function compressAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a JPEG, PNG, or WebP image.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image is too large (max 10 MB before compression).');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode image.'));
    el.src = dataUrl;
  });
  const size = 160;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  const minSide = Math.min(img.width, img.height);
  const sx = (img.width - minSide) / 2;
  const sy = (img.height - minSide) / 2;
  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
  const webp = canvas.toDataURL('image/webp', 0.84);
  if (webp.startsWith('data:image/webp') && webp.length < 190000) return webp;
  const jpeg = canvas.toDataURL('image/jpeg', 0.82);
  if (jpeg.length >= 190000) {
    throw new Error('Compressed image is still too large — try a simpler photo.');
  }
  return jpeg;
}

export function SettingsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const { autoplay, toggleAutoplay, crossfadeSec, setCrossfadeSec, audioQuality, currentTrack, isPlaying } = usePlayer();
  const loggedIn = Boolean(getToken());
  const cachedUser = getStoredUser<User>();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const meQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => apiRequest<{ user: User }>('/v2/auth/me'),
    enabled: loggedIn,
    staleTime: 1000 * 60 * 5,
  });

  const user = meQuery.data?.user || cachedUser;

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
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [profileErr, setProfileErr] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwErr, setPwErr] = useState('');

  const [issueText, setIssueText] = useState('');
  const [issueErr, setIssueErr] = useState('');

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteErr, setDeleteErr] = useState('');

  // Keep form synced when fresh `/v2/auth/me` arrives
  useEffect(() => {
    const fresh = meQuery.data?.user;
    if (!fresh) return;
    const token = getToken();
    if (token) setAuthSession(token, fresh);
    setUsername(fresh.username || '');
    setFirstName(fresh.first_name || '');
    setLastName(fresh.last_name || '');
    setAvatarUrl(fresh.avatar_url || 'monogram:#f4f4f5');
    setQuality(fresh.streaming_quality || 'high');
  }, [meQuery.data]);

  const updateLocalQuality = (next: string) => {
    setQuality(next);
    try {
      localStorage.setItem('kepo_streaming_quality', next);
    } catch {
      // ignore
    }
    if (loggedIn) {
      const token = getToken();
      if (token && user) {
        setAuthSession(token, { ...user, streaming_quality: next });
      }
      apiRequest<{ user: User }>('/v2/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          avatar_url: avatarUrl.trim(),
          streaming_quality: next,
        }),
      })
        .then((res) => {
          if (token) setAuthSession(token, res.user);
          showToast(`Quality saved (${next})`);
        })
        .catch(() => showToast('Quality updated on this device'));
    } else {
      showToast(`Streaming quality set to ${next}`);
    }
  };

  const toggleNormalize = () => {
    const next: EqSettings = { ...eqState, normalize: !eqState.normalize };
    setEqState(next);
    audioEngine.updateSettings(next);
    showToast(next.normalize ? 'Volume normalization enabled' : 'Volume normalization disabled');
  };

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAvatar(true);
    setProfileErr('');
    try {
      const compressed = await compressAvatarFile(file);
      setAvatarUrl(compressed);
      if (loggedIn) {
        const res = await apiRequest<{ user: User }>('/v2/auth/me', {
          method: 'PATCH',
          body: JSON.stringify({
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            avatar_url: compressed,
            streaming_quality: quality,
          }),
        });
        const token = getToken();
        if (token) setAuthSession(token, res.user);
        qc.setQueryData(['auth', 'me'], res);
        showToast('Profile photo updated');
      }
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Failed to upload photo');
    } finally {
      setUploadingAvatar(false);
    }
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
      qc.setQueryData(['auth', 'me'], res);
      try {
        localStorage.setItem('kepo_streaming_quality', res.user.streaming_quality);
      } catch {
        // ignore
      }
      qc.invalidateQueries({ queryKey: ['home'] });
      setProfileErr('');
      showToast('Profile saved');
    },
    onError: (err) => setProfileErr(err instanceof Error ? err.message : 'Failed to save profile'),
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

  const isCustomPhoto = avatarUrl.startsWith('data:image/') || avatarUrl.startsWith('http');

  return (
    <div className="max-w-2xl space-y-5 pb-10 animate-blur-fade">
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
      <section className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold">Playback</h2>
          <button
            type="button"
            onClick={() => setEqOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" /> Equalizer
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 py-1">
          <div className="flex items-start gap-3">
            <Radio className="w-4 h-4 text-brand-muted mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-white">Autoplay</p>
              <p className="text-xs text-brand-muted">
                Keep playing similar tracks when your queue ends (never interrupts Repeat).
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoplay}
            aria-label="Toggle Autoplay"
            onClick={toggleAutoplay}
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
              autoplay ? 'bg-white' : 'bg-white/15'
            }`}
          >
            <span
              className={`block w-4.5 h-4.5 rounded-full transition-transform absolute top-[3px] left-[3px] ${
                autoplay ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white/75'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 py-1 border-t border-white/[0.06] pt-3">
          <div className="flex items-start gap-3">
            <Gauge className="w-4 h-4 text-brand-muted mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-white">Normalize volume</p>
              <p className="text-xs text-brand-muted">
                Gentle peak leveling (-12 dB threshold, 2:1) that preserves acoustic dynamics.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={eqState.normalize}
            aria-label="Toggle Normalize volume"
            onClick={toggleNormalize}
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
              eqState.normalize ? 'bg-white' : 'bg-white/15'
            }`}
          >
            <span
              className={`block w-4.5 h-4.5 rounded-full transition-transform absolute top-[3px] left-[3px] ${
                eqState.normalize ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white/75'
              }`}
            />
          </button>
        </div>

        <div className="space-y-2 border-t border-white/[0.06] pt-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-white">Crossfade</p>
              <p className="text-xs text-brand-muted">
                Smoothly blend songs together with an equal-power fade.
              </p>
            </div>
            <span className="font-mono text-xs text-white/85 tabular-nums shrink-0">
              {crossfadeSec === 0 ? 'Off' : `${crossfadeSec}s`}
            </span>
          </div>
          <div className="flex items-center gap-3 pt-1">
            <span className="font-mono text-[10px] text-brand-muted">Off</span>
            <input
              type="range"
              min={0}
              max={12}
              step={2}
              value={crossfadeSec}
              onChange={(e) => setCrossfadeSec(Number(e.target.value))}
              aria-label="Crossfade duration in seconds"
              className="flex-1 accent-white cursor-pointer"
            />
            <span className="font-mono text-[10px] text-brand-muted">12s</span>
          </div>
        </div>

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
            Active stream:{' '}
            <strong className="text-white/85">
              {currentTrack ? audioQuality || (isPlaying ? 'Resolving…' : 'Ready') : 'Idle'}
            </strong>
          </span>
          <span>{diagnostics.bypassed ? 'DSP: Bypassed' : `Preamp: ${diagnostics.preampDb} dB`}</span>
          {diagnostics.sampleRate && <span>{(diagnostics.sampleRate / 1000).toFixed(1)} kHz</span>}
        </div>
      </section>

      {loggedIn && (
        <>
          {/* Profile & Photo Uploader */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              profileMutation.mutate();
            }}
            className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold">Profile</h2>
              <button
                type="button"
                onClick={() => navigate('/onboarding')}
                className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Edit Music Tastes
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="group relative rounded-full cursor-pointer focus-visible:ring-2 focus-visible:ring-white/50 outline-none"
                title="Upload profile photo"
                aria-label="Upload profile photo"
              >
                <UserAvatar avatarUrl={avatarUrl} label={firstName || username || 'K'} />
                <span className="absolute inset-0 rounded-full bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                  <Camera className="w-5 h-5 text-white" />
                </span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAvatarFile}
                className="hidden"
              />
              <div className="space-y-2.5 flex-1 min-w-[200px]">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-full bg-white text-black text-xs font-bold hover:bg-white/90 disabled:opacity-50 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    {uploadingAvatar ? 'Uploading...' : 'Upload photo'}
                  </button>
                  {isCustomPhoto && (
                    <button
                      type="button"
                      onClick={() => setAvatarUrl('monogram:#f4f4f5')}
                      className="px-3 h-8 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-xs font-semibold text-white/80 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-brand-muted mr-1">Or badge:</span>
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
              className="px-5 h-10 rounded-full bg-white text-black text-xs font-bold hover:bg-white/90 disabled:opacity-50 cursor-pointer"
            >
              {profileMutation.isPending ? 'Saving...' : 'Save Profile'}
            </button>
          </form>

          {/* Security: Change Password + Sign out all devices */}
          <section className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-brand-muted" /> Security
              </h2>
              <button
                type="button"
                disabled={logoutAllMutation.isPending}
                onClick={() => logoutAllMutation.mutate()}
                className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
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
                className="px-5 h-10 rounded-full bg-white/[0.1] hover:bg-white/[0.16] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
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
            className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 sm:p-5 space-y-3"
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
              className="px-5 h-10 rounded-full bg-white/[0.1] hover:bg-white/[0.16] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              {issueMutation.isPending ? 'Sending...' : 'Send Report'}
            </button>
          </form>

          {/* Danger Zone */}
          <section className="rounded-2xl bg-red-500/[0.04] border border-red-500/20 p-4 sm:p-5 flex items-center justify-between gap-4">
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
              className="shrink-0 inline-flex items-center gap-1.5 px-4 h-10 rounded-full border border-red-500/40 text-red-300 hover:bg-red-500/15 text-xs font-bold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          </section>

          {deleteOpen && (
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setDeleteOpen(false);
              }}
              className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            >
              <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-brand-surface border border-white/[0.1] p-5 pb-8 sm:pb-5 space-y-4 shadow-2xl">
                <div className="mx-auto w-10 h-1 rounded-full bg-white/20 sm:hidden" />
                <h2 className="text-base font-bold text-white">Delete your account?</h2>
                <p className="text-xs text-brand-muted">
                  This cannot be undone. All playlists, likes, and history will be deleted.
                </p>
                {deleteErr && <p className="text-xs text-red-300">{deleteErr}</p>}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDeleteOpen(false)}
                    className="px-4 h-10 rounded-full text-xs font-semibold text-brand-muted hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate()}
                    className="px-5 h-10 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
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
