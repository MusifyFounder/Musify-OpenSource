const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');
const { validatePresence, activityFor, createDiscordPresence } = require('../electron/discordRpc.cjs');
const payload = (overrides = {}) => ({ title: 'Song', artist: 'Artist', cover: 'https://i.scdn.co/song', currentTime: 42, duration: 240, playing: true, ...overrides });

test('installed RPC serializer sends native Listening activity with song timestamps and artwork', async () => {
  const { ClientUser } = require('@xhayper/discord-rpc');
  let sent;
  const user = new ClientUser({ request: async (command, args) => { sent = { command, args }; return { data: {} }; } }, { id: '123456789012345678', username: 'Fixture', discriminator: '0', avatar: null });
  const snapshot = validatePresence(payload());
  const started = Date.now() - 100000;
  const activity = activityFor(snapshot, started);
  await user.setActivity(activity);
  assert.equal(sent.command, 'SET_ACTIVITY'); assert.equal(sent.args.activity.type, 2);
  assert(sent.args.activity.timestamps.start < Date.now()); assert(sent.args.activity.timestamps.end > Date.now());
  assert.equal(sent.args.activity.assets.large_image, payload().cover);
  assert.equal(sent.args.activity.buttons, undefined);
});

test('Listening activity follows playing, paused, seek and idle states without text progress bars', () => {
  const snapshot = { ...validatePresence(payload()), observedAt: 5000000 };
  const activity = activityFor(snapshot, 123, 5000000);
  assert.equal(activity.type,2); assert.equal(activity.startTimestamp,4958000); assert.equal(activity.endTimestamp,5198000);
  assert.equal(activity.state,'Artist'); assert.equal(activity.largeImageKey,payload().cover);
  const paused=activityFor({...snapshot,playing:false},123,5100000);
  assert.equal(paused.details,'Song'); assert.equal(paused.state,'Paused • Artist');
  assert(!Object.hasOwn(paused,'startTimestamp')); assert(!Object.hasOwn(paused,'endTimestamp'));
  assert.equal(paused.largeImageKey,payload().cover); assert.equal(paused.smallImageKey,'musify_logo');
  const seek=activityFor({...snapshot,currentTime:180,filterMode:'Bass Boost'},123,5000000);
  assert.equal(seek.startTimestamp,4820000); assert.equal(seek.endTimestamp,5060000); assert.equal(seek.state,'Artist • Bass Boost');
  const idle=activityFor(null,123); assert.equal(idle.details,'Musify'); assert.equal(idle.state,'Browsing & Discovering Music'); assert.equal(idle.startTimestamp,123); assert(!Object.hasOwn(idle,'endTimestamp'));
  const long=activityFor({...snapshot,title:'🎵'.repeat(200)},123,5000000); assert.equal(Array.from(long.details).length,128);assert(!long.details.includes('\ufffd'));
  assert.equal(validatePresence(payload({cover:'file:///private/token'})).cover,'');
  for(const invalid of [payload({currentTime:NaN}),payload({duration:-1}),payload({userId:'other'}),payload({playing:'yes'})]) assert.throws(()=>validatePresence(invalid));
});

test('RPC coalesces seek bursts, reconnects silently, clears on disable and cancels retries on quit', async () => {
  const clients = [], activities = [], statuses = [];
  const started = Date.now() - 100000;
  const service = createDiscordPresence({ sessionStartedAt: started, clientId: '123456789012345678', retryMs: 20, throttleMs: 35, onStatus: s => statuses.push(s), createClient: () => {
    const client = new EventEmitter(); clients.push(client);
    client.login = async () => { if (clients.length === 1) throw Error('Discord closed'); };
    client.user = { setActivity: async value => activities.push(value), clearActivity: async () => { client.cleared = true; } };
    client.destroy = async () => { client.destroyed = true; };
    return client;
  } });
  try {
    service.start(); service.update(payload()); await wait(65);
    assert(service.status().connected); assert.equal(clients.length, 2);
    activities.length = 0;
    for (let i = 0; i < 20; i++) service.update(payload({ currentTime: 100 + i }));
    await wait(60); assert(activities.length <= 2 && activities.length > 0);
    const latest = activities.at(-1); assert(latest.endTimestamp > latest.startTimestamp); assert.equal(latest.type,2);
    assert.equal(latest.state, 'Artist');
    await service.setEnabled(false); assert(clients.at(-1).cleared); assert(clients.at(-1).destroyed);
    const count = clients.length; await wait(55); assert.equal(clients.length, count);
    await service.setEnabled(true); await wait(15); assert(service.status().connected);
    service.reset(); await wait(45); assert.equal(activities.at(-1).details, 'Musify');
  } finally { await service.close(); }
  const count = clients.length; await wait(45); assert.equal(clients.length, count);
  assert(statuses.some(s => s.connected)); assert(!service.status().connected);
});
