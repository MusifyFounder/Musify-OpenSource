import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { createLyricsResolver } from '../shared/lyricsResolver.mjs';
export { createLyricsResolver, rankLyrics } from '../shared/lyricsResolver.mjs';
export function installLyrics(app, options) {
  const resolve = createLyricsResolver(options);
  app.get('/lyrics', rateLimit({ windowMs: 60000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }), async (req, res) => {
    const input = z.object({ title: z.string().trim().min(1).max(300), artist: z.string().max(200).default(''), duration: z.coerce.number().min(0).max(36000).default(0), videoId: z.string().regex(/^[\w-]{11}$/).optional() }).parse(req.query);
    res.set('Cache-Control', 'private, max-age=300').json(await resolve(input));
  });
}
