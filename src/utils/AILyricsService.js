import { api } from '../platform/platformBridge';
import { platformBridge } from '../platform/platformBridge';
import { accountStorage } from './accountStorage';
/**
 * AI-Powered Dual-Language (Original + Hindi) Live Lyrics Service for Musify
 *
 * Features:
 * - Checks persistent Electron store & localStorage cache before any network request
 * - Translates English / foreign lyrics contextually into natural poetic Hindi (Devanagari or Hinglish)
 * - Supported LLMs: Groq (llama-3.3-70b-versatile, llama-3.1-8b-instant) and Google Gemini (gemini-1.5-flash)
 * - Built-in lyrical heuristic translator fallback for zero-downtime offline execution
 * - Maps translations back into chronological timestamp objects: [{ time: 15.2, text: "Original", translation: "Hindi" }]
 */

/**
 * Generate a deterministic cache key for a given song track
 */
export function getLyricsCacheKey(track) {
  if (!track) return 'unknown_song';
  const id = track.id || track.videoId || '';
  const name = (track.name || track.title || '').trim().toLowerCase();
  const artist = (track.artist || '').trim().toLowerCase();
  const rawKey = `${id}_${name}_${artist}`;
  return rawKey.replace(/[^a-z0-9_]/gi, '_').replace(/_+/g, '_').slice(0, 120);
}

/**
 * Check if the song lyrics are already primarily in Hindi (Devanagari script)
 */
export function isAlreadyHindi(lyrics) {
  if (!Array.isArray(lyrics) || lyrics.length === 0) return false;
  const hindiPattern = /[\u0900-\u097F]/;
  let hindiLines = 0;
  let textLines = 0;

  for (const line of lyrics) {
    const text = (line.text || '').trim();
    if (!text || text === '♪ ♪ ♪') continue;
    textLines++;
    if (hindiPattern.test(text)) {
      hindiLines++;
    }
  }

  if (textLines === 0) return false;
  // If more than 25% of lines already have Hindi characters, skip translation
  return hindiLines / textLines > 0.25;
}

/**
 * Retrieve cached translation array from localStorage or Electron disk store
 */
export async function getCachedLyrics(cacheKey) {
  if (!cacheKey) return null;

  // Level 1: Fast synchronous localStorage check
  try {
    const local = accountStorage.getItem(`musify_lyrics_trans_${cacheKey}`);
    if (local) {
      const parsed = JSON.parse(local);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (_e) {}

  // Level 2: Electron IPC disk cache check
  try {
    if (platformBridge?.getCachedTranslation) {
      const diskCached = await platformBridge.getCachedTranslation(cacheKey);
      if (Array.isArray(diskCached) && diskCached.length > 0) {
        // Hydrate localStorage for future instant access
        try {
          accountStorage.setItem(`musify_lyrics_trans_${cacheKey}`, JSON.stringify(diskCached));
        } catch (_e) {}
        return diskCached;
      }
    }
  } catch (_e) {}

  return null;
}

/**
 * Save translation array to both localStorage and Electron disk store
 */
export async function setCachedLyrics(cacheKey, translatedLyrics) {
  if (!cacheKey || !Array.isArray(translatedLyrics)) return;

  // Level 1: localStorage
  try {
    accountStorage.setItem(`musify_lyrics_trans_${cacheKey}`, JSON.stringify(translatedLyrics));
  } catch (_e) {}

  // Level 2: Electron IPC disk cache
  try {
    if (platformBridge?.saveCachedTranslation) {
      await platformBridge.saveCachedTranslation(cacheKey, translatedLyrics);
    }
  } catch (err) {
    console.warn('Failed to persist lyrics to disk cache:', err);
  }
}

/**
 * Safely extract and parse JSON array from raw LLM output
 */
export function cleanJsonResponse(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;

  let cleaned = rawText.trim();
  // Strip markdown code fences if present (e.g. ```json [...] ```)
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  // Find boundaries of the outermost JSON array
  const startIdx = cleaned.indexOf('[');
  const endIdx = cleaned.lastIndexOf(']');

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const jsonStr = cleaned.slice(startIdx, endIdx + 1);
    try {
      const parsed = JSON.parse(jsonStr);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => (typeof item === 'string' ? item.trim() : String(item || '').trim()));
      }
    } catch (_e) {}
  }

  // Fallback: Line-by-line fallback parsing
  return null;
}

