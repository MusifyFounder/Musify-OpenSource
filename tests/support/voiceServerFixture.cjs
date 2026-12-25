const http = require('node:http');
const { Server } = require('socket.io');
const { installVoiceSignaling } = require('../../electron/voiceSignaling.cjs');
const server = http.createServer(), io = new Server(server, { cors: { origin: 'http://localhost:5173' } });
const names = { alice: 'Alice', bob: 'Bob', cara: 'Cara', outsider: 'Outsider' };
io.use((socket, next) => {
  const id = socket.handshake.auth.fixtureToken || socket.handshake.auth.sessionToken;
  if (!Object.hasOwn(names, id)) return next(Error('Fixture authentication required'));
  socket.userId = id; socket.user = { name: names[id] }; next();
});
const voice = installVoiceSignaling(io, {
  areFriends: async (a, b) => a !== b && ['alice', 'bob', 'cara'].includes(a) && ['alice', 'bob', 'cara'].includes(b),
  isGroupMember: async (own, room) => room === 'a'.repeat(24) && ['alice', 'bob', 'cara'].includes(own),
});
io.on('connection', socket => { socket.join(socket.userId); voice.attach(socket); });
server.listen(0, '127.0.0.1', () => process.send({ url: `http://127.0.0.1:${server.address().port}` }));
process.on('message', message => { if (message === 'close') { voice.close(); io.close(() => server.close(() => process.exit(0))); } });
