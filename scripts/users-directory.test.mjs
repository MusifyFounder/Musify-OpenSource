import './fixtures/admin.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import express from 'express';
import { createServer } from '../server/index.mjs';
import { ADMIN, publicProfile, tokenCodec } from '../server/security.mjs';
import { installAdminDirectory } from '../server/users.mjs';

test('directory serialization exposes safe fields and requires verified Google admin provenance', () => {
  const row = publicProfile({ _id: { toString: () => 'mongo-id' }, email: ADMIN, provider: 'email', verified: 1, tier: 'pro', password: 'secret', refreshToken: 'private', role: 'admin' });
  assert.equal(row._id, 'mongo-id'); assert.equal(row.isSuperAdmin, false); assert.equal(row.role, 'user');
  assert(!JSON.stringify(row).includes('secret')); assert(!JSON.stringify(row).includes('private'));
});
test('directory database errors retain their exact message', async t => {
  const app = express(); const pass = (req,res,next) => next();
  installAdminDirectory(app, { auth: pass, admin: pass, users: { find() { throw Error('Atlas query test failure'); } } });
  const server = app.listen(0,'127.0.0.1'); await new Promise(resolve => server.once('listening',resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/admin/users`);
  assert.equal(response.status,502); assert.equal((await response.json()).error,'Atlas query test failure');
});
test('Atlas directory auth, persisted logins, plan and ban management with legacy user documents', { skip: !process.env.MUSIFY_TEST_MONGODB_URI }, async t => {
  const secret = randomBytes(48).toString('hex');
  const state = await createServer({ MONGODB_URI: process.env.MUSIFY_TEST_MONGODB_URI, MONGODB_DATABASE: `musify_test_${randomBytes(10).toString('hex')}`, JWT_SECRET: secret, TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64') });
  t.after(async () => { await state.db.dropDatabase(); await state.close(); });
  const users = state.db.collection('api_users'), sessions = state.db.collection('api_sessions');
  await users.insertMany([{ email: ADMIN, provider:'google',verified:1,tier:'free',name:'Admin',password:'private' },{email:'other@example.test',provider:'email',tier:'pro',name:'Other',discordUserId:'123456789012345678'}]);
  const session = async email => { const sid=randomBytes(24).toString('hex'); await sessions.insertOne({id:sid,hash:sid,email,revoked:false,expires:new Date(Date.now()+60000)});return tokenCodec(secret).sign(email,sid); };
  const adminToken = await session(ADMIN), otherToken=await session('other@example.test');
  const server=state.app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
  const call = (path, token, body) => fetch(`http://127.0.0.1:${server.address().port}${path}`,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token&&{Authorization:`Bearer ${token}`})},...(body&&{body:JSON.stringify(body)})});
  assert.equal((await call('/admin/users')).status,401);assert.equal((await call('/admin/users',otherToken)).status,403);
  const directory=await(await call('/admin/users',adminToken)).json();assert.equal(directory.total,2);assert(directory.users.some(u=>u.email===ADMIN));assert.equal(typeof directory.users[0]._id,'string');assert(!directory.users.some(u=>'password' in u));
  const registration=await(await call('/auth/register',null,{email:'new@example.test',name:'New',password:'strong test password 123'})).json();
  const user=await users.findOne({email:'new@example.test'});assert(user.createdAt instanceof Date);assert(user.lastLoginAt instanceof Date);assert.equal(user.role,'user');
  await call('/admin/plan',adminToken,{targetEmail:user.email,tier:'pro'});

  const updated = await users.findOne({ email:user.email }); assert.equal(updated.tier,'pro');
  assert.equal((await call('/admin/ban',adminToken,{targetEmail:user.email,isBanned:true})).status,200);
  assert.equal((await users.findOne({email:user.email})).banned,true);
  assert.equal((await call('/admin/ban',otherToken,{targetEmail:user.email,isBanned:false})).status,403);
  assert.equal((await users.findOne({email:'other@example.test'})).discordUserId,'123456789012345678');
  assert(directory.users.every(u => !Object.hasOwn(u,'discordUserId')));
  for (const path of ['/api/discord/connect','/api/discord/status','/api/auth/discord/callback','/admin/discord']) assert.equal((await call(path,adminToken,path.endsWith('connect')||path==='/admin/discord'?{}:undefined)).status,404);
});
