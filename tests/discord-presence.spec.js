import { test, expect } from '@playwright/test';

test('presence sync publishes controls immediately, avoids progress polling and cleans up', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-25T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-11-25T00:01:00Z'));
  await page.route('**/__rpc_presence_fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' }));
  await page.addInitScript(() => {
    window.presenceUpdates = [];
    window.electronAPI = { updateDiscordPresence: async payload => { window.presenceUpdates.push(payload); } };
  });
  await page.goto('/__rpc_presence_fixture');
  await page.evaluate(async () => {
    const hookSource = await (await fetch('/src/hooks/useDiscordPresence.js')).text();
    const reactURL = hookSource.match(/from "([^"]*react\.js[^"]*)"/)[1];
    const { default: React } = await import(reactURL);
    const mainSource = await (await fetch('/src/main.jsx')).text();
    const rendererURL = mainSource.match(/from "([^"]*react-dom_client[^"]*)"/)[1];
    const { default: ReactDOM } = await import(rendererURL);
    const { useDiscordPresence } = await import('/src/hooks/useDiscordPresence.js');
    window.presenceAudio = Object.assign(new EventTarget(), { currentTime: 42, duration: 240 });
    function Fixture() {
      const [props, setProps] = React.useState({ currentTrack: { id: 'one', name: 'First song', artist: 'Artist', thumbnail: 'https://i.scdn.co/first' }, isPlaying: true });
      const audioElementRef = React.useRef(window.presenceAudio);
      window.setPresenceProps = changes => setProps(previous => ({ ...previous, ...changes }));
      useDiscordPresence({ ...props, audioElementRef });
      return null;
    }
    window.presenceRoot = ReactDOM.createRoot(document.getElementById('root'));
    window.presenceRoot.render(React.createElement(Fixture));
  });
  await expect.poll(() => page.evaluate(() => window.presenceUpdates.length)).toBeGreaterThan(0);
  await page.evaluate(() => { window.presenceUpdates = []; window.presenceAudio.currentTime = 57; });
  await page.clock.runFor(14999);
  expect(await page.evaluate(() => window.presenceUpdates)).toEqual([]);
  await page.clock.runFor(1);
  expect(await page.evaluate(() => window.presenceUpdates)).toEqual([]);

  await page.evaluate(() => window.setPresenceProps({ isPlaying: false }));
  await expect.poll(() => page.evaluate(() => window.presenceUpdates.at(-1)?.playing)).toBe(false);
  const pausedCount = await page.evaluate(() => window.presenceUpdates.length);
  await page.clock.runFor(30000);
  expect(await page.evaluate(() => window.presenceUpdates.length)).toBe(pausedCount);

  await page.evaluate(() => {
    window.presenceAudio.currentTime = 0;
    window.presenceAudio.dispatchEvent(new Event('seeking'));
  });
  expect(await page.evaluate(() => window.presenceUpdates.at(-1).currentTime)).toBe(0);
  await page.evaluate(() => window.setPresenceProps({ currentTrack: { id: 'two', name: 'Second song', artist: 'Other artist' } }));
  await expect.poll(() => page.evaluate(() => window.presenceUpdates.at(-1)?.title)).toBe('Second song');

  await page.evaluate(() => window.setPresenceProps({ currentTrack: null }));
  await expect.poll(() => page.evaluate(() => window.presenceUpdates.at(-1)?.title)).toBe('');
  const idleCount = await page.evaluate(() => window.presenceUpdates.length);
  await page.clock.runFor(30000);
  expect(await page.evaluate(() => window.presenceUpdates.length)).toBe(idleCount);
  await page.evaluate(() => window.presenceRoot.unmount());
  await page.evaluate(() => window.presenceAudio.dispatchEvent(new Event('seeking')));
  await page.clock.runFor(30000);
  expect(await page.evaluate(() => window.presenceUpdates.length)).toBe(idleCount);
});
