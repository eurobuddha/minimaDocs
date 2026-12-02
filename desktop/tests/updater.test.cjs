'use strict';
// Guards on the app's own update channel, ported from minimaCore Desktop's scripts/updater-test.cjs.
// This is the one path that puts an executable in front of the user: https on every hop, sha256
// mandatory, size checked, and nothing left in Downloads unless both match. No network: https.get is stubbed.
const test=require('node:test'),assert=require('node:assert');
const https=require('node:https'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {Readable}=require('node:stream'),{EventEmitter}=require('node:events'),Module=require('node:module');

const DOWNLOADS=fs.mkdtempSync(path.join(os.tmpdir(),'minimadocs-upd-'));
const revealed=[];
const realLoad=Module._load;
Module._load=function(request){
  if(request==='electron')return {app:{getVersion:()=>'0.1.5',getPath:()=>DOWNLOADS},shell:{showItemInFolder:p=>revealed.push(p)}};
  return realLoad.apply(this,arguments);
};
const updater=require('../main/updater.cjs');

const realGet=https.get;
/** routes: {url:{status,headers,body}}; anything unrouted is a 404. */
function stub(routes){
  const seen=[];
  https.get=(u,opts,cb)=>{
    const url=String(u);seen.push(url);
    const r=routes[url]||{status:404,body:''};
    const res=Readable.from(r.body?[Buffer.from(r.body)]:[]);
    res.statusCode=r.status||200;res.headers=r.headers||{};
    const req=new EventEmitter();req.destroy=e=>req.emit('error',e);
    setImmediate(()=>cb(res));
    return req;
  };
  return seen;
}
function restore(){https.get=realGet;}

const FEED=updater.FEED;
const PAYLOAD=Buffer.from('pretend this is a dmg');
const GOOD=crypto.createHash('sha256').update(PAYLOAD).digest('hex');
const KEY0=process.platform==='darwin'?'mac-'+(process.arch==='arm64'?'arm64':'x64'):process.platform==='win32'?'win-x64':'linux-x64';
const KEY=KEY0,NAME='minimaDocs-9.9.9-'+KEY+'.dmg',asset=v=>'https://github.com/eurobuddha/minimaDocs/releases/download/mac-v'+v+'/minimaDocs-'+v+'-'+KEY+'.dmg';
const feed=(row,version='9.9.9')=>JSON.stringify({app:'minimaDocs Desktop',version,notes:'n',date:'2026-12-01',platforms:{[KEY]:row}});
const ASSET=asset('9.9.9'),dest=path.join(DOWNLOADS,NAME);
function clean(){fs.rmSync(dest,{force:true});fs.rmSync(dest+'.part',{force:true});revealed.length=0;}
function nothingSaved(){assert.ok(!fs.existsSync(dest),'no installer written');assert.ok(!fs.existsSync(dest+'.part'),'no partial file left');assert.deepStrictEqual(revealed,[],'nothing revealed');}

test('versions compare numerically',()=>{
  assert.strictEqual(updater.cmpVersion('0.1.10','0.1.9'),1);
  assert.strictEqual(updater.cmpVersion('0.1.5','0.1.5'),0);
  assert.strictEqual(updater.cmpVersion('0.1.4','0.1.5'),-1);
  assert.strictEqual(updater.cmpVersion('0.2','0.1.99'),1);
});

test('a feed row with no sha256 is NOT offered, and download refuses',async()=>{
  stub({[FEED]:{body:feed({file:ASSET,size:PAYLOAD.length})}});
  try{
    const s=await updater.check();
    assert.strictEqual(s.error,'');assert.strictEqual(s.version,'9.9.9');
    assert.strictEqual(s.available,false,'an update we would refuse to download is not available');
    await assert.rejects(()=>updater.download(),/no update to download/);
  }finally{restore();}
});

test('the same or an older version is not an update',async()=>{
  for(const v of ['0.1.5','0.1.4']){
    stub({[FEED]:{body:feed({file:asset(v),sha256:GOOD,size:PAYLOAD.length},v)}});
    try{const r=await updater.check();assert.strictEqual(r.available,false,v);assert.strictEqual(r.error,'',v+' is refused for its version, not its name');}finally{restore();}
  }
});

test('an http:// file in the feed is not offered',async()=>{
  stub({[FEED]:{body:feed({file:ASSET.replace('https:','http:'),sha256:GOOD,size:PAYLOAD.length})}});
  try{assert.strictEqual((await updater.check()).available,false);}finally{restore();}
});

test('a hashed update downloads through an https redirect, verifies, is written and revealed',async()=>{
  clean();
  const CDN='https://objects.githubusercontent.com/release-asset/'+NAME;
  stub({[FEED]:{body:feed({file:ASSET,sha256:GOOD.toUpperCase(),size:PAYLOAD.length})},[ASSET]:{status:302,headers:{location:CDN}},[CDN]:{body:PAYLOAD}});
  try{
    const s=await updater.check();
    assert.strictEqual(s.available,true);assert.strictEqual(s.sha256,GOOD,'an upper-case hash is normalised');
    const c=updater.current();assert.strictEqual(c.platform,KEY);assert.strictEqual(c.running,'0.1.5');assert.strictEqual(c.feed,'https://eurobuddha.com/pandaapps/minimadocs-desktop.json');
    const [a,b]=[updater.download(),updater.download()];
    assert.strictEqual(a,b,'a second click joins the transfer already running');
    const file=await a;
    assert.strictEqual(file,dest);assert.deepStrictEqual(fs.readFileSync(dest),PAYLOAD);
    assert.ok(!fs.existsSync(dest+'.part'),'the .part file was renamed away');
    assert.deepStrictEqual(revealed,[dest]);
    assert.strictEqual(updater.current().downloaded,dest);
  }finally{restore();clean();}
});

test('a wrong sha256 is refused and nothing is saved',async()=>{
  clean();
  stub({[FEED]:{body:feed({file:ASSET,sha256:'f'.repeat(64),size:PAYLOAD.length})},[ASSET]:{body:PAYLOAD}});
  try{await updater.check();await assert.rejects(()=>updater.download(),/sha256 mismatch/);nothingSaved();}finally{restore();clean();}
});

test('a size that disagrees with the feed is refused either way',async()=>{
  for(const size of [PAYLOAD.length+999,PAYLOAD.length-1]){
    clean();
    stub({[FEED]:{body:feed({file:ASSET,sha256:GOOD,size})},[ASSET]:{body:PAYLOAD}});
    try{await updater.check();await assert.rejects(()=>updater.download(),/size mismatch/);nothingSaved();}finally{restore();clean();}
  }
});

test('a redirect to http:// cannot downgrade the transfer',async()=>{
  clean();
  const INSECURE='http://evil.example/'+NAME;
  const seen=stub({[FEED]:{body:feed({file:ASSET,sha256:GOOD,size:PAYLOAD.length})},[ASSET]:{status:302,headers:{location:INSECURE}},[INSECURE]:{body:PAYLOAD}});
  try{
    await updater.check();
    await assert.rejects(()=>updater.download(),/non-https/,'one 302 must not turn the update channel into plaintext');
    assert.ok(!seen.includes(INSECURE),'the http URL was never requested');nothingSaved();
  }finally{restore();clean();}
});

test('a failed check never throws, records why, and keeps the last good answer',async()=>{
  stub({[FEED]:{body:feed({file:ASSET,sha256:GOOD,size:PAYLOAD.length})}});
  try{await updater.check();}finally{restore();}
  for(const routes of [{},{[FEED]:{body:'not json'}}]){
    stub(routes);
    try{
      const s=await updater.check();
      assert.ok(s.checkedAt>0);assert.notStrictEqual(s.error,'');
      assert.strictEqual(s.available,true,'a flaky network does not hide a known update');
    }finally{restore();}
  }
});

test('a row without a size is not offered (the size caps the download)',async()=>{
  stub({[FEED]:{body:feed({file:ASSET,sha256:GOOD})}});
  try{assert.strictEqual((await updater.check()).available,false);}finally{restore();}
});

test('only this app\'s own installer is offered; another file clears an earlier offer',async()=>{
  stub({[FEED]:{body:feed({file:ASSET,sha256:GOOD,size:PAYLOAD.length})}});
  try{assert.strictEqual((await updater.check()).available,true);}finally{restore();}
  for(const file of ['https://github.com/eurobuddha/minimacore-desktop/releases/download/v9.9.9/minimaCore-9.9.9-arm64.dmg',asset('9.9.8'),ASSET.replace('.dmg','.pkg')]){
    stub({[FEED]:{body:feed({file,sha256:GOOD,size:PAYLOAD.length})}});
    try{
      const s=await updater.check();
      assert.strictEqual(s.available,false,file);assert.strictEqual(s.file,'');assert.match(s.error,/does not name a minimaDocs https installer/);
      await assert.rejects(()=>updater.download(),/no update to download/);
    }finally{restore();}
  }
});

test('the download is capped at the feed size: a 4 MiB body is cut off after the first chunk, nothing saved',{timeout:5000},async()=>{
  clean();
  stub({[FEED]:{body:feed({file:ASSET,sha256:GOOD,size:PAYLOAD.length})}});
  try{await updater.check();}finally{restore();}
  let pulled=0;
  const realGet2=https.get;
  https.get=(u,opts,cb)=>{const res=new Readable({read(){pulled++;this.push(pulled>64?null:Buffer.alloc(65536,1));}});res.statusCode=200;res.headers={};const req=new EventEmitter();setImmediate(()=>cb(res));return req;};
  try{await assert.rejects(()=>updater.download(),/size mismatch/);assert.ok(pulled<4,'stopped after the first oversized chunk, pulled '+pulled);nothingSaved();}finally{https.get=realGet2;clean();}
});

test('a 302 from the feed itself to loopback http is refused and never requested',async()=>{
  const LOCAL='http://127.0.0.1:9005/send%20amount:1';
  stub({[FEED]:{body:feed({file:ASSET,sha256:GOOD,size:PAYLOAD.length})}});
  try{await updater.check();}finally{restore();}
  const seen=stub({[FEED]:{status:302,headers:{location:LOCAL}},[LOCAL]:{body:feed({file:ASSET,sha256:GOOD,size:PAYLOAD.length})}});
  try{
    const s=await updater.check();
    assert.match(s.error,/non-https/);assert.ok(!seen.includes(LOCAL),'the loopback URL was never requested');
  }finally{restore();}
  const seen2=stub({[FEED]:{body:feed({file:ASSET,sha256:GOOD,size:PAYLOAD.length})},[ASSET]:{status:302,headers:{location:LOCAL}},[LOCAL]:{body:PAYLOAD}});
  try{await updater.check();await assert.rejects(()=>updater.download(),/non-https/);assert.ok(!seen2.includes(LOCAL));nothingSaved();}finally{restore();clean();}
});

test.after(()=>{fs.rmSync(DOWNLOADS,{recursive:true,force:true});});
