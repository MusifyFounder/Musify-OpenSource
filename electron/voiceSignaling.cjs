const { randomUUID, createHmac } = require('node:crypto');
const VOICE_EVENTS = new Set(['call:initiate', 'call:respond', 'call:end', 'vc:join', 'vc:leave', 'vc:offer', 'vc:answer', 'vc:ice-candidate', 'vc:state-update']);
function voiceIceServers(env = process.env) {
  const servers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  const urls = String(env.TURN_URLS || '').split(',').map(value => value.trim()).filter(value => /^turns?:[^\s]+$/.test(value));
  if (urls.length) {
    const username = env.TURN_SECRET ? `${Math.floor(Date.now() / 1000) + 900}:musify` : env.TURN_USERNAME;
    const credential = env.TURN_SECRET ? createHmac('sha1', env.TURN_SECRET).update(username).digest('base64') : env.TURN_PASSWORD;
    if (username && credential) servers.push({ urls, username, credential });
  }
  return servers;
}
function installVoiceSignaling(io, { areFriends, isGroupMember, iceServers = () => voiceIceServers() }) {
  const rooms = new Map(), calls = new Map(), membership = new Map();
  const participant = socket => ({ socketId: socket.id, userId: socket.userId, name: socket.user?.customDisplayName || socket.user?.name || 'Listener', avatar: socket.user?.picture || '', isMuted: false, isDeafened: false, isSpeaking: false });
  const peers = roomId => [...(rooms.get(roomId)?.values() || [])].map(value => value.profile);
  const publish = roomId => { for (const entry of rooms.get(roomId)?.values() || []) entry.socket.emit('vc:peers', { roomId, peers: peers(roomId) }); };
  const allowed = async (socket, roomId) => {
    const call = calls.get(roomId);
    if (call) return call.accepted && [call.callerSocketId, call.acceptedSocketId].includes(socket.id);
    return typeof roomId === 'string' && /^[a-f\d]{24}$/i.test(roomId) && await isGroupMember(socket.userId, roomId);
  };
  const end = (roomId, reason) => {
    const call = calls.get(roomId); if (!call) return;
    clearTimeout(call.timer); calls.delete(roomId);
    for (const id of new Set([call.callerSocketId, call.acceptedSocketId, ...(io.sockets.adapter.rooms.get(call.targetUserId) || [])])) {
      const socket = io.sockets.sockets.get(id); if (socket) { socket.emit('call:ended', { roomId, reason }); if (membership.get(id) === roomId) leave(socket, false); }
    }
  };
  function leave(socket, endDirect = true) {
    const roomId = membership.get(socket.id); if (!roomId) return;
    membership.delete(socket.id); rooms.get(roomId)?.delete(socket.id);
    if (!rooms.get(roomId)?.size) rooms.delete(roomId);
    socket.leave('voice:' + roomId); publish(roomId);
    if (endDirect && calls.has(roomId)) end(roomId, 'Call ended');
  }
  function attach(socket) {
    const handle = (event, action) => socket.on(event, async (payload = {}, ack) => {
      try { const result = await action(payload); if (typeof ack === 'function') ack({ success: true, ...result }); }
      catch (error) { if (typeof ack === 'function') ack({ success: false, error: error.message }); else socket.emit('vc:error', { error: error.message }); }
    });
    handle('call:initiate', async ({ targetUserId }) => {
      if (membership.has(socket.id) || [...calls.values()].some(call => call.callerSocketId === socket.id)) throw Error('Leave your current call first.');
      if (typeof targetUserId !== 'string' || targetUserId === socket.userId || !await areFriends(socket.userId, targetUserId)) throw Error('You can call an accepted friend only.');
      if (!socket.connected) throw Error('Social connection closed.');
      if (!io.sockets.adapter.rooms.get(targetUserId)?.size) throw Error('Your friend is offline.');
      if ([...membership.values()].some(roomId => rooms.get(roomId) && [...rooms.get(roomId).values()].some(entry => entry.socket.userId === targetUserId))) throw Error('Your friend is already in a voice call.');
      const roomId = 'call_' + randomUUID(), caller = participant(socket);
      const call = { callerSocketId: socket.id, targetUserId, accepted: false };
      call.timer = setTimeout(() => end(roomId, 'No answer'), 30000); call.timer.unref?.(); calls.set(roomId, call);
      io.to(targetUserId).emit('call:incoming', { roomId, caller: { ...caller, _id: caller.userId } });
      return { roomId };
    });
    handle('call:respond', async ({ roomId, accepted }) => {
      const call = calls.get(roomId);
      if (!call || call.targetUserId !== socket.userId || call.accepted || typeof accepted !== 'boolean') throw Error('This invitation is no longer available.');
      if (!accepted) { end(roomId, 'Call declined'); return {}; }
      if (membership.has(socket.id)) throw Error('Leave your current call first.');
      call.accepted = true; call.acceptedSocketId = socket.id; clearTimeout(call.timer);
      io.to(call.callerSocketId).emit('call:response', { roomId, accepted: true, responder: participant(socket) });
      io.to(call.targetUserId).except(socket.id).emit('call:ended', { roomId, reason: 'Answered on another device' });
      return { roomId };
    });
    handle('call:end', async ({ roomId }) => {
      const call = calls.get(roomId);
      if (call && ![call.callerSocketId, call.acceptedSocketId].includes(socket.id) && call.targetUserId !== socket.userId) throw Error('Call access denied.');
      if (call) end(roomId, 'Call ended'); else leave(socket);
      return {};
    });
    handle('vc:join', async ({ roomId }) => {
      if (!await allowed(socket, roomId)) throw Error('Voice channel access denied.');
      if (membership.get(socket.id) === roomId) return { roomId, peers: peers(roomId), iceServers: iceServers() };
      if ((rooms.get(roomId)?.size || 0) >= 12) throw Error('This voice channel is full (12 participants).');
      leave(socket);
      if (!socket.connected) throw Error('Social connection closed.');
      if (!rooms.has(roomId)) rooms.set(roomId, new Map());
      rooms.get(roomId).set(socket.id, { socket, profile: participant(socket) }); membership.set(socket.id, roomId);
      socket.join('voice:' + roomId); publish(roomId);
      return { roomId, peers: peers(roomId), iceServers: iceServers() };
    });
    handle('vc:leave', async () => { leave(socket); return {}; });
    for (const event of ['vc:offer', 'vc:answer', 'vc:ice-candidate']) handle(event, async ({ roomId, targetSocketId, description, candidate }) => {
      if (membership.get(socket.id) !== roomId || membership.get(targetSocketId) !== roomId || targetSocketId === socket.id || !await allowed(socket, roomId)) throw Error('Voice peer access denied.');
      if (event === 'vc:ice-candidate') {
        if (!candidate || typeof candidate.candidate !== 'string' || candidate.candidate.length > 8192) throw Error('Invalid ICE candidate.');
      } else if (!description || description.type !== (event === 'vc:offer' ? 'offer' : 'answer') || typeof description.sdp !== 'string' || description.sdp.length > 65536) throw Error('Invalid voice description.');
      io.to(targetSocketId).emit(event, { roomId, fromSocketId: socket.id, ...(event === 'vc:ice-candidate' ? { candidate } : { description }) });
      return {};
    });
    handle('vc:state-update', async ({ roomId, isMuted, isDeafened, isSpeaking }) => {
      const entry = rooms.get(roomId)?.get(socket.id);
      if (!entry || !await allowed(socket, roomId)) throw Error('Voice channel access denied.');
      for (const [key, value] of Object.entries({ isMuted, isDeafened, isSpeaking })) if (value !== undefined) { if (typeof value !== 'boolean') throw Error('Invalid voice state.'); entry.profile[key] = value; }
      publish(roomId); return {};
    });
    socket.on('disconnect', () => { leave(socket); for (const [roomId, call] of calls) if (call.callerSocketId === socket.id || call.acceptedSocketId === socket.id) end(roomId, 'Connection closed'); });
  }
  return { attach, close() { for (const call of calls.values()) clearTimeout(call.timer); calls.clear(); rooms.clear(); membership.clear(); } };
}
module.exports = { VOICE_EVENTS, voiceIceServers, installVoiceSignaling };