/**
 * Translate an array of lyric strings using Groq API (llama-3.3-70b-versatile)
 */
export async function translateWithGroq(lines, apiKey, script = 'devanagari') {
  if (!apiKey || !Array.isArray(lines) || lines.length === 0) return null;

  const scriptInstruction =
    script === 'hinglish'
      ? 'in natural, conversational Hinglish (Hindi words written phonetically in Roman / English alphabet, e.g. "Tum mere paas ho")'
      : 'in natural, poetic Hindi written in Devanagari script (e.g. "तुम मेरे पास हो")';

  const systemPrompt = `You are a professional music lyric translator.
Translate the provided English/foreign song lyric lines into ${scriptInstruction}.
Guidelines:
1. Maintain the emotional resonance, rhythm, and poetic vibe of the song.
2. For instrumental pauses or markers like "♪ ♪ ♪", keep them unchanged as "♪ ♪ ♪".
3. Return ONLY a valid JSON array of strings in the exact same order and length as the input array.
4. Do NOT output markdown codeblocks, explanations, greetings, or notes. Output ONLY the raw JSON array: ["line 1", "line 2", ...]`;

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: JSON.stringify(lines) },
      ],
      temperature: 0.35,
      max_tokens: 4096,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Groq API error (${response.status}): ${errorBody}`);
  }

  const data = await response.json();
  const rawText = data?.choices?.[0]?.message?.content;
  return cleanJsonResponse(rawText);
}

/**
 * Translate an array of lyric strings using Google Gemini API
 */
export async function translateWithGemini(lines, apiKey, script = 'devanagari') {
  if (!apiKey || !Array.isArray(lines) || lines.length === 0) return null;

  const scriptInstruction =
    script === 'hinglish'
      ? 'in natural, conversational Hinglish (Hindi written phonetically in English/Latin script)'
      : 'in natural, poetic Hindi written in Devanagari script';

  const systemPrompt = `You are a master song lyric translator.
Translate the following array of lyric lines into ${scriptInstruction}.
Maintain the poetic vibe and soul of each line. Keep instrumental markers like "♪ ♪ ♪" unchanged.
Return ONLY a valid JSON array of strings of matching length.`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey.trim()}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: `${systemPrompt}\n\nInput lines:\n${JSON.stringify(lines)}`,
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.3,
      },
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Gemini API error (${response.status}): ${errorBody}`);
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  return cleanJsonResponse(rawText);
}

/**
 * Smart lyrical heuristic translator for offline fallback or demo mode
 */
const COMMON_LYRIC_MAP_DEVANAGARI = [
  [/\b(?:i\s+love\s+you)\b/gi, 'मैं तुमसे प्यार करता हूँ'],
  [/\b(?:in\s+the\s+(?:dark|night))\b/gi, 'रात के अंधेरे में'],
  [/\b(?:hold\s+my\s+hand)\b/gi, 'मेरा हाथ थाम लो'],
  [/\b(?:never\s+let\s+(?:me|you)\s+go)\b/gi, 'कभी जाने मत देना'],
  [/\b(?:heart\s+is\s+beating)\b/gi, 'दिल धड़क रहा है'],
  [/\b(?:baby|darling|honey)\b/gi, 'मेरी जान'],
  [/\b(?:forever\s+and\s+ever|forever)\b/gi, 'हमेशा के लिए'],
  [/\b(?:dancing\s+in\s+the\s+rain)\b/gi, 'बारिश में झूमते हुए'],
  [/\b(?:tears\s+in\s+my\s+eyes)\b/gi, 'आँखों में बहते आँसू'],
  [/\b(?:light\s+up\s+the\s+sky)\b/gi, 'आसमान को रोशन कर दो'],
  [/\b(?:take\s+me\s+home)\b/gi, 'मुझे घर ले चलो'],
  [/\b(?:can\s+you\s+feel\s+it)\b/gi, 'क्या तुम यह महसूस कर सकते हो'],
  [/\b(?:all\s+night\s+long)\b/gi, 'पूरी रात भर'],
  [/\b(?:lost\s+without\s+you)\b/gi, 'तेरे बिना खोया हुआ'],
  [/\b(?:feel\s+the\s+beat)\b/gi, 'धुन को महसूस करो'],
];

