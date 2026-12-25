const { createServer } = require('node:http');
const { randomBytes } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
let server, endpoint;
async function getEmbedHost() {
  if (!endpoint) endpoint = new Promise((resolve, reject) => {
    const token = randomBytes(32).toString('hex');
    server = createServer(async (request, response) => {
      if (request.headers.host !== `127.0.0.1:${request.socket.localPort}` || !['GET', 'HEAD'].includes(request.method)) { response.writeHead(404).end(); return; }
      const script = request.url === `/${token}/player.js`, document = request.url === `/${token}/`;
      if (!script && !document) { response.writeHead(404).end(); return; }
      const headers = { 'Content-Type': script ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Content-Security-Policy': "default-src 'none'; script-src 'self' https://www.youtube.com https://s.ytimg.com; style-src 'unsafe-inline'; frame-src https://www.youtube.com; connect-src https:; img-src https: data:; base-uri 'none'; form-action 'none'; object-src 'none'" };
      try {
        const body = script ? await readFile(join(__dirname, '../shared/iframeBridge.js')) : '<!doctype html><html><head><meta name="viewport" content="width=device-width"><style>html,body,#player,iframe{margin:0;border:0;width:100%;height:100%;background:#000;overflow:hidden}</style></head><body><div id="player"></div><script src="player.js"></script></body></html>';
        if (response.destroyed) return;
        response.writeHead(200, headers).end(request.method === 'HEAD' ? undefined : body);
      } catch { if (!response.destroyed && !response.headersSent) response.writeHead(500).end(); }
    });
    server.once('error', error => { endpoint = null; reject(error); });
    server.listen(0, '127.0.0.1', () => { const origin = `http://127.0.0.1:${server.address().port}`; resolve({ origin, url: `${origin}/${token}/` }); });
  });
  return endpoint;
}
async function closeEmbedHost() { const active = server; endpoint = null; server = null; if (active) { active.closeAllConnections(); await new Promise(resolve => active.close(resolve)); } }
module.exports = { getEmbedHost, closeEmbedHost };
