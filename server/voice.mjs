import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { publicProfile } from './security.mjs';

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });
export function validateVoiceAudio(value) {
  const input = z.object({ audio: z.string().min(60).max(900000).regex(/^[A-Za-z0-9+/]+={0,2}$/), mimeType: z.literal('audio/wav') }).strict().parse(value);
  const bytes = Buffer.from(input.audio, 'base64');
  if (bytes.length < 44 || bytes.length > 640044 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE' || bytes.toString('ascii', 36, 40) !== 'data' || bytes.readUInt16LE(20) !== 1 || bytes.readUInt16LE(22) !== 1 || bytes.readUInt32LE(24) !== 16000 || bytes.readUInt16LE(34) !== 16 || bytes.readUInt32LE(40) !== bytes.length - 44 || (bytes.length - 44) % 2) throw fail(400, 'Send a mono 16 kHz PCM WAV utterance, up to 20 seconds.');
  return bytes;
}
export function createTranscriber(env, fetcher = fetch) {
  return async bytes => {
    const providers = [env.GROQ_API_KEY && { name: 'Groq', key: env.GROQ_API_KEY, url: 'https://api.groq.com/openai/v1/audio/transcriptions', model: 'whisper-large-v3-turbo' }, env.OPENAI_API_KEY && { name: 'OpenAI', key: env.OPENAI_API_KEY, url: 'https://api.openai.com/v1/audio/transcriptions', model: 'whisper-1' }].filter(Boolean);
    if (!providers.length) throw fail(503, 'Cloud speech is not configured. Use browser speech recognition or ask the administrator to configure a speech provider.');
    let energy = 0; for (let i = 44; i < bytes.length; i += 2) energy += (bytes.readInt16LE(i) / 32768) ** 2;
    if (bytes.length < 6444 || Math.sqrt(energy / Math.max(1, (bytes.length - 44) / 2)) < .001) return { text: '' };
    let detail = '';
    for (const provider of providers) {
      try {
        const form = new FormData(); form.set('file', new Blob([bytes], { type: 'audio/wav' }), 'voice.wav');
        form.set('model', provider.model); form.set('response_format', 'json'); form.set('temperature', '0');
        form.set('prompt', 'Musify music commands. Hindi, Hinglish and Indian English song and artist names.');
        const response = await fetcher(provider.url, { method: 'POST', headers: { Authorization: `Bearer ${provider.key}` }, body: form, signal: AbortSignal.timeout(15000) });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw Error(`${provider.name} speech HTTP ${response.status}: ${typeof body.error?.message === 'string' ? body.error.message : 'service unavailable'}`);
        return { text: typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : '', provider: provider.name };
      } catch (error) {
        detail = String(error.message).replace(/[\x00-\x1f]/g, ' ');
        for (const key of [env.GROQ_API_KEY, env.OPENAI_API_KEY].filter(Boolean)) detail = detail.split(key).join('[redacted]');
        detail = detail.slice(0, 400); console.warn('[Voice transcription]', detail);
      }
    }
    throw fail(502, `${detail || 'Speech service unavailable.'} Try again or use browser speech.`);
  };
}
export function installVoice(app, auth, env) {
  const allowed = user => publicProfile(user).subscriptionTier === 'musify';
  const transcribe = createTranscriber(env);
  app.get('/voice/capabilities', auth, (req, res) => res.set('Cache-Control', 'no-store').json({ cloud: !!(env.GROQ_API_KEY || env.OPENAI_API_KEY) && allowed(req.user), configured: !!(env.GROQ_API_KEY || env.OPENAI_API_KEY), language: 'auto', maxSeconds: 20 }));
  app.post('/voice/transcribe', auth, rateLimit({ windowMs: 60000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false }), async (req, res) => {
    if (!allowed(req.user)) return res.status(403).json({ error: 'Musify plan required for cloud Voice Agent transcription. Browser controls remain available.' });
    res.set('Cache-Control', 'no-store');
    res.json(await transcribe(validateVoiceAudio(req.body)));
  });
}
