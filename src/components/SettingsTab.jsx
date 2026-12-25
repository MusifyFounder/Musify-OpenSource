import AndroidIslandSettings from './AndroidIslandSettings';
import DiscordPresenceSettings from './DiscordPresenceSettings';
import { AudioControls, ConnectedAccounts } from './NativeFeatures';
import { platformBridge, platform, api } from '../platform/platformBridge';
import { accountStorage } from '../utils/accountStorage';
import React, { useEffect, useState, memo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Settings, Palette, Mic, Cpu, CheckCircle2, Keyboard, Volume2, Languages, Trash2 } from 'lucide-react';
import SurfaceCard from './SurfaceCard';
import AdminDevTools from './AdminDevTools';
import { useSpotify } from '../context/SpotifyContext';
import { useTheme } from '../context/ThemeContext';
import { useVoice } from '../context/VoiceContext';
import { useAudioPreferences } from '../services/audioPreferences';
import { useAuthStore } from '../store/useAuthStore';
import { useSocialStore } from '../store/useSocialStore';

const categories = ['General & Appearance', 'Audio & Playback', 'Video & Lyrics', 'Voice & Integrations', 'Account & Security', 'About & Diagnostics'];

const SettingsTab = memo(function SettingsTab() {
  const {
    isAuthenticated,
    userProfile,
    getAudioDiagnostics,
    audioCacheStats,
    clearAudioCache,
    fxState,
    resetFx,
    is8DActive,
    toggle8DAudio,
  } = useSpotify();

  const {
    accentColor,
    presets,
    selectPreset,
    setCustomColor,
  } = useTheme();

  const { isAlwaysListening, toggleAlwaysListening } = useVoice();
  const { canUseCustomColors, canAccessTab } = useAuthStore(useShallow((state) => ({
    canUseCustomColors: state.canUseCustomColors,
    canAccessTab: state.canAccessTab,
  })));

  const [category, setCategory] = useState(categories[0]);
  const [videoQuality, setVideoQuality] = useState(() => accountStorage.getItem('video-quality') || 'auto');
  const [apiHealth, setApiHealth] = useState('Checking');
  const [androidDiagnostics, setAndroidDiagnostics] = useState(null);
  const [diagnosticRevision, refreshDiagnostics] = React.useReducer(value => value + 1, 0);
  const [copyStatus, setCopyStatus] = useState('');
  const socketConnected = useSocialStore(state => state.isConnected);
  const audioReport = category === categories[5] && platform.isAndroid ? getAudioDiagnostics() : {};
  const diagnosticReport = { ...androidDiagnostics, ...audioReport,
    'Socket.io': socketConnected ? 'Connected' : !platformBridge.socialUrl ? 'Not configured' : !isAuthenticated ? 'Sign-in required' : 'Disconnected',
  };
  const [sessionAction, setSessionAction] = useState('');
  const [resetConfirm, setResetConfirm] = useState(false);
  const [cacheStats, setCacheStats] = useState({ entries: 0, bytes: 0 });
  useEffect(() => { if (category === categories[1]) setCacheStats(audioCacheStats()); }, [category, audioCacheStats]);
  useEffect(() => {
    if (category !== categories[5]) return;
    if (platform.isAndroid) {
      const controller = new AbortController();
      setAndroidDiagnostics(null);
      platformBridge.getAndroidDiagnostics(AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]))
        .then(report => { if (!controller.signal.aborted) setAndroidDiagnostics(report); })
        .catch(() => { if (!controller.signal.aborted) setAndroidDiagnostics({ 'Health probe': 'Unavailable' }); });
      return () => controller.abort();
    }
    if (!platformBridge.apiUrl) return;
    let live = true;
    fetch(platformBridge.apiUrl + '/health', { signal: AbortSignal.timeout(5000) })
      .then(response => { if (live) setApiHealth(response.ok ? 'Available' : 'Unavailable'); })
      .catch(() => { if (live) setApiHealth('Unavailable'); });
    return () => { live = false; };
  }, [category, diagnosticRevision]);
  const [colorDraft, setColorDraft] = useState(null);
  const [gcStatus, setGcStatus] = useState(null);
  const [voiceShortcut, setVoiceShortcut] = useState('Alt+Space');
  const [isRecordingShortcut, setIsRecordingShortcut] = useState(false);
  const [shortcutSavedFeedback, setShortcutSavedFeedback] = useState(false);

  // AI Lyrics Translation Settings
  const [hindiScript, setHindiScript] = useState(() => accountStorage.getItem('musify_hindi_script') || 'devanagari');
  const [aiSettingsSaved, setAiSettingsSaved] = useState(false);
  const [cacheClearMsg, setCacheClearMsg] = useState('');

  const saveAiSettings = () => {
    accountStorage.removeItem('musify_groq_api_key');
    accountStorage.removeItem('musify_gemini_api_key');
    accountStorage.setItem('musify_hindi_script', hindiScript);
    setAiSettingsSaved(true);
    setTimeout(() => setAiSettingsSaved(false), 2500);
  };

  const handleClearLyricsCache = async () => {
    try {
      if (platformBridge?.clearCachedTranslations) {
        await platformBridge.clearCachedTranslations();
      }
      // Also clear localStorage translation keys
      for (let i = accountStorage.length - 1; i >= 0; i--) {
        const k = accountStorage.key(i);
        if (k && k.startsWith('musify_lyrics_trans_')) {
          accountStorage.removeItem(k);
        }
      }
      setCacheClearMsg('Lyrics cache cleared successfully!');
      setTimeout(() => setCacheClearMsg(''), 3000);
    } catch (err) {
      setCacheClearMsg('Error clearing cache');
    }
  };

  useEffect(() => {
    if (platformBridge?.getVoiceShortcut) {
      platformBridge.getVoiceShortcut().then((sc) => {
        if (sc) setVoiceShortcut(sc);
      }).catch(() => {});
    }
  }, []);

  const saveVoiceShortcut = async (combo) => {
    setVoiceShortcut(combo);
    if (platformBridge?.setVoiceShortcut) {
      try {
        await platformBridge.setVoiceShortcut(combo);
        setShortcutSavedFeedback(true);
        setTimeout(() => setShortcutSavedFeedback(false), 2500);
      } catch (err) {
        console.error('Failed to save voice shortcut:', err);
      }
    }
  };

  const handleShortcutKeyDown = (e) => {
    e.preventDefault();
    e.stopPropagation();

    const parts = [];
    if (e.altKey) parts.push('Alt');
    if (e.ctrlKey) parts.push('Ctrl');
    if (e.shiftKey) parts.push('Shift');
    if (e.metaKey) parts.push('Meta');

    let key = e.key;
    if (key === ' ') key = 'Space';

    if (['Alt', 'Control', 'Shift', 'Meta'].includes(key)) {
      return;
    }

    const formattedKey = key.length === 1 ? key.toUpperCase() : key;
    if (!parts.includes(formattedKey)) {
      parts.push(formattedKey);
    }

    const combo = parts.join('+');
    saveVoiceShortcut(combo);
    setIsRecordingShortcut(false);
  };

  const handleTriggerGc = async () => {
    if (platformBridge?.triggerGc) {
      const res = await platformBridge.triggerGc();
      setGcStatus(res?.success ? 'RAM successfully collected & freed!' : 'Garbage collection triggered');
      setTimeout(() => setGcStatus(null), 3000);
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[#0e0e10] p-4 space-y-6 sm:p-8">
      {/* Settings Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold text-white flex items-center gap-2">
            Settings
            <Settings className="h-5 w-5 text-theme-accent" />
          </h2>
          <p className="text-sm text-neutral-400 font-normal">
            Appearance, playback, and your account
          </p>
        </div>

        {platform.isElectron && category === categories[5] && <>
        {/* Manual GC / RAM Optimization Button */}
        <button
          onClick={handleTriggerGc}
          className="flex items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-800 hover:bg-neutral-700 px-3 py-2 text-xs font-medium text-neutral-300 hover:text-white transition-colors"
          title="Force Chromium/Node Garbage Collection"
        >
          <Cpu className="h-4 w-4 text-theme-accent" />
          <span>{gcStatus || 'Optimize RAM'}</span>
        </button></>}
      </div>

      <div className="flex flex-col gap-6 lg:flex-row">
        <nav aria-label="Settings categories" className="flex gap-2 overflow-x-auto pb-2 lg:w-56 lg:shrink-0 lg:flex-col lg:overflow-visible">
          {categories.map(item => <button key={item} type="button" aria-current={category === item ? 'page' : undefined} onClick={() => setCategory(item)} className={`shrink-0 rounded-lg border px-4 py-3 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${category === item ? 'border-white/20 bg-[#1c1c21] text-white' : 'border-transparent text-zinc-400 hover:bg-[#141417] hover:text-white'}`}>{item}</button>)}
        </nav>
        <div className="min-w-0 flex-1 space-y-6 border-t border-white/[0.08] pt-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
          <h3 className="text-lg font-medium text-white">{category}</h3>
          {category === categories[0] && <div className="space-y-6">      {platform.isAndroid && <AndroidIslandSettings/>}
      <div className="space-y-4">
        <h3 className="text-sm font-semibold text-neutral-300 flex items-center gap-2">
          <Palette className="h-4 w-4 text-theme-accent" />
          Appearance
        </h3>

        <div>
          <div>
            <SurfaceCard className="p-6 space-y-4 border border-neutral-800 bg-theme-panel">
              <div>
                <span className="text-xs font-semibold text-neutral-300">Accent color</span>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Updates accent color across controls, sliders, and active tabs
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => selectPreset(preset)}
                    className="flex items-center gap-2.5 rounded-lg border border-neutral-700 bg-neutral-900 p-2.5 text-left transition-colors hover:bg-neutral-800"
                    style={{
                      borderColor: accentColor.toLowerCase() === preset.hex.toLowerCase() ? preset.hex : undefined,
                    }}
                  >
                    <span
                      className="h-5 w-5 shrink-0 rounded"
                      style={{ backgroundColor: preset.hex }}
                    />
                    <span className="text-xs font-semibold text-neutral-200 truncate">
                      {preset.name}
                    </span>
                  </button>
                ))}
              </div>

              {canUseCustomColors() ? (
                <div className="flex items-center gap-3 pt-2">
                  <span className="text-xs font-medium text-neutral-300">Custom Hex:</span>
                  <input
                    aria-label="Custom accent color"
                    type="color"
                    value={accentColor}
                    onChange={(e) => setCustomColor(e.target.value)}
                    className="h-8 w-12 rounded cursor-pointer bg-transparent border-0"
                  />
                  <input
                    type="text"
                    aria-label="Accent hex code"
                    value={colorDraft ?? accentColor}
                    maxLength={7}
                    onChange={(e) => setColorDraft(e.target.value)}
                    onBlur={() => {
                      if (colorDraft) setCustomColor(colorDraft.trim());
                      setColorDraft(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.target.blur();
                    }}
                    className="w-24 rounded-lg bg-neutral-900 border border-neutral-700 px-2 py-1 text-xs tabular-nums text-white text-center"
                  />
                </div>
              ) : (
                <div className="flex items-center gap-2 pt-2 text-[11px] text-neutral-400">
                  <span className="rounded-md bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                    Budget Plan
                  </span>
                  <span>Custom colors are available with Pro and Musify.</span>
                </div>
              )}
            </SurfaceCard>
          </div>


        </div>
      </div>

</div>}
          {category === categories[1] && <div className="space-y-6"><AudioControls />
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-5 text-sm text-zinc-300"><span>Resolved audio cache · {cacheStats.entries} tracks{cacheStats.bytes ? ` · ${(cacheStats.bytes / 1048576).toFixed(1)} MB reported` : ''}</span><button type="button" onClick={() => { clearAudioCache(); setCacheStats(audioCacheStats()); }} className="rounded-lg border border-white/10 px-3 py-2 text-white hover:bg-white/5">Clear Audio Cache</button></div>      {canAccessTab('remixer') && <div className="settings-row"><span>Equalizer & Audio Remixer<small>{fxState?.presetName || 'Flat / Studio'} · {fxState?.isEnabled ? 'effects enabled' : 'bypassed'}</small></span><button className="quiet-button" onClick={() => window.dispatchEvent(new CustomEvent('musify:navigate', {detail:{tab:'remixer'}}))}>Open Remixer</button></div>}
</div>}
          {category === categories[2] && <div className="space-y-6">
            <label className="flex items-center justify-between gap-4 border-b border-white/[0.08] py-4 text-sm text-zinc-300">Default video quality
              <select className="rounded-lg border border-white/10 bg-[#1c1c21] px-3 py-2 text-white" value={videoQuality} onChange={event => { setVideoQuality(event.target.value); accountStorage.setItem('video-quality', event.target.value); }}>
                {['auto','1440p','1080p','720p','480p','360p'].map(value => <option key={value} value={value}>{value === 'auto' ? 'Auto' : value}</option>)}
              </select>
            </label>
            <p className="text-sm text-zinc-400">Lyrics follow the live playback clock. Choose a translation script below when Voice Agent access is enabled.</p>
            {canAccessTab('voiceAgent') && <div className="space-y-4">          {/* AI Dual-Language Lyrics Translation (Groq & Gemini) */}
          <SurfaceCard className="p-6 space-y-6 border border-neutral-800 bg-theme-panel">
            <div className="flex items-center justify-between border-b border-neutral-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-neutral-800 border border-neutral-700 text-amber-400">
                  <Languages className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-white flex items-center gap-2">
                    AI Dual-Language Live Lyrics
                    <span className="rounded-full px-2 py-0.5 text-[10px] font-medium bg-neutral-800 text-amber-300 border border-neutral-700">
                      Groq + Gemini
                    </span>
                  </h3>
                  <p className="text-xs text-neutral-400">
                    Translates non-Hindi song lyrics contextually into natural Hindi directly below original lines
                  </p>
                </div>
              </div>

              {aiSettingsSaved && (
                <span className="flex items-center gap-1.5 text-xs text-emerald-400 font-medium">
                  <CheckCircle2 className="h-4 w-4" />
                  Settings Saved
                </span>
              )}
            </div>

            <div className="space-y-4">
              {/* Script Selection */}
              <div>
                <label className="block text-xs font-semibold text-neutral-300 mb-2">
                  Preferred Hindi Script Format:
                </label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setHindiScript('devanagari')}
                    className={`flex-1 p-3 rounded-lg border text-left transition-colors ${
                      hindiScript === 'devanagari'
                        ? 'bg-neutral-800 border-amber-500/40 text-white'
                        : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                    }`}
                  >
                    <div className="font-semibold text-sm">देवनागरी (Devanagari)</div>
                    <div className="text-[11px] text-neutral-400 mt-0.5">
                      Traditional Hindi script: "तुम मेरे पास हो"
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setHindiScript('hinglish')}
                    className={`flex-1 p-3 rounded-lg border text-left transition-colors ${
                      hindiScript === 'hinglish'
                        ? 'bg-neutral-800 border-amber-500/40 text-white'
                        : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                    }`}
                  >
                    <div className="font-semibold text-sm">Hinglish (Roman Script)</div>
                    <div className="text-[11px] text-neutral-400 mt-0.5">
                      Conversational English alphabet: "Tum mere paas ho"
                    </div>
                  </button>
                </div>
              </div>

              <p className="text-sm text-neutral-400">Translation is provided by your Musify server.</p>
              {/* Actions: Save & Clear Cache */}
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={handleClearLyricsCache}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs text-neutral-400 hover:text-rose-400 hover:bg-rose-500/10 border border-neutral-700 hover:border-rose-500/20 transition-colors"
                  title="Clear all stored lyric translations to re-translate"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear Lyrics Cache
                </button>

                <div className="flex items-center gap-3">
                  {cacheClearMsg && (
                    <span className="text-xs text-rose-300 tabular-nums animate-fade-in">{cacheClearMsg}</span>
                  )}
                  <button
                    type="button"
                    onClick={saveAiSettings}
                    className="px-5 py-2 rounded-lg text-xs font-semibold text-neutral-950 hover:brightness-110 active:brightness-95 transition"
                    style={{ backgroundColor: 'var(--theme-accent, #38bdf8)' }}
                  >
                    Save AI Settings
                  </button>
                </div>
              </div>
            </div>
          </SurfaceCard>
