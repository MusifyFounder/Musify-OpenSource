const fs = require('node:fs');
const path = require('node:path');
function writeWindowsConfig() {
  const root = path.resolve(__dirname, '..');
  require('dotenv').config({ quiet: true });
  const apiUrl = process.env.MUSIFY_API_URL || process.env.VITE_API_URL || 'http://127.0.0.1:8787';
  const url = new URL(apiUrl);
  if (url.username || url.password || url.search || url.hash) throw Error('Only a public API URL is allowed.');
  if (process.env.MUSIFY_RELEASE === '1' && !apiUrl.startsWith('https://')) throw Error('Set MUSIFY_API_URL and VITE_API_URL to the deployed HTTPS service before releasing.');
  fs.writeFileSync(path.join(root, 'electron/runtime-config.json'), JSON.stringify({ apiUrl, richPresenceClientId: process.env.DISCORD_RPC_CLIENT_ID || require('../electron/discordRpc.cjs').DEFAULT_CLIENT_ID }));

}
module.exports = writeWindowsConfig;
if (require.main === module) writeWindowsConfig();
