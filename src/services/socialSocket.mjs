import { io } from 'socket.io-client';
let current;
export function acquireSocialSocket({ key, url, auth, connect = io }) {
  if (current && (current.key !== key || current.url !== url)) { clearTimeout(current.timer); clearInterval(current.refreshTimer); current.socket.disconnect(); current.socket.removeAllListeners(); current = null; }
  if (!current) {
    const safeAuth = callback => {
      let delivered = false;
      const once = value => { if (!delivered) { delivered = true; callback(value); } };
      Promise.resolve().then(() => auth(once)).catch(() => once({}));
    };
    const socket = connect(url, { auth: safeAuth, autoConnect: false, reconnection: true, reconnectionAttempts: 10, reconnectionDelay: 1000, timeout: 15000 });
    current = { key, url, socket, owners: 0, rooms: new Set() };
    const connection = current;
    connection.refreshTimer = setInterval(() => {
      if (current !== connection || !connection.owners || !socket.connected) return;
      safeAuth(value => { if (current === connection && socket.connected && value.sessionToken) socket.emit('session:refresh', { sessionToken: value.sessionToken }); });
    }, 240000);
    connection.refreshTimer.unref?.();
    socket.on('disconnect', () => current?.socket === socket && current.rooms.clear());
  }
  const entry = current; clearTimeout(entry.timer); entry.owners++;
  const handlers = []; let released = false;
  const release = () => {
    if (released) return; released = true;
    for (const [event, handler] of handlers) entry.socket.off(event, handler);
    if (--entry.owners === 0) entry.timer = setTimeout(() => {
      if (entry.owners) return;
      clearInterval(entry.refreshTimer); entry.socket.disconnect(); entry.socket.removeAllListeners(); if (current === entry) current = null;
    }, 100);
  };
  const view = new Proxy(entry.socket, { get(socket, prop) {
    if (prop === 'disconnect') return release;
    if (prop === 'removeAllListeners') return () => { for (const [event, handler] of handlers.splice(0)) socket.off(event, handler); };
    if (prop === 'on') return (event, handler) => { handlers.push([event, handler]); socket.on(event, handler); if (event === 'connect' && socket.connected) queueMicrotask(() => { if (!released && socket.connected) handler(); }); return view; };
    if (prop === 'emit') return (event, ...args) => {
      if (released) return view;
      if (event === 'room:leave') entry.rooms.delete('room:join:' + JSON.stringify(args[0]));
      if (['room:join', 'group:join-room', 'user:register'].includes(event)) {
        const room = event + ':' + JSON.stringify(args[0]);
        if (entry.rooms.has(room)) return view; entry.rooms.add(room);
      }
      socket.emit(event, ...args); return view;
    };
    return typeof socket[prop] === 'function' ? socket[prop].bind(socket) : socket[prop];
  } });
  queueMicrotask(() => { if (!released && !entry.socket.connected && !entry.socket.active) entry.socket.connect(); });
  return view;
}
export function closeSocialSocket() { if (current) { clearTimeout(current.timer); clearInterval(current.refreshTimer); current.socket.disconnect(); current.socket.removeAllListeners(); current = null; } }
if (import.meta.hot) import.meta.hot.dispose(closeSocialSocket);