</div>}
          </div>}
          {category === categories[3] && <div className="space-y-6"><DiscordPresenceSettings />      {/* Section 5: Voice Engine Settings (Musify Tier Only) */}
      {canAccessTab('voiceAgent') && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-neutral-200 flex items-center gap-2">
            <Mic className="h-4 w-4 text-theme-accent" />
            Voice Engine & Push-to-Talk (PTT) Configuration
          </h3>

          <SurfaceCard className="p-6 space-y-6 border border-neutral-800 bg-theme-panel">
            {/* Global Push-To-Talk Shortcut Field */}
            {platform.isElectron && <div className="p-4 rounded-lg bg-neutral-900 border border-neutral-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-semibold text-white flex items-center gap-2">
                    <Keyboard className="h-4 w-4 text-theme-accent" />
                    Voice Shortcut (Hold to Talk)
                  </h4>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Hold this global key combination anywhere in Windows to speak. Musify will search YouTube and stream your track instantly.
                  </p>
                </div>

                {shortcutSavedFeedback && (
                  <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-neutral-800 border border-emerald-500/40 text-emerald-300 text-xs font-medium animate-fade-in">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Saved to JSON</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <div
                  tabIndex={0}
                  onKeyDown={isRecordingShortcut ? handleShortcutKeyDown : undefined}
                  className={`relative flex-1 rounded-lg px-4 py-2.5 text-xs tabular-nums font-semibold flex items-center justify-between transition-colors outline-none ${
                    isRecordingShortcut
                      ? 'border-2 border-theme-accent bg-neutral-800 text-white'
                      : 'border border-neutral-700 bg-neutral-900 text-neutral-200'
                  }`}
                >
                  <span>
                    {isRecordingShortcut ? 'Press shortcut keys now (e.g. Alt+Space or F8)...' : voiceShortcut}
                  </span>
                  <span className="text-[10px] text-neutral-400 font-medium">
                    {isRecordingShortcut ? 'Listening for input' : 'Active Shortcut'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setIsRecordingShortcut(!isRecordingShortcut)}
                    className={`rounded-lg px-4 py-2.5 text-xs font-semibold transition hover:brightness-110 active:brightness-95  ${
                      isRecordingShortcut
                        ? 'bg-neutral-800 text-rose-400 border border-rose-500/30 hover:bg-neutral-700'
                        : 'text-neutral-950 font-semibold'
                    }`}
                    style={!isRecordingShortcut ? { backgroundColor: 'var(--theme-accent)' } : {}}
                  >
                    {isRecordingShortcut ? 'Cancel' : 'Record Shortcut'}
                  </button>
                </div>
              </div>

              {/* Quick Presets */}
              <div className="flex items-center gap-2 pt-1 flex-wrap">
                <span className="text-[10px] font-medium text-neutral-400">Presets:</span>
                {['Alt+Space', 'Ctrl+Space', 'Alt+V', 'F8'].map((preset) => (
                  <button
                    key={preset}
                    onClick={() => saveVoiceShortcut(preset)}
                    className={`px-2.5 py-1 rounded-lg text-xs tabular-nums font-medium border transition-colors ${
                      voiceShortcut.toLowerCase() === preset.toLowerCase()
                        ? 'bg-neutral-800 border-theme-accent text-theme-accent'
                        : 'bg-neutral-900 border-neutral-700 text-neutral-400 hover:text-white hover:bg-neutral-850'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            }
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {/* Task 4: Always Listening Mode (Wake Word) Toggle */}
              <div className="flex items-center justify-between p-3.5 rounded-lg bg-neutral-900 border border-neutral-800">
                <div className="pr-2">
                  <h4 className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Volume2 className="h-3.5 w-3.5 text-theme-accent" />
                    Always Listening Mode (Wake Word)
                  </h4>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Infinite listening loop. Say <span className="text-theme-accent font-semibold tabular-nums">"Musify play [song]"</span> hands-free.
                  </p>
                </div>
                <button
                  onClick={toggleAlwaysListening}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-out ${
                    isAlwaysListening ? 'bg-theme-accent' : 'bg-neutral-700'
                  }`}
                  title="Toggle Always Listening Wake Word Mode"
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white  ring-0 transition duration-200 ease-out ${
                      isAlwaysListening ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-lg bg-neutral-900 border border-neutral-800">
                <div>
                  <h4 className="text-xs font-semibold text-white">Agent Output Mode</h4>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Silent voice control: replies render directly into the 3D Chat UI
                  </p>
                </div>
                <span className="rounded-full px-2.5 py-1 text-[10px] font-medium bg-neutral-800 text-neutral-300 border border-neutral-700">
                  Text-Only
                </span>
              </div>
            </div>
          </SurfaceCard>

        </div>
      )}
</div>}
          {category === categories[4] && <div className="space-y-6">
            <div className="space-y-3 border-b border-white/[0.08] pb-5 text-sm text-zinc-300"><p>{userProfile?.email || 'Guest'} · {userProfile?.provider === 'google' ? 'Google' : userProfile?.provider === 'email' ? 'Email' : 'Local session'}</p><p>Active on this device{userProfile?.lastLoginAt ? ` · Last sign-in ${new Date(userProfile.lastLoginAt).toLocaleString()}` : ''}</p></div>
            {isAuthenticated && <div className="flex flex-wrap gap-3"><button type="button" className="rounded-lg border border-white/10 px-4 py-2 text-white" onClick={() => void platformBridge.logout()}>Sign Out</button><button type="button" className="rounded-lg border border-white/10 px-4 py-2 text-white" onClick={async () => { try { await api('/auth/revoke-all', {}); await platformBridge.logout(); } catch (error) { setSessionAction(error.message); } }}>Sign Out Everywhere</button></div>}
            {sessionAction && <p role="alert" className="text-sm text-rose-300">{sessionAction}</p>}      {/* Administrator plan controls */}
      <AdminDevTools />

      <ConnectedAccounts />

</div>}
          {category === categories[5] && <div className="space-y-5 text-sm text-zinc-300">
            {platform.isAndroid ? <>
              {!androidDiagnostics && <p role="status">Checking device and services…</p>}
              <dl className="divide-y divide-white/[0.08]">{Object.entries(diagnosticReport).map(([label, value]) =>
                <div key={label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 py-2">
                  <dt className="text-zinc-400">{label}</dt><dd className="break-words">{value}</dd>
                </div>)}</dl>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="quiet-button" onClick={() => refreshDiagnostics()}>Refresh diagnostics</button>
                <button type="button" className="quiet-button" onClick={async () => {
                  try {
                    const report = { ...diagnosticReport, ...getAudioDiagnostics() };
                    await navigator.clipboard.writeText(Object.entries(report).map(([label, value]) => label + ': ' + value).join('\n'));
                    setCopyStatus('Diagnostics copied');
                  } catch { setCopyStatus('Clipboard unavailable'); }
                }}>Copy diagnostics</button>
              </div>
              {copyStatus && <p role="status">{copyStatus}</p>}
            </> : <>
              <div className="border-b border-white/[0.08] pb-4">Musify 1.0.0 · {platform.isElectron ? 'Windows Desktop' : 'Web'}</div>
              <div className="border-b border-white/[0.08] pb-4">Cloud API · {platformBridge.apiUrl ? apiHealth : 'Not configured'}</div>
            </>}
            <button type="button" className="rounded-lg border border-white/10 px-4 py-2 text-white" onClick={() => setResetConfirm(true)}>Reset Settings to Default</button>
          </div>}
        </div>
      </div>
      {resetConfirm && <div role="presentation" className="fixed inset-0 z-[300] flex items-center justify-center bg-black/70 p-4"><div role="dialog" aria-modal="true" aria-labelledby="reset-settings-title" className="w-full max-w-sm rounded-xl border border-white/10 bg-[#1c1c21] p-6 text-white"><h3 id="reset-settings-title" className="text-lg font-medium">Reset settings?</h3><p className="mt-2 text-sm text-zinc-400">This restores appearance, audio effects, video quality, and lyrics preferences for this account.</p><div className="mt-6 flex justify-end gap-3"><button type="button" onClick={() => setResetConfirm(false)} className="rounded-lg border border-white/10 px-4 py-2">Cancel</button><button type="button" onClick={() => { selectPreset(presets[0]); resetFx(); if (is8DActive) toggle8DAudio(); useAudioPreferences.getState().setCrossfade(0); useAudioPreferences.getState().resetEQ(); useAudioPreferences.getState().setEQEnabled(false); accountStorage.removeItem('video-quality'); accountStorage.removeItem('musify_hindi_script'); setHindiScript('devanagari'); setVideoQuality('auto'); if (isAlwaysListening) toggleAlwaysListening(); setResetConfirm(false); }} className="rounded-lg bg-white px-4 py-2 text-black">Reset</button></div></div></div>}
    </div>
  );
});

export default SettingsTab;
