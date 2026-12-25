import { execFileSync } from 'node:child_process';
import { posix as path } from 'node:path';

// Inspect the Git index so a clean file on disk cannot disguise a staged secret.
// Read the blobs in one batch. Never print matched lines or environment values.
const git = (args, input) => execFileSync('git', args, { input, maxBuffer: 64 * 1024 * 1024 });
const index = git(['ls-files', '-s', '-z']).toString().split('\0').filter(Boolean).map(row => {
  const split = row.indexOf('\t');
  const [mode, oid, stage] = row.slice(0, split).split(' ');
  if (stage !== '0' || !['100644', '100755'].includes(mode)) throw Error('Unexpected index entry. Review staged files.');
  return { oid, name: row.slice(split + 1) };
});
const files = new Set(index.map(entry => entry.name));
const errors = [];
for (const name of ['README.md', 'LICENSE', 'SECURITY.md', 'CONTRIBUTING.md', '.env.example', 'package-lock.json']) {
  if (!files.has(name)) errors.push('Missing ' + name);
}
const blocked = /(^|\/)(?:\.env(?:\..*)?|\.npmrc|server\/data|social_data\.json|google-services\.json|local\.properties|node_modules|release|releases|dist|test-results[^/]*|runtime-config\.json|protected-main\.cjs|.*\.(?:apk|aab|exe|p12|pfx|pem|jks|key|keystore|sqlite3?|db|log))(?:\/|$)/i;
const signatures = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /mongodb(?:\+srv)?:\/\/[^/\s]+:[^/\s]+@/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[\w]{40,}|AIza[\w-]{35}|sk-(?:proj-)?[\w-]{28,}|gsk_[\w-]{28,})/,
  /\bupi:\/\/pay\?/i,
  /[A-Z]:\\Users\\[^\\\s]+\\/i,
];
const data = git(['cat-file', '--batch'], index.map(e => e.oid).join('\n') + '\n');
let offset = 0;
for (const { name } of index) {
  const end = data.indexOf(10, offset);
  const [, type, size] = data.toString('ascii', offset, end).split(' ');
  if (type !== 'blob') throw Error('Cannot inspect staged object.');
  const bytes = data.subarray(end + 1, end + 1 + Number(size));
  offset = end + 2 + Number(size);
  if (name !== '.env.example' && blocked.test(name)) errors.push('Private or generated path: ' + name);
  if (bytes.includes(0)) continue;
  const text = bytes.toString();
  if (signatures.some(pattern => pattern.test(text))) errors.push('Sensitive pattern in ' + name);
  if (name === '.env.example') {
    const populated = text.split(/\r?\n/).some(line => /^(?:\w*(?:SECRET|PASSWORD|_KEY|COOKIE|KEYSTORE_PATH)|MONGODB_URI|MUSIFY_ADMIN_EMAIL)=[ \t]*[^\s#]/.test(line));
    if (populated) errors.push('Use empty placeholders for private settings.');
  }
  if (name === 'package.json' || name === 'package-lock.json') {
    const json = JSON.parse(text);
    if ((json.packages?.[''] || json).license !== 'MIT') errors.push('Check license in ' + name);
  }
  if (!name.endsWith('.md')) continue;
  for (const [, link] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|#)/.test(link)) continue;
    const target = path.join(path.dirname(name), decodeURIComponent(link.split('#')[0]));
    if (!files.has(target) && !index.some(file => file.name.startsWith(target + '/'))) {
      errors.push('Broken local link in ' + name + ' to ' + target);
    }
  }
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Checked ' + files.size + ' indexed files. Review binary assets and history separately.');
}
