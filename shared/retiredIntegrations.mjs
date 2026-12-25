// Compatibility cleanup only: removed integrations never hydrate into app state.
export const isRetiredKey = key => /discord|direct[-_]?broadcast|windows[-_]?broadcast|vb[-_]?cable|^broadcast(?:Options|Music|Mic|Device|Status)/i.test(key);
export function cleanRetiredState(value) {
  if (Array.isArray(value)) return value.map(cleanRetiredState);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !isRetiredKey(key)).map(([key, child]) => [key, cleanRetiredState(child)]));
}
