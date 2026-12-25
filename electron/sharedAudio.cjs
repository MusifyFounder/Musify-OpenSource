const { randomUUID } = require('node:crypto');
const { once, EventEmitter } = require('node:events');
const { mkdtemp, open, rmdir, unlink } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { PassThrough, Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { isYouTubeMediaUrl, fetchYouTubeAudio } = require('../shared/youtubeAudio.cjs');

const CHUNK_SIZE = 32 * 1024;
const MAX_BYTES = 1024 ** 3;
const MAX_LEASES = 8;
const IDLE_TIMEOUT_MS = 15000;

class AudioSource extends EventEmitter {
  constructor({ streamUrl, mimeType, videoId, httpHeaders }, userAgent, fetchAudio) {
    super();
    this.setMaxListeners(20);
    this.url = streamUrl;
    this.videoId = videoId;
    this.userAgent = httpHeaders?.['User-Agent'] || userAgent;
    this.mimeType = String(mimeType || 'audio/webm').split(';')[0];
    this.fetchAudio = fetchAudio;
    this.abort = new AbortController();
    this.written = 0;
    this.length = null;
    this.finished = false;
  }

  start() {
    this.ready ??= this.open();
    return this.ready;
  }

  async open() {
    const signal = this.abort.signal;
    let timer;
    const renewDeadline = () => {
      clearTimeout(timer);
      timer = setTimeout(() => this.abort.abort(new Error('Audio source timed out')), IDLE_TIMEOUT_MS);
      timer.unref();
    };
    try {
      renewDeadline();
      const upstream = await this.fetchAudio(this.url, { signal, userAgent: this.userAgent });
      const contentLength = Number(upstream.headers.get('content-length'));
      const range = /^bytes 0-(\d+)\/(\d+)$/.exec(upstream.headers.get('content-range') || '');
      const completeRange = upstream.status === 206 && range && Number(range[1]) + 1 === Number(range[2]) && contentLength === Number(range[2]);
      if ((upstream.status !== 200 && !completeRange) || !upstream.body || contentLength > MAX_BYTES) {
        await upstream.body?.cancel();
        throw new Error('YouTube audio is unavailable');
      }

      this.length = contentLength > 0 && Number.isSafeInteger(contentLength) ? contentLength : null;
      const type = upstream.headers.get('content-type')?.split(';')[0];
      if (/^audio\/[a-z0-9.+-]+$/i.test(type || '')) this.mimeType = type;

      this.directory = await mkdtemp(join(tmpdir(), 'musify-audio-'));
      this.filePath = join(this.directory, 'track');
      this.file = await open(this.filePath, 'w+');
      this.pump = pipeline(
        Readable.fromWeb(upstream.body),
        new PassThrough({ highWaterMark: CHUNK_SIZE }),
        async (chunks) => {
          for await (const chunk of chunks) {
            renewDeadline();
            if (this.written + chunk.length > MAX_BYTES) throw new Error('YouTube audio is too large');
            let offset = 0;
            while (offset < chunk.length) {
              const { bytesWritten } = await this.file.write(chunk, offset, chunk.length - offset, this.written);
              if (!bytesWritten) throw new Error('Could not buffer YouTube audio');
              offset += bytesWritten;
              this.written += bytesWritten;
            }
            this.emit('advance');
          }
          if (this.length !== null && this.written !== this.length) throw new Error('Incomplete YouTube audio');
          this.length = this.written;
        },
        { signal }
      ).catch((error) => {
        this.failure = error;
      }).finally(() => {
        clearTimeout(timer);
        this.finished = true;
        this.emit('advance');
      });
    } catch (error) {
      clearTimeout(timer);
      this.abort.abort(error);
      throw error;
    }
  }

  async *read(start, end, signal) {
    let position = start;
    while (position <= end) {
      signal.throwIfAborted();
      if (position >= this.written) {
        if (this.failure) throw this.failure;
        if (this.finished) return;
        await once(this, 'advance', { signal });
        continue;
      }

      const chunk = Buffer.allocUnsafe(Math.min(CHUNK_SIZE, end - position + 1, this.written - position));
      const { bytesRead } = await this.file.read(chunk, 0, chunk.length, position);
      if (!bytesRead) throw new Error('Could not read buffered YouTube audio');
      position += bytesRead;
      yield chunk.subarray(0, bytesRead);
    }
  }

  async close() {
    this.abort.abort();
    await this.ready?.catch(() => {});
    await this.pump;
    await this.file?.close().catch(() => {});
    if (this.filePath) await unlink(this.filePath).catch(() => {});
    if (this.directory) await rmdir(this.directory).catch(() => {});
  }
}

function byteRange(header, length) {
  if (!header || (length === null && header === 'bytes=0-')) {
    return { start: 0, end: length === null ? Infinity : length - 1, partial: false };
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || length === null || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, length - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(length - 1, Number(match[2])) : length - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= length) return null;
  return { start, end, partial: true };
}

class SharedAudio {
  constructor(fetchAudio = fetchYouTubeAudio) {
    this.sources = new Map();
    this.releases = new Set();
    this.fetchAudio = fetchAudio;
  }

  async listen() {
    if (!this.listening) {
      const server = createServer((request, response) => {
        void this.serve(request, response).catch(() => {
          if (response.destroyed) return;
          if (response.headersSent) response.destroy();
          else response.writeHead(502).end();
        });
      });
      this.server = server;
      this.listening = new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
          server.removeListener('error', reject);
          this.host = `127.0.0.1:${server.address().port}`;
          resolve();
        });
      }).catch((error) => {
        this.listening = null;
        throw error;
      });
    }
    await this.listening;
  }

  async open(result, userAgent) {
    if (!isYouTubeMediaUrl(result.streamUrl)) return null;
    await this.listen();
    if (this.sources.size >= MAX_LEASES) {
      const unused = [...this.sources.entries()].find(([, source]) => !source.ready);
      if (!unused) return null;
      void this.release(unused[0]);
    }
    const streamId = randomUUID();
    const localStreamUrl = `http://${this.host}/${streamId}`;
    const source = new AudioSource(result, userAgent, this.fetchAudio);
    source.localStreamUrl = localStreamUrl;
    this.sources.set(streamId, source);
    return { streamId, localStreamUrl };
  }

  getUrl(streamId, videoId) {
    const source = this.sources.get(streamId);
    if (source?.videoId === videoId && source && !source.abort.signal.aborted && !source.failure) {
      return source.localStreamUrl;
    }
    return null;
  }

  release(streamId) {
    const source = this.sources.get(streamId);
    this.sources.delete(streamId);
    if (!source) return Promise.resolve();
    const release = source.close().finally(() => this.releases.delete(release));
    this.releases.add(release);
    return release;
  }

  async releaseAll() {
    await Promise.all([...this.sources.keys()].map((id) => this.release(id)));
  }

  async close() {
    await this.releaseAll();
    await Promise.all(this.releases);
    await this.listening?.catch(() => {});
    this.server?.closeAllConnections();
    this.server?.close();
  }

  async serve(request, response) {
    const source = this.sources.get(request.url.slice(1));
    if (!source || request.headers.host !== this.host) {
      response.writeHead(404).end();
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    const client = new AbortController();
    response.once('close', () => client.abort());
    const signal = AbortSignal.any([client.signal, source.abort.signal]);
    await source.start();
    signal.throwIfAborted();
    const rangeHeader = request.headers.range;
    if (rangeHeader && rangeHeader !== 'bytes=0-' && source.length === null) {
      while (!source.finished) await once(source, 'advance', { signal });
    }
    if (source.failure) throw source.failure;

    const range = byteRange(rangeHeader, source.length);
    const headers = {
      'Content-Type': source.mimeType,
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': 'no-store',
      'Accept-Ranges': 'bytes',
    };
    if (!range) {
      if (source.length !== null) headers['Content-Range'] = `bytes */${source.length}`;
      response.writeHead(416, headers).end();
      return;
    }
    if (source.length !== null) headers['Content-Length'] = range.end - range.start + 1;
    if (range.partial) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${source.length}`;
    response.writeHead(range.partial ? 206 : 200, headers);
    if (request.method === 'HEAD') {
      response.end();
      return;
    }

    // Each reader has its own cursor and backpressure. A paused VC cannot stall the desktop read.
    const output = new PassThrough({ highWaterMark: CHUNK_SIZE });
    await pipeline(source.read(range.start, range.end, signal), output, response, { signal });
  }
}

module.exports = SharedAudio;
module.exports.fetchYouTubeAudio = fetchYouTubeAudio;
