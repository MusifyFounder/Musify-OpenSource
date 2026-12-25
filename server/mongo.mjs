import { MongoClient } from 'mongodb';

export async function connectDatabase(env) {
  if (!env.MONGODB_URI) throw new Error('MONGODB_URI is required. No local database fallback is available.');
  const client = new MongoClient(env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const db = client.db(env.MONGODB_DATABASE || undefined);
    const collections = Object.fromEntries(['users', 'sessions', 'libraries', 'oauth', 'providers'].map(name => [name, db.collection(`api_${name}`)]));
    const { users, sessions, libraries, oauth, providers } = collections;
    await Promise.all([
      users.createIndex({ email: 1 }, { unique: true }),
      users.createIndex({ googleSub: 1 }, { unique: true, partialFilterExpression: { googleSub: { $type: 'string' } } }),
      users.createIndex({ username: 1 }, { unique: true, partialFilterExpression: { username: { $type: 'string' } } }),
      sessions.createIndex({ id: 1 }, { unique: true }),
      sessions.createIndex({ hash: 1 }, { unique: true }),
      sessions.createIndex({ usedHashes: 1 }),
      sessions.createIndex({ email: 1 }),
      sessions.createIndex({ expires: 1 }, { expireAfterSeconds: 0 }),
      libraries.createIndex({ email: 1 }, { unique: true }),
      oauth.createIndex({ state: 1 }, { unique: true }),
      oauth.createIndex({ expires: 1 }, { expireAfterSeconds: 0 }),
      providers.createIndex({ email: 1, provider: 1 }, { unique: true }),
    ]);
    return { client, db, collections };
  } catch (error) { await client.close(); throw error; }
}
