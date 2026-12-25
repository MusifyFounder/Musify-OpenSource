import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter}from'node:events';
import{acquireSocialSocket,closeSocialSocket}from'../src/services/socialSocket.mjs';
test('social owners share one session, deduplicate rooms, and clean up only their handlers',async()=>{
 let creates=0,connections=0,disconnects=0;const sent=[];
 class Socket extends EventEmitter{connected=false;active=false;connect(){connections++;this.connected=true;this.active=true;super.emit('connect')}disconnect(){disconnects++;this.connected=false;this.active=false;super.emit('disconnect')}emit(name,...args){sent.push([name,...args]);return super.emit(name,...args)}}
 const connect=()=>{creates++;return new Socket()};const options={key:'account-a',url:'https://social.test',auth:cb=>cb({sessionToken:'test'}),connect};
 const a=acquireSocialSocket(options),b=acquireSocialSocket(options);let handled=0;a.on('message',()=>assert.fail('Released listener fired'));b.on('message',()=>handled++);
 await Promise.resolve();assert.equal(creates,1);assert.equal(connections,1);
 a.emit('room:join',{roomId:'one'});b.emit('room:join',{roomId:'one'});assert.equal(sent.filter(([e])=>e==='room:join').length,1);
 a.emit('room:leave',{roomId:'one'});b.emit('room:join',{roomId:'one'});assert.equal(sent.filter(([e])=>e==='room:join').length,2);
 a.removeAllListeners();a.disconnect();b.emit('message');assert.equal(handled,1);assert.equal(disconnects,0);
 b.disconnect();await new Promise(r=>setTimeout(r,120));assert.equal(disconnects,1);closeSocialSocket();
});
test('account changes close the previous socket instead of reusing its authenticated connection',async()=>{
 let disconnected=0;
 class Socket extends EventEmitter {connect(){}disconnect(){disconnected++}}
 const options={url:'https://social.test',auth:cb=>cb({}),connect:()=>new Socket()};
 const a=acquireSocialSocket({...options,key:'a'}),b=acquireSocialSocket({...options,key:'b'});
 assert.equal(disconnected,1);a.disconnect();b.disconnect();closeSocialSocket();
});
test('connected social sessions renew their token without creating another socket and stop on logout', async t => {
 t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
 const sent=[];
 class Socket extends EventEmitter { connected=true; active=true; connect(){} disconnect(){this.connected=false;} emit(name,...args){sent.push([name,...args]);return true;} }
 let creates=0;
 const socket=acquireSocialSocket({ key:'renew-account',url:'https://social.test',auth:cb=>cb({sessionToken:'rotated-test-token'}),connect:()=>{creates++;return new Socket();} });
 try {
  t.mock.timers.tick(240000); await Promise.resolve(); await Promise.resolve();
  assert.equal(creates,1); assert.deepEqual(sent.filter(([event])=>event==='session:refresh'),[['session:refresh',{sessionToken:'rotated-test-token'}]]);
  socket.disconnect(); closeSocialSocket(); t.mock.timers.tick(480000); await Promise.resolve();
  assert.equal(sent.filter(([event])=>event==='session:refresh').length,1);
 } finally {closeSocialSocket();}
});
