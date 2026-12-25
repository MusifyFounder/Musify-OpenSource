import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRetiredState, isRetiredKey } from '../shared/retiredIntegrations.mjs';
import { parseVoiceCommand } from '../src/services/voiceCommands.mjs';
import { publicProfile } from '../server/security.mjs';
import { createRequire } from 'node:module';
const { publicState } = createRequire(import.meta.url)('../shared/clientState.cjs');

test('old integration state is discarded without altering either account library or secure session', () => {
  const saved = { accessToken: 'secure-session', profile: { email: 'a@example.test', discordUserId: '123456789012345678' }, discordStatus: 'on', playlists: [{ name: 'Discord by Artist', tracks: [{ id: 'one', name: 'One' }] }], preferences: { discordClientId: 'old', volume: .4 } };
  const clean = cleanRetiredState(saved);
  assert.deepEqual(clean, { accessToken: 'secure-session', profile: { email: 'a@example.test' }, playlists: saved.playlists, preferences: { volume: .4 } });
  assert.equal(publicState(saved).accessToken, undefined);
  assert(isRetiredKey('musify_user_account-b:direct-broadcast'));
  assert(!isRetiredKey('musify_user_account-b:audio-preferences'));
  assert(!Object.hasOwn(publicProfile({ email: 'a@example.test', tier: 'pro', discordUserId: 'old' }), 'discordUserId'));
  for (const text of ['Musify discord broadcast on', 'start broadcast', 'stop broadcast', 'connect discord']) assert.equal(parseVoiceCommand(text).type, 'unknown');
});
