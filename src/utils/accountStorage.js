import { platformBridge, platform } from '../platform/platformBridge';
import { Preferences } from '@capacitor/preferences';
// A renderer keeps its account namespace for its entire lifetime, including pending writes.
const session = platformBridge?.accountSession;
const scope = session?.scope || window.sessionStorage.getItem('musify_active_account') || 'guest';
const prefix = 'musify_user_' + scope + ':';
const storage = window.localStorage;
const keys = () => Object.keys(storage).filter(key => key.startsWith(prefix));
export const accountStorage = {
  storageKey: key => prefix + key,
  getItem: key => storage.getItem(prefix + key),
  setItem: (key, value) => { storage.setItem(prefix + key, value); if (platform.isAndroid) void Preferences.set({ key: prefix + key, value: String(value) }); },
  removeItem: key => { storage.removeItem(prefix + key); if (platform.isAndroid) void Preferences.remove({ key: prefix + key }); },
  get length() { return keys().length; },
  key: index => keys()[index]?.slice(prefix.length),
};
