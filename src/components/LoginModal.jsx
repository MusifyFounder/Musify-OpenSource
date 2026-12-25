import { platform, platformBridge } from '../platform/platformBridge';
import { accountStorage } from '../utils/accountStorage';
import React, { useState, memo } from 'react';
import { X, Mail, Lock, User, ArrowRight } from 'lucide-react';
import appLogo from '../assets/app-logo.png';
import { useAuthStore } from '../store/useAuthStore';

const LoginModal = memo(function LoginModal({ isOpen, onClose, onLoginSuccess }) {
  const [mode, setMode] = useState('providers'); // 'providers' | 'email' | 'register'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authSuccessMsg, setAuthSuccessMsg] = useState(() => sessionStorage.getItem('musify_auth_error') || '');

  // Loopback Google OAuth reactive listener (http://localhost:3456/callback)
  React.useEffect(() => {
    if (platformBridge?.onGoogleAuthSuccess) {
      const unsub = platformBridge.onGoogleAuthSuccess((authPayload) => {
        if (authPayload?.success && authPayload?.profile) {
          useAuthStore.getState().login(authPayload.profile);
          setIsSubmitting(false);
          if (onLoginSuccess) {
            onLoginSuccess(authPayload.profile);
          }
          onClose();
        }
      });
      return unsub;
    }
  }, [onLoginSuccess, onClose]);

  React.useEffect(() => platformBridge?.onGoogleAuthError?.(message => {
    setIsSubmitting(false);
    setAuthSuccessMsg(message);
  }), []);

  if (!isOpen) return null;

  const handleProviderLogin = async provider => {
    setIsSubmitting(true);
    setAuthSuccessMsg(platform.isAndroid ? 'Connecting to Musify cloud. An idle service can take about a minute to wake.' : 'Opening secure sign-in…');
    try { await platformBridge.openProviderAuth(provider); }
    catch (error) { setAuthSuccessMsg(error.message); }
    finally { setIsSubmitting(false); }
  };
  const handleEmailSubmit = async e => {
    e.preventDefault(); setIsSubmitting(true);
    if (platform.isAndroid) setAuthSuccessMsg('Connecting to Musify cloud. An idle service can take about a minute to wake.');
    try { await platformBridge.loginWithPassword({ email: email.trim(), password, name: name.trim() || email.split('@')[0] }, mode === 'register'); }
    catch (error) { setAuthSuccessMsg(error.message); }
    finally { setIsSubmitting(false); }
  };

  const handleGuestContinue = () => {
    accountStorage.setItem('musify_guest_mode', 'true');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/75 animate-fade-in select-none">
      <div
        onClick={(e) => e.stopPropagation()}
        className="login-dialog relative w-full max-w-md max-h-full overflow-y-auto rounded-xl border border-neutral-800 bg-theme-panel p-6 sm:p-8"
      >
        {authSuccessMsg && <p role="status" className="mb-3 text-xs text-neutral-400">{authSuccessMsg}</p>}
        {/* Close button */}
        <button
          onClick={handleGuestContinue}
          className="absolute top-5 right-5 rounded-lg p-2 text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
          title="Continue as Guest"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Brand Header */}
        <div className="text-center space-y-2 mb-6">
          <img
            src={appLogo}
            alt="Musify Logo"
            className="mx-auto h-12 w-12 rounded-lg object-contain border border-neutral-800 bg-neutral-900 p-1"
          />

          <h2 className="text-2xl font-semibold text-white flex items-center justify-center gap-2">
            Musify
          </h2>
          <p className="text-xs text-neutral-400 font-normal max-w-xs mx-auto">
            Sign in to your library
          </p>
        </div>

        {/* View 1: Provider Logins */}
        {mode === 'providers' && (
          <div className="space-y-3">
            {/* 2. Login with Google */}
            <button
              onClick={() =>
                handleProviderLogin('Google')
              }
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-3 py-2.5 px-4 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-white font-medium text-sm transition-colors"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              <span>Login with Google</span>
            </button>

            {/* 5. Login with Email */}
            <button
              onClick={() => setMode('email')}
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-3 py-2.5 px-4 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-300 font-medium text-sm transition-colors"
            >
              <Mail className="h-4 w-4 text-theme-accent" />
              <span>Login with Email</span>
            </button>

            {/* 6. Create New Account */}
            <button
              onClick={() => setMode('register')}
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-2 pt-2 text-xs text-theme-accent hover:underline font-semibold"
            >
              <span>Don't have an account? Create New Account</span>
              <ArrowRight className="h-3 w-3" />
            </button>

            {/* Guest / Skip Option */}
            <div className="pt-2 border-t border-neutral-800 text-center">
              <button
                onClick={handleGuestContinue}
                className="text-xs text-neutral-400 hover:text-white transition-colors"
              >
                Skip for now, continue as Guest
              </button>
            </div>
          </div>
        )}

        {/* View 2 & 3: Email Login / Register Form */}
        {(mode === 'email' || mode === 'register') && (
          <form onSubmit={handleEmailSubmit} className="space-y-4">
            <div className="text-left mb-1">
              <h3 className="text-base font-semibold text-white">
                {mode === 'register' ? 'Create New Account' : 'Login with Email'}
              </h3>
              <p className="text-xs text-neutral-400">
                {mode === 'register'
                  ? 'Save your profile and music library across devices'
                  : 'Enter your email and password'}
              </p>
            </div>

            {mode === 'register' && (
              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-300">Your Full Name</label>
                <div className="relative flex items-center">
                  <User className="absolute left-3.5 h-4 w-4 text-neutral-400" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full rounded-lg bg-neutral-900 border border-neutral-700 pl-10 pr-4 py-2.5 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-500"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-semibold text-neutral-300">Email Address</label>
              <div className="relative flex items-center">
                <Mail className="absolute left-3.5 h-4 w-4 text-neutral-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full rounded-lg bg-neutral-900 border border-neutral-700 pl-10 pr-4 py-2.5 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-neutral-300">Password</label>
              <div className="relative flex items-center">
                <Lock className="absolute left-3.5 h-4 w-4 text-neutral-400" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg bg-neutral-900 border border-neutral-700 pl-10 pr-4 py-2.5 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-500"
                />
              </div>
            </div>

            <div className="pt-2 space-y-2">
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg font-semibold text-sm text-neutral-950 hover:brightness-110 active:brightness-95 transition-colors"
                style={{ backgroundColor: 'var(--theme-accent, #38bdf8)' }}
              >
                {isSubmitting ? (
                  <span>Processing...</span>
                ) : (
                  <>
                    <span>{mode === 'register' ? 'Create Account' : 'Sign In'}</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setMode('providers')}
                className="w-full py-2 text-xs text-neutral-400 hover:text-white transition-colors"
              >
                Back to other login methods
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
});

export default LoginModal;
