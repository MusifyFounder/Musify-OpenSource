import test from 'node:test';import assert from'node:assert/strict';import{execFile}from'node:child_process';import{promisify}from'node:util';import{createYtDlpManager,stopResolverProcesses}from'../server/ytDlp.mjs';
test('resolver timeout terminates the JS-runtime child tree, not just its parent',async()=>{
 const manager=createYtDlpManager({env:{...process.env,YT_DLP_PATH:'test-tool'},exec:(path,args,options)=>{
  if(args[0]==='--version')return Promise.resolve({stdout:'2026.10.26'});
  if(path==='node')return Promise.reject(Error('No runtime'));
  const script="const {spawn}=require('node:child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});console.log(c.pid);setInterval(()=>{},1000)";
  return promisify(execFile)(process.execPath,['-e',script],options);
 }});
 let failure;try{await manager.run(['--test'],{timeout:500,maxBuffer:4096})}catch(error){failure=error}
 assert.equal(failure?.code,'ETIMEDOUT');assert.equal(failure.killed,true);
 const pid=Number(failure.stdout.trim());assert(pid>0);assert.throws(()=>process.kill(pid,0));
});
test('shutdown terminates an owned resolver child and prevents late process launches',async()=>{
 let started;const ready=new Promise(resolve=>started=resolve);
 const manager=createYtDlpManager({env:{...process.env,YT_DLP_PATH:'test-tool'},exec:(path,args,options)=>{
  if(args[0]==='--version')return Promise.resolve({stdout:'2026.10.26'});
  if(path==='node')return Promise.reject(Error('No runtime'));
  const task=promisify(execFile)(process.execPath,['-e','setInterval(()=>{},1000)'],{...options,timeout:15000});task.child.once('spawn',started);return task;
 }});
 const run=manager.run(['--test']).then(()=>false,()=>true);await ready;await stopResolverProcesses();assert.equal(await run,true);
 await assert.rejects(manager.run(['--test']),{name:'AbortError'});
});
