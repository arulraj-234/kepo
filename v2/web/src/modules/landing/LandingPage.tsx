import { ArrowRight, Eye, EyeOff, Mic2, Radio, Search, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiRequest, setAuthSession } from '../../shared/api';
import { isDirectGoogleConfigured, isEmbeddedAndroidWebView, startDirectGoogleOAuth } from '../../shared/googleAuth';
import { isOAuthConfigured, signInWithOAuth } from '../../shared/supabase';
import type { User } from '../../shared/types';

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

export function LandingPage({ defaultLoginOpen = false }: { defaultLoginOpen?: boolean }) {
  const navigate = useNavigate();
  const [loginOpen, setLoginOpen] = useState(defaultLoginOpen);
  const [vinylHovered, setVinylHovered] = useState(false);
  const vinylRef = useRef<HTMLDivElement | null>(null);
  const vinylAnimRef = useRef<Animation | null>(null);

  // Smooth Web Animations API spin so hover speeds up/slows down with ZERO angle snap!
  useEffect(() => {
    const el = vinylRef.current;
    if (!el || typeof el.animate !== 'function') return;
    const anim = el.animate(
      [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
      { duration: 28000, iterations: Infinity, easing: 'linear' },
    );
    vinylAnimRef.current = anim;
    return () => {
      anim.cancel();
      vinylAnimRef.current = null;
    };
  }, []);

  useEffect(() => {
    const anim = vinylAnimRef.current;
    if (!anim) return;
    anim.playbackRate = vinylHovered ? 2.6 : 1;
  }, [vinylHovered]);
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleGoogle = async () => {
    setError('');
    try {
      if (isEmbeddedAndroidWebView()) {
        throw new Error(
          'Google blocks sign-in inside embedded Android apps. Sign in with your email/password here instead.'
        );
      }
      if (isDirectGoogleConfigured) {
        startDirectGoogleOAuth();
        return;
      }
      await signInWithOAuth('google');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed');
    }
  };

  useEffect(() => {
    if (defaultLoginOpen) setLoginOpen(true);
  }, [defaultLoginOpen]);

  useEffect(() => {
    if (!loginOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLoginOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loginOpen]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ token: string; user: User }>('/v2/auth/login', {
        method: 'POST',
        body: JSON.stringify({ login_id: loginId, password }),
      });
      setAuthSession(res.token, res.user);
      if (res.user.role === 'admin') navigate('/admin', { replace: true });
      else navigate(res.user.onboarding_completed ? '/discover' : '/onboarding', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#060608] text-[#f4f4f5] relative overflow-x-clip flex flex-col">
      {/* Subtle architectural dark grid + soft neutral radial spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.025) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
          maskImage: 'radial-gradient(ellipse 80% 70% at 60% 45%, #000 30%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 80% 70% at 60% 45%, #000 30%, transparent 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(circle at 72% 48%, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0.015) 32%, transparent 62%)',
        }}
      />

      {/* Minimal Header — single source of truth for navigation */}
      <header
        style={{ paddingTop: 'calc(var(--safe-top) + 1rem)' }}
        className="relative z-20 w-full max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 pb-4 flex items-center justify-between gap-4"
      >
        <Link to="/" className="inline-flex items-center gap-3 shrink-0">
          <img src="/kepo-logo-light.png" alt="Kepo" className="h-9 sm:h-10 w-auto object-contain select-none" />
        </Link>

        <nav className="flex items-center gap-2 sm:gap-3" aria-label="Primary">
          <Link
            to="/search"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-white/70 hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <Search className="w-3.5 h-3.5" /> Search
          </Link>
          <button
            type="button"
            onClick={() => {
              setError('');
              setLoginOpen(true);
            }}
            className="px-4 py-2 rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            Sign In
          </button>
          <Link
            to="/register"
            className="px-4 py-2 rounded-full bg-white text-black hover:bg-white/90 text-xs font-bold transition-colors"
          >
            Get Started
          </Link>
        </nav>
      </header>

      {/* Main Split Hero — zero overlapping text on vinyl, fits cleanly on desktop & mobile */}
      <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 py-8 lg:py-0 flex flex-col-reverse lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] items-center gap-10 lg:gap-12">
        {/* Left: Editorial Copy & Clear Primary CTAs */}
        <div className="w-full max-w-xl text-center lg:text-left space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.05] border border-white/[0.09] text-[11px] font-mono uppercase tracking-[0.16em] text-white/75">
            <span className="w-1.5 h-1.5 rounded-full bg-white" />
            Raw sound · Zero clutter
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight text-white leading-[1.03]">
            Drop the needle on everything.
          </h1>

          <p className="text-sm sm:text-base text-brand-muted leading-relaxed max-w-md mx-auto lg:mx-0">
            Stream Hindi, English, K-Pop, and Indie instantly. Clean playback, synced lyrics, personal playlists, and zero distractions.
          </p>

          <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 pt-1">
            <Link
              to="/discover"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-white text-black text-sm font-bold hover:scale-[1.02] active:scale-[0.98] transition-transform shadow-xl"
            >
              Start Listening <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => {
                setError('');
                setLoginOpen(true);
              }}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              Sign In
            </button>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-xs text-white/60">
            <span className="inline-flex items-center gap-1.5">
              <Mic2 className="w-3.5 h-3.5 text-white/75" /> Synced Lyrics
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-white/75" /> Smart Autoplay
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-white/75" /> Free &amp; Ad-Free
            </span>
          </div>
        </div>

        {/* Right: Clean Spinning Vinyl Showcase (center label stays UPRIGHT & readable!) */}
        <div className="w-full flex items-center justify-center select-none">
          <div
            onMouseEnter={() => setVinylHovered(true)}
            onMouseLeave={() => setVinylHovered(false)}
            className="relative w-[250px] sm:w-[330px] lg:w-[420px] xl:w-[460px] aspect-square flex items-center justify-center"
          >
            {/* Ambient soft halo */}
            <div
              aria-hidden="true"
              className={`absolute inset-4 rounded-full blur-3xl transition-opacity duration-500 ${
                vinylHovered ? 'opacity-30 bg-white/30' : 'opacity-15 bg-white/20'
              }`}
            />

            {/* Rotating grooved vinyl disc (smooth playbackRate change — zero snapping, label stays upright!) */}
            <div
              ref={vinylRef}
              className="absolute inset-0 rounded-full"
              style={{
                background: [
                  'conic-gradient(from 40deg, transparent 0deg, rgba(255,255,255,0.11) 26deg, transparent 58deg, transparent 180deg, rgba(255,255,255,0.09) 210deg, transparent 244deg)',
                  'repeating-radial-gradient(circle at center, #0e0e11 0px, #0e0e11 2px, #19191f 3px, #0a0a0d 4px)',
                ].join(', '),
                boxShadow:
                  '0 0 0 1px rgba(255,255,255,0.10), 0 30px 90px rgba(0,0,0,0.85), inset 0 0 24px rgba(0,0,0,0.65)',
              }}
            >
              <div className="absolute inset-[4%] rounded-full border border-white/[0.08]" />
              <div className="absolute inset-[16%] rounded-full border border-white/[0.06]" />
              <div className="absolute inset-[29%] rounded-full border border-white/[0.05]" />
              <span className="absolute top-[5%] left-1/2 -translate-x-1/2 w-1 h-2.5 rounded-full bg-white/60" />
              <span className="absolute bottom-[5%] left-1/2 -translate-x-1/2 w-1 h-2.5 rounded-full bg-white/60" />
            </div>

            {/* Stationary upright center label */}
            <div
              className="relative z-10 w-[39%] h-[39%] rounded-full bg-[#111114] border border-white/20 flex flex-col items-center justify-center shadow-[inset_0_0_28px_rgba(255,255,255,0.06),0_12px_32px_rgba(0,0,0,0.8)]"
            >
              <div className="absolute inset-2.5 rounded-full border border-dashed border-white/15" />
              <span className="absolute top-3.5 sm:top-4 font-mono text-[7px] sm:text-[8px] tracking-[0.26em] text-white/45 uppercase">
                SIDE A · 33 RPM
              </span>
              <img
                src="/kepo-mark-light.png"
                alt=""
                className="relative w-12 sm:w-16 lg:w-20 h-auto object-contain opacity-95"
              />
              <span className="absolute bottom-3.5 sm:bottom-4 font-mono text-[7px] sm:text-[8px] tracking-[0.28em] text-white/65 uppercase">
                KEPO
              </span>
            </div>
          </div>
        </div>
      </main>

      {/* Clean Minimal Footer */}
      <footer
        style={{ paddingBottom: 'calc(var(--safe-bottom) + 1.25rem)' }}
        className="relative z-10 w-full max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 pt-4 flex flex-wrap items-center justify-between gap-3 text-[11px] text-white/45"
      >
        <div className="flex items-center gap-2.5">
          <div className="flex items-end gap-[2.5px] h-3" aria-hidden="true">
            <span className="w-[2px] h-1.5 bg-white/60 eq-bar" />
            <span className="w-[2px] h-3 bg-white eq-bar" style={{ animationDelay: '0.15s' }} />
            <span className="w-[2px] h-2 bg-white/70 eq-bar" style={{ animationDelay: '0.3s' }} />
          </div>
          <span className="font-mono uppercase tracking-[0.16em]">Stream instant · No noise</span>
        </div>
        <div className="flex items-center gap-4">
          <Link to="/discover" className="hover:text-white transition-colors">Discover</Link>
          <Link to="/search" className="hover:text-white transition-colors">Search</Link>
          <Link to="/register" className="hover:text-white transition-colors">Create Account</Link>
        </div>
      </footer>

      {/* Clean Centered Monochrome Glass Login Modal */}
      {loginOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="kepo-login-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLoginOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-3xl bg-[#111114]/98 text-white border border-white/[0.12] p-7 shadow-2xl space-y-5 animate-blur-fade">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="kepo-login-title" className="text-xl font-bold tracking-tight">Sign in to Kepo</h2>
                <p className="text-xs text-brand-muted mt-1">Sync your likes, playlists, and listening stats.</p>
              </div>
              <button
                type="button"
                onClick={() => setLoginOpen(false)}
                className="p-1.5 rounded-full text-brand-muted hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close sign in dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-xl px-3.5 py-2.5">
                {error}
              </p>
            )}

            {(isDirectGoogleConfigured || isOAuthConfigured) && (
              <>
                <button
                  type="button"
                  onClick={handleGoogle}
                  className="w-full py-2.5 px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.12] text-sm font-semibold text-white flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
                >
                  <GoogleIcon />
                  Continue with Google
                </button>
                <div className="flex items-center gap-3 text-[10px] uppercase tracking-wider text-brand-muted">
                  <span className="h-px flex-1 bg-white/[0.08]" />
                  or
                  <span className="h-px flex-1 bg-white/[0.08]" />
                </div>
              </>
            )}

            <form onSubmit={onSubmit} className="space-y-3">
              <div>
                <label htmlFor="kepo-login-id" className="sr-only">Email or username</label>
                <input
                  id="kepo-login-id"
                  type="text"
                  required
                  autoFocus
                  placeholder="Email or username"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-white/30 transition-colors"
                />
              </div>

              <div className="relative">
                <label htmlFor="kepo-login-pw" className="sr-only">Password</label>
                <input
                  id="kepo-login-pw"
                  type={showPw ? 'text' : 'password'}
                  required
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-4 py-3 pr-10 text-sm text-white outline-none focus:border-white/30 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-brand-muted hover:text-white cursor-pointer"
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-full bg-white text-black text-sm font-bold hover:bg-white/90 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </button>
            </form>

            <p className="text-xs text-brand-muted text-center">
              New to Kepo?{' '}
              <Link to="/register" className="text-white font-semibold hover:underline">
                Create an account
              </Link>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
