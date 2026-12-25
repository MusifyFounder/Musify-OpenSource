const { isRetiredKey } = require('./retiredIntegrations.mjs');
// App state is public renderer data. Credentials belong exclusively in the vault.
function publicState(value) {
  if (Array.isArray(value)) return value.map(publicState);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !isRetiredKey(key) && !/^(?:access_token|refresh_token|client_secret|accessToken|refreshToken|clientSecret|token)$/.test(key)).map(([key, child]) => [key, publicState(child)]));
}
module.exports = { publicState };
