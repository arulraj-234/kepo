import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, MessageSquareWarning, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, clearAuthSession, getStoredUser, getToken, setAuthSession } from '../../shared/api';
import { useToast } from '../../shared/ToastContext';
import { EmptyState } from '../../shared/components/StateViews';
import type { User } from '../../shared/types';

const QUALITY_OPTIONS = [
  { id: 'high', label: 'High (320 kbps)', desc: 'Best studio sound quality' },
  { id: 'medium', label: 'Medium (160 kbps)', desc: 'Balanced speed and quality' },
  { id: 'low', label: 'Low (96 kbps)', desc: 'Uses less mobile data' },
  { id: 'auto', label: 'Auto', desc: 'Adapt automatically' },
] as const;

export function SettingsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const loggedIn = Boolean(getToken());
  const user = getStoredUser<User>();

  const [firstName, setFirstName] = useState(user?.first_name || '');
  const [lastName, setLastName] = useState(user?.last_name || '');
  const [quality, setQuality] = useState<string>(user?.streaming_quality || 'high');
  const [profileErr, setProfileErr] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwErr, setPwErr] = useState('');

  const [issueText, setIssueText] = useState('');
  const [issueErr, setIssueErr] = useState('');

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteErr, setDeleteErr] = useState('');

  const profileMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ user: User }>('/v2/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          streaming_quality: quality,
        }),
      }),
    onSuccess: (res) => {
      const token = getToken();
      if (token) setAuthSession(token, res.user);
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

  if (!loggedIn) {
    return (
      <EmptyState
        title="Sign in to manage settings"
        description="Update your profile, audio quality, password, or report an issue."
        actionLabel="Sign in"
        onAction={() => navigate('/login')}
      />
    );
  }

  return (
    <div className="max-w-2xl space-y-8 pb-10 animate-blur-fade">
      <div>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 text-xs text-brand-muted hover:text-white mb-2"
        >
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <h1 className="text-2xl md:text-3xl font-black tracking-tight">Settings</h1>
        {user && (
          <p className="text-xs text-brand-muted mt-1 font-mono">
            @{user.username} · {user.email}
          </p>
        )}
      </div>

      {/* Profile & Audio Quality */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          profileMutation.mutate();
        }}
        className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-5 space-y-4"
      >
        <h2 className="text-base font-bold">Profile &amp; Audio Quality</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

        <div className="space-y-2">
          <p className="text-xs text-brand-muted">Streaming quality</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {QUALITY_OPTIONS.map((opt) => {
              const active = quality === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setQuality(opt.id)}
                  className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors ${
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

        {profileErr && <p className="text-xs text-red-300">{profileErr}</p>}
        <button
          type="submit"
          disabled={profileMutation.isPending}
          className="px-5 py-2 rounded-full bg-white text-black text-xs font-bold hover:bg-white/90 disabled:opacity-50"
        >
          {profileMutation.isPending ? 'Saving...' : 'Save Changes'}
        </button>
      </form>

      {/* Change Password */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          passwordMutation.mutate();
        }}
        className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-5 space-y-4"
      >
        <h2 className="text-base font-bold">Change Password</h2>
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
          className="px-5 py-2 rounded-full bg-white/[0.1] hover:bg-white/[0.16] text-white text-xs font-bold disabled:opacity-50"
        >
          {passwordMutation.isPending ? 'Updating...' : 'Update Password'}
        </button>
      </form>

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
          className="px-5 py-2 rounded-full bg-white/[0.1] hover:bg-white/[0.16] text-white text-xs font-bold disabled:opacity-50"
        >
          {issueMutation.isPending ? 'Sending...' : 'Send Report'}
        </button>
      </form>

      {/* Danger Zone */}
      <section className="rounded-2xl bg-red-500/[0.04] border border-red-500/20 p-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-bold text-red-200">Delete Account</h2>
          <p className="text-xs text-brand-muted mt-0.5">Permanently removes your profile, likes, playlists, and history.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setDeleteErr('');
            setDeleteOpen(true);
          }}
          className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-red-500/40 text-red-300 hover:bg-red-500/15 text-xs font-bold"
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
            <p className="text-xs text-brand-muted">This cannot be undone. All playlists, likes, and history will be deleted.</p>
            {deleteErr && <p className="text-xs text-red-300">{deleteErr}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteOpen(false)}
                className="px-4 py-2 rounded-full text-xs font-semibold text-brand-muted hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate()}
                className="px-5 py-2 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold disabled:opacity-50"
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Delete permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
