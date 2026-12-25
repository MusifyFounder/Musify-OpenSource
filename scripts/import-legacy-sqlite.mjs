// Explicit, one-time read-only import. Never used by server startup.
import 'dotenv/config';
import { DatabaseSync } from 'node:sqlite';
import { connectDatabase } from '../server/mongo.mjs';

const source = process.argv[2];
if (!source) throw Error('Usage: node scripts/import-legacy-sqlite.mjs <existing-sqlite-file>');
const legacy = new DatabaseSync(source, { readOnly: true });
let mongo;
try {
  mongo = await connectDatabase(process.env);
  const tables = new Set(legacy.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name));
  for (const table of ['users', 'sessions', 'libraries', 'oauth', 'providers']) {
    if (!tables.has(table)) continue;
    let imported = 0;
    for (const row of legacy.prepare(`SELECT * FROM ${table}`).all()) {
      let filter;
      if (table === 'users') {
        filter = { email: row.email };
        row.banned = !!row.banned;
        if (!row.username) delete row.username;
      } else if (table === 'sessions') {
        if (row.expires <= Date.now()) continue;
        filter = { id: row.id };
        row.revoked = !!row.revoked;
        row.expires = new Date(row.expires);
        row.usedHashes = tables.has('used_refresh') ? legacy.prepare('SELECT hash FROM used_refresh WHERE session=?').all(row.id).map(value => value.hash) : [];
      } else if (table === 'oauth') {
        if (row.expires <= Date.now()) continue;
        filter = { state: row.state }; row.expires = new Date(row.expires);
      } else if (table === 'libraries') {
        filter = { email: row.email }; row.value = JSON.parse(row.value);
      } else filter = { email: row.email, provider: row.provider };
      // Existing Atlas records always win; reruns cannot overwrite newer plans or libraries.
      const result = await mongo.collections[table].updateOne(filter, { $setOnInsert: row }, { upsert: true });
      imported += result.upsertedCount;
    }
    console.log(`${table}: ${imported} records imported`);
  }
  console.log('Import finished. Source file retained; verify Atlas data before removing legacy files.');
} finally { legacy.close(); await mongo?.client.close(); }
