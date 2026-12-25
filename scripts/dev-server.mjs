import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');
import 'dotenv/config';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createServer } from '../server/index.mjs';
import { stopResolverProcesses } from '../server/ytDlp.mjs';
import { startSocial } from '../server/integrations.mjs';
const path = new URL('../server/data/development-secrets.json', import.meta.url);
if (!process.env.JWT_SECRET || !process.env.TOKEN_ENCRYPTION_KEY) {
  mkdirSync(new URL('../server/data/', import.meta.url), { recursive: true });
  if (!existsSync(path)) writeFileSync(path, JSON.stringify({ JWT_SECRET: randomBytes(48).toString('base64url'), TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64') }));
  const secrets = JSON.parse(readFileSync(path));
  process.env.JWT_SECRET ||= secrets.JWT_SECRET;
  process.env.TOKEN_ENCRYPTION_KEY ||= secrets.TOKEN_ENCRYPTION_KEY;
}
const serverState = await createServer();
const { app, verifySession } = serverState;
void startSocial(process.env, verifySession).catch(() => console.warn('Social service unavailable. Check the server MongoDB configuration.'));
const listener = app.listen(8787, '127.0.0.1', () => console.log('Development API ready on 127.0.0.1:8787'));

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  void Promise.allSettled([stopResolverProcesses(), serverState.close()]).finally(() => { listener.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1500).unref(); });
});
