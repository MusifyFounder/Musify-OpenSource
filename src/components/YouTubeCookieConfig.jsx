import { platformBridge } from '../platform/platformBridge';
import { accountStorage } from '../utils/accountStorage';
import React, { useState, useEffect, useCallback, memo } from 'react';
import { Key, ShieldCheck, Check, Trash2, Eye, EyeOff, Info, HelpCircle } from 'lucide-react';
import SurfaceCard from './SurfaceCard';

const YouTubeCookieConfig = memo(function YouTubeCookieConfig() {
  const [cookieInput, setCookieInput] = useState('');
  const [hasSavedCookie, setHasSavedCookie] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  // Fetch initial cookie status on mount
  useEffect(() => {
    if (platformBridge?.getCookie) {
      platformBridge.getCookie().then((status) => {
        if (status?.hasCookie) {
          setHasSavedCookie(true);
        }
      }).catch(() => {});
    } else if (platformBridge?.getYouTubeCookieStatus) {
      platformBridge.getYouTubeCookieStatus().then((status) => {
        if (status?.hasCookie) {
          setHasSavedCookie(true);
        }
      }).catch(() => {});
    }

    if (platformBridge?.onYouTubeAuthExpired) {
      const unsub = platformBridge.onYouTubeAuthExpired((data) => {
        setStatusMsg({
          type: 'error',
          text: 'YouTube session expired or rejected. Please update your cookie string.',
        });
        setHasSavedCookie(false);
      });
      return unsub;
    }
  }, []);

  const handleSave = useCallback(async (e) => {
    e.preventDefault();
    if (!cookieInput.trim()) return;

    setIsSaving(true);
    setStatusMsg(null);

    try {
      const saveFn = platformBridge?.saveCookie || platformBridge?.saveYouTubeCookie;
      if (saveFn) {
        const res = await saveFn(cookieInput.trim());
        if (res?.success) {
          setIsSaved(true);
          setHasSavedCookie(true);
          setCookieInput('');
          setStatusMsg({
            type: 'success',
            text: 'YouTube session cookie saved and injected into audio engine successfully!',
          });
          setTimeout(() => setIsSaved(false), 2500);
        } else {
          setStatusMsg({
            type: 'error',
            text: res?.error || 'Failed to save cookie to local configuration.',
          });
        }
      } else {
        // Fallback for browser testing
        accountStorage.setItem('musify_yt_cookie', cookieInput.trim());
        setIsSaved(true);
        setHasSavedCookie(true);
        setCookieInput('');
        setTimeout(() => setIsSaved(false), 2500);
      }
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.message || 'Error saving session cookie.',
      });
    } finally {
      setIsSaving(false);
    }
  }, [cookieInput]);

  const handleClear = useCallback(async () => {
    try {
      if (platformBridge?.clearYouTubeCookie) {
        await platformBridge.clearYouTubeCookie();
      }
      accountStorage.removeItem('musify_yt_cookie');
      setHasSavedCookie(false);
      setCookieInput('');
      setStatusMsg({
        type: 'info',
        text: 'YouTube session cookie removed. Engine running in anonymous mode.',
      });
      setTimeout(() => setStatusMsg(null), 3000);
    } catch (err) {
      console.warn('Error clearing cookie:', err);
    }
  }, []);

  return (
    <SurfaceCard className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Key className="h-4 w-4 text-theme-accent" />
          <span className="text-xs font-semibold text-slate-300">
            YouTube Cookie (For Unrestricted Playback)
          </span>
        </div>

        {/* Status Badge */}
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] tabular-nums font-medium ${
            hasSavedCookie
              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
              : 'bg-neutral-800 text-neutral-400 border border-neutral-700'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              hasSavedCookie ? 'bg-emerald-500' : 'bg-neutral-600'
            }`}
          />
          {hasSavedCookie ? 'Authenticated (Active)' : 'Not Configured (Anonymous)'}
        </span>
      </div>

      <p className="text-[11px] text-neutral-400 leading-relaxed">
        Paste your YouTube account cookie string (e.g., <code className="text-neutral-300 bg-neutral-800 px-1 py-0.5 rounded">SID=...; HSID=...;</code>). This is securely stored in your local <code className="text-neutral-300 bg-neutral-800 px-1 py-0.5 rounded">settings.json</code> and injected into all background audio requests to eliminate 403 errors and rate limits.
      </p>

      {statusMsg && (
        <div
          className={`rounded-lg p-3 text-xs flex items-center gap-2 border ${
            statusMsg.type === 'success'
              ? 'bg-neutral-800 border-emerald-500/30 text-emerald-300'
              : statusMsg.type === 'info'
              ? 'bg-neutral-800 border-neutral-700 text-neutral-200'
              : 'bg-neutral-800 border-rose-500/30 text-rose-300'
          }`}
        >
          <Info className="h-4 w-4 shrink-0" />
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Input & Action Buttons */}
      <form onSubmit={handleSave} className="space-y-3">
        <label htmlFor="yt-cookie-input" className="block text-xs font-semibold text-neutral-200">
          YouTube Cookie (For Unrestricted Playback)
        </label>
        <div className="relative">
          <input
            id="yt-cookie-input"
            type={showPassword ? 'text' : 'password'}
            placeholder={
              hasSavedCookie
                ? '•••••••••••••••••••••••••••••••••••••••• (Cookie Active - Paste new to update)'
                : 'Paste YouTube Cookie (SID=...; HSID=...) for unrestricted playback...'
            }
            value={cookieInput}
            onChange={(e) => setCookieInput(e.target.value)}
            className="w-full rounded-lg bg-neutral-900 border border-neutral-700 px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 tabular-nums focus:border-neutral-500 focus:outline-none pr-10"
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-3 top-2.5 text-neutral-400 hover:text-neutral-200 transition-colors"
            title={showPassword ? 'Hide Cookie' : 'Show Cookie'}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={isSaving || !cookieInput.trim()}
              className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-neutral-950 transition hover:brightness-110 active:brightness-95 disabled:opacity-50 disabled:pointer-events-none"
              style={{
                backgroundColor: 'var(--theme-accent)',
              }}
            >
              {isSaved ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Saved!
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {isSaving ? 'Saving...' : 'Save Cookie'}
                </>
              )}
            </button>

            {hasSavedCookie && (
              <button
                type="button"
                onClick={handleClear}
                className="flex items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-800 hover:bg-neutral-700 px-3 py-2 text-xs font-medium text-neutral-300 hover:text-white transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                Clear
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowGuide(!showGuide)}
            className="flex items-center gap-1 text-[11px] text-theme-accent hover:underline font-medium"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            {showGuide ? 'Hide Cookie Guide' : 'How to find your cookie'}
          </button>
        </div>
      </form>

      {/* Helpful Collapsible Guide */}
      {showGuide && (
        <div className="rounded-lg bg-neutral-900 border border-neutral-800 p-3.5 text-[11px] text-neutral-300 space-y-1.5">
          <p className="font-semibold text-white">How to copy your YouTube Cookie:</p>
          <ol className="list-decimal list-inside space-y-1 text-neutral-400">
            <li>Open YouTube in your browser and log into your account.</li>
            <li>Press <kbd className="px-1 py-0.5 rounded bg-neutral-800 text-white tabular-nums">F12</kbd> (DevTools) and go to the <strong className="text-neutral-200">Network</strong> tab.</li>
            <li>Refresh the page or click any video.</li>
            <li>Click on any request to <code className="text-theme-accent">youtube.com</code>, go to <strong className="text-neutral-200">Headers</strong>, scroll to <strong className="text-neutral-200">Request Headers</strong>, and copy the value of the <strong className="text-neutral-200">Cookie</strong> header.</li>
            <li>Paste it into the field above and click <strong className="text-neutral-200">Save Cookie</strong>.</li>
          </ol>
        </div>
      )}
    </SurfaceCard>
  );
});

export default YouTubeCookieConfig;
