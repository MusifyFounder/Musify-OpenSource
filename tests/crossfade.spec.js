import { test, expect } from '@playwright/test';

for (const completion of ['resolve', 'reject']) {
  test(`a superseded crossfade ${completion} cannot cancel the next fade`, async ({ page }) => {
    page.on('pageerror', error => console.log('Crossfade page error:', error.message));
    await page.goto('/');
    const result = await page.evaluate(async completion => {
      const { default: React } = await import('/node_modules/.vite/deps/react.js');
      const mainSource = await (await fetch('/src/main.jsx')).text();
      const rendererURL = mainSource.match(/from "([^"]*react-dom_client[^"]*)"/)[1];
      const { default: { createRoot } } = await import(rendererURL);
      const { useAudioEnhancements } = await import('/src/hooks/useAudioEnhancements.js');
      const { useAudioPreferences } = await import('/src/services/audioPreferences.js');
      // Follow Vite's current HMR identity so this leases the same store as the hook.
      const hookSource = await (await fetch('/src/hooks/useAudioEnhancements.js')).text();
      const authModule = hookSource.match(/from "([^"]+useAuthStore[^\"]*)"/)[1];
      const { useAuthStore } = await import(authModule);
      const originalAudio = window.Audio, originalGetState = useAuthStore.getState;
      const preferences = useAudioPreferences.getState(), voices = [];
      let advances = 0; const incomingValues = [], incomingRamps = [];
      class DeferredAudio {
        constructor() {
          const audio = new originalAudio(), play = audio.play.bind(audio), pause = audio.pause.bind(audio);
          audio.play = () => {
            if (audio.src !== 'https://example.test/audio') return play();
            voices.push(audio); Object.defineProperty(audio, 'paused', { value: false, configurable: true });
            return new Promise((resolve,reject) => { audio.resolve=resolve; audio.reject=reject; });
          };
          audio.pause = () => { if (audio.src === 'https://example.test/audio') Object.defineProperty(audio, 'paused', { value: true, configurable: true }); else pause(); };
          return audio;
        }
      }
      window.Audio = DeferredAudio;
      const testAuth = { ...originalGetState(), isLoggedIn: true };
      useAuthStore.getState = () => testAuth;
      useAudioPreferences.setState({ crossfade: 3, sleepEndOfTrack: false });
      const param = () => ({ setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
      const audio = Object.assign(new EventTarget(), { src: 'https://example.test/audio', currentTime: 8, duration: 10, volume: 1, playbackRate: 1, paused: false });
      const common = {
        audioElementRef: { current: audio },
        audioCtxRef: { current: { currentTime: 0, createGain: () => ({ gain: param(), connect() {}, disconnect() {} }), createMediaElementSource: () => ({ connect() {}, disconnect() {} }) } },
        preampGainRef: { current: {} }, inputGainRef: { current: { gain: { setValueAtTime:value=>incomingValues.push(value), linearRampToValueAtTime:value=>incomingRamps.push(value), cancelScheduledValues(){} } } },
        isPlaying: true, userQueue: [{ id: 'next' }], queue: [], isRepeat: false,
        handleNext: () => { advances++; }, togglePlay() {}, handlePrevious() {}, seekTo() {}, playTrack() {}, setUserQueue() {},
      };
      function Fixture({ id }) { useAudioEnhancements({ ...common, currentTrack: { id, name: id } }); return null; }
      const container = document.createElement('div'); document.body.append(container);
      const root = createRoot(container);
      const until = async predicate => { const deadline = performance.now() + 10000; while (!predicate()) { if (performance.now() > deadline) throw Error(`Crossfade fixture timed out: voices=${voices.length}, advances=${advances}`); await new Promise(resolve => setTimeout(resolve, 20)); } };
      try {
        root.render(React.createElement(Fixture, { id: 'first' })); await until(() => voices.length === 1);
        root.render(React.createElement(Fixture, { id: 'second' })); await until(() => voices.length === 2);
        voices[0][completion](completion === 'reject' ? Error('Old playback cancelled') : undefined);
        await new Promise(resolve => setTimeout(resolve, 50));
        const newerStillPlaying = !voices[1].paused, before = advances;
        voices[1].resolve(); await until(() => advances > 0);
        root.unmount();
        return { newerStillPlaying, before, advances, cleaned: voices.every(voice => voice.paused), steadyIncoming: incomingValues.every(value=>value===1)&&incomingRamps.length===0 };
      } finally {
        root.unmount(); container.remove(); window.Audio = originalAudio; useAuthStore.getState = originalGetState;
        useAudioPreferences.setState({ crossfade: preferences.crossfade, sleepEndOfTrack: preferences.sleepEndOfTrack });
      }
    }, completion);
    expect(result).toEqual({ newerStillPlaying: true, before: 0, advances: 1, cleaned: true, steadyIncoming: true });
  });
}
