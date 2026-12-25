export async function initializeOwnership({ users, libraries, providers }) {
  for (const collection of [libraries, providers]) {
    for await (const row of collection.find({ ownerId: { $exists: false } }, { projection: { _id: 1, email: 1 } })) {
      const user = await users.findOne({ email: row.email }, { projection: { _id: 1 } });
      if (user) await collection.updateOne({ _id: row._id, ownerId: { $exists: false } }, { $set: { ownerId: user._id } });
    }
  }
  await libraries.createIndex({ ownerId: 1 }, { unique: true, partialFilterExpression: { ownerId: { $type: 'objectId' } } });
  await providers.createIndex({ ownerId: 1, provider: 1 }, { unique: true, partialFilterExpression: { ownerId: { $type: 'objectId' } } });
}
export const ownedLibrary = (value, user) => ({
  playlists: (value.playlists || []).map(p => ({ ...p, ownerId: String(user._id) })),
  likedSongs: (value.likedSongs || []).map(t => ({ ...t, ownerId: String(user._id) })),
  recentlyPlayed: (value.recentlyPlayed || []).slice(0, 200).map(t => ({ ...t, ownerId: String(user._id) })),
});
export async function mergeSpotifyLibrary(libraries, user, imported, fullSync = true) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await libraries.findOne({ ownerId: user._id });
    const old = row?.value || {}, ids = new Set(imported.playlists.map(p => p.id)), preserve = new Set(imported.preserveIds || []);
    const value = ownedLibrary({ ...old,
      playlists: [...(old.playlists || []).filter(p => !ids.has(p.id) && !(fullSync && p.importProvider === 'spotify' && !preserve.has(p.id))), ...imported.playlists],
      likedSongs: [...new Map([...(old.likedSongs || []).filter(t => !(fullSync && t.importProvider === 'spotify-liked')), ...imported.likedSongs].map(t => [t.id, t])).values()],
    }, user);
    try {
      const result = await libraries.updateOne({ email: user.email, ownerId: user._id, revision: row?.revision || 0 }, { $set: { value, ownerId: user._id }, $inc: { revision: 1 } }, { upsert: !row });
      if (result.matchedCount || result.upsertedCount) return { value, revision: (row?.revision || 0) + 1 };
    } catch (error) { if (error.code !== 11000) throw error; }
  }
  throw Object.assign(new Error('Library changed during Spotify sync. Retry the import.'), { status: 409 });
}