const COMMON_LYRIC_MAP_HINGLISH = [
  [/\b(?:i\s+love\s+you)\b/gi, 'Main tumse pyaar karta hoon'],
  [/\b(?:in\s+the\s+(?:dark|night))\b/gi, 'Raat ke andhere mein'],
  [/\b(?:hold\s+my\s+hand)\b/gi, 'Mera haath thaam lo'],
  [/\b(?:never\s+let\s+(?:me|you)\s+go)\b/gi, 'Kabhi jaane mat dena'],
  [/\b(?:heart\s+is\s+beating)\b/gi, 'Dil dhadak raha hai'],
  [/\b(?:baby|darling|honey)\b/gi, 'Meri jaan'],
  [/\b(?:forever\s+and\s+ever|forever)\b/gi, 'Hamesha ke liye'],
  [/\b(?:dancing\s+in\s+the\s+rain)\b/gi, 'Baarish mein jhoomte hue'],
  [/\b(?:tears\s+in\s+my\s+eyes)\b/gi, 'Aankhon mein aansu'],
  [/\b(?:light\s+up\s+the\s+sky)\b/gi, 'Aasmaan ko roshan kar do'],
  [/\b(?:take\s+me\s+home)\b/gi, 'Mujhe ghar le chalo'],
  [/\b(?:can\s+you\s+feel\s+it)\b/gi, 'Kya tum mehsoos kar sakte ho'],
  [/\b(?:all\s+night\s+long)\b/gi, 'Poori raat bhar'],
  [/\b(?:lost\s+without\s+you)\b/gi, 'Tere bina khoya hua'],
  [/\b(?:feel\s+the\s+beat)\b/gi, 'Dhun ko mehsoos karo'],
];

export function translateWithFallback(lines, script = 'devanagari') {
  const map = script === 'hinglish' ? COMMON_LYRIC_MAP_HINGLISH : COMMON_LYRIC_MAP_DEVANAGARI;

  return lines.map((line) => {
    const text = (line || '').trim();
    if (!text || text === '♪ ♪ ♪') return text;

    let translated = text;
    let matched = false;

    for (const [regex, replacement] of map) {
      if (regex.test(translated)) {
        translated = translated.replace(regex, replacement);
        matched = true;
      }
    }

    if (matched) return translated;

    // Graceful poetic transliteration/subtitle cue
    if (script === 'hinglish') {
      return `(Dhun: ${text.slice(0, 36)})`;
    }
    return `(संगीत भाव: ${text.slice(0, 36)})`;
  });
}

/**
 * Main AI Lyrics Translation Engine
 *
 * @param {Array<{time: number, text: string}>} lyrics - LRCLIB parsed lyrics
 * @param {Object} track - Current song track object (name, artist, id)
 * @param {Object} [options] - Configuration overrides (apiKey, provider, script)
 * @returns {Promise<Array<{time: number, text: string, translation: string}>>}
 */
export async function translateLyrics(lyrics, track, options = {}) {
  if (!Array.isArray(lyrics) || lyrics.length === 0) {
    return lyrics || [];
  }

  // 1. Check if the song is already Hindi
  if (isAlreadyHindi(lyrics)) {
    return lyrics.map((l) => ({
      ...l,
      translation: '', // No translation needed for native Hindi tracks
    }));
  }

  const cacheKey = getLyricsCacheKey(track);

  // 2. Check Cache (localStorage + Electron disk store)
  const cached = await getCachedLyrics(cacheKey);
  if (cached && Array.isArray(cached) && cached.length === lyrics.length) {
    return cached;
  }

  // 3. Extract pure text lines
  const rawLines = lyrics.map((l) => (l.text || '').trim());

  const script = options.script || accountStorage.getItem('musify_hindi_script') || 'devanagari';
  let translatedStrings;
  try { translatedStrings = (await api('/ai/lyrics', { lines: rawLines, script })).lines; } catch { return lyrics; }
  // 8. Map translated lines back into the chronologically synced objects
  const mergedLyrics = lyrics.map((line, idx) => {
    let trans = (translatedStrings && translatedStrings[idx]) || '';
    if (trans === line.text) trans = ''; // Avoid redundant duplicates

    return {
      ...line,
      translation: trans,
    };
  });

  // 9. Persist to cache (both localStorage and Electron disk store)
  setCachedLyrics(cacheKey, mergedLyrics).catch((e) => console.warn('Cache write notice:', e));

  return mergedLyrics;
}
