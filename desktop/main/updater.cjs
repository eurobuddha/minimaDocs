'use strict';
// minimaDocs for Mac learns about its own updates from a one-app store feed. Ported from
// minimaCore Desktop's main/updater.js; the rules are the same:
//   https://eurobuddha.com/pandaapps/minimadocs-desktop.json
//   {"app":"minimaDocs Desktop","version":"0.1.6","date":"…","notes":"…",
//    "platforms":{"mac-arm64":{"file":"https://github.com/eurobuddha/minimaDocs/releases/download/mac-v0.1.6/minimaDocs-0.1.6-mac-arm64.dmg","sha256":"…","size":397017143}}}
// check(): GET the feed (20 s, never an error dialog), compare with app.getVersion(). A row with
// no valid sha256 is not an available update. download(): fetch the DMG to ~/Downloads, verify
// sha256 and size, then reveal it. Nothing installs by itself.
// Transport: https on EVERY hop, redirects included, so one 302 cannot downgrade the channel.
// There is no plain-http exception at all, not even loopback: the feed URL is fixed and https, so no
// redirect can reach http://127.0.0.1:<a local node's RPC port>/<command>. The file must be this app's
// own installer (exact release name), its size is required and caps the transfer.
// Differences from minimaCore: no feed override (this app has no config file), and the ~400 MB DMG streams to a .part file while it is hashed instead of being held
// in memory; a file that fails either check is deleted, never revealed.
const {app,shell}=require('electron');
const https=require('node:https'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');

const FEED='https://eurobuddha.com/pandaapps/minimadocs-desktop.json';
const CHECK_EVERY_MS=6*3600_000;
const SHA=/^[0-9a-f]{64}$/;
let status={checkedAt:0,available:false,version:'',notes:'',date:'',file:'',sha256:'',size:0,error:'',downloaded:''};
let timer=null,downloading=null;

function platformKey(){const arch=process.arch==='arm64'?'arm64':'x64';return process.platform==='darwin'?'mac-'+arch:process.platform==='win32'?'win-'+arch:'linux-'+arch;}
/** Numeric dotted compare: 1 if a > b, -1 if a < b, 0 if equal. */
function cmpVersion(a,b){
  const pa=String(a||'').split(/[.-]/).map(x=>parseInt(x,10)),pb=String(b||'').split(/[.-]/).map(x=>parseInt(x,10));
  for(let i=0;i<Math.max(pa.length,pb.length);i++){const x=Number.isFinite(pa[i])?pa[i]:0,y=Number.isFinite(pb[i])?pb[i]:0;if(x!==y)return x>y?1:-1;}
  return 0;
}
/** Resolves with the 200 response stream, following up to five redirects, each re-checked for https. */
function open(url,timeout,redirects=5){
  return new Promise((resolve,reject)=>{
    const u=new URL(url);
    if(u.protocol!=='https:'){reject(new Error('refusing a non-https update URL: '+u.protocol+'//'+u.hostname));return;}
    const req=https.get(u,{headers:{'User-Agent':'minimaDocs-Desktop/'+app.getVersion(),Accept:'*/*'},timeout},res=>{
      if(res.statusCode>=300&&res.statusCode<400&&res.headers.location&&redirects>0){res.resume();open(new URL(res.headers.location,url).toString(),timeout,redirects-1).then(resolve,reject);return;}
      if(res.statusCode!==200){res.resume();reject(new Error('HTTP '+res.statusCode));return;}
      resolve(res);
    });
    req.on('timeout',()=>req.destroy(new Error('timeout')));
    req.on('error',reject);
  });
}
async function text(url){
  const res=await open(url,20000),chunks=[];let n=0;
  for await(const c of res){n+=c.length;if(n>1024*1024)throw new Error('the update feed is too large');chunks.push(c);}
  return Buffer.concat(chunks).toString('utf8');
}

/** Read the feed and remember what it says. Never throws; the reason lands in status.error. */
async function check(){
  try{
    const body=JSON.parse(await text(FEED));
    const p=(body&&body.platforms||{})[platformKey()]||{};
    const sha=String(p.sha256||'').toLowerCase(),version=String(body.version||''),size=Number(p.size)||0;
    // Only THIS app's installer for this platform, by its exact release name: a feed row naming another
    // app's file (a wrong copy on the server) must never sit behind minimaDocs' Update pill. Cleared, not
    // kept, so a stale "available" from an earlier read cannot survive it.
    let name='';try{const u=new URL(String(p.file||''));if(u.protocol==='https:')name=path.basename(u.pathname);}catch(_){}
    if(p.file&&name!=='minimaDocs-'+version+'-'+platformKey()+'.dmg'){status={...status,checkedAt:Date.now(),available:false,file:'',sha256:'',size:0,error:'the update feed does not name a minimaDocs https installer for '+platformKey()+': '+String(p.file)};return status;}
    // An update the download step would refuse is not available: no dead Update button. The size is
    // required too, because it caps the download.
    const available=cmpVersion(version,app.getVersion())>0&&!!name&&SHA.test(sha)&&Number.isSafeInteger(size)&&size>0;
    status={checkedAt:Date.now(),available,version,notes:String(body.notes||''),date:String(body.date||''),file:String(p.file||''),sha256:sha,size,error:'',downloaded:status.downloaded&&status.version===version?status.downloaded:''};
  }catch(e){status={...status,checkedAt:Date.now(),error:(e&&e.message)||String(e)};}
  return status;
}

async function fetchVerified(){
  const {file,sha256,size,version}=status;
  const u=new URL(file);
  if(u.protocol!=='https:')throw new Error('refusing a non-https download');
  // The hash is MANDATORY: a feed that omits it must not put an unverified installer in Downloads.
  if(!SHA.test(sha256))throw new Error('the feed carries no sha256 for this platform; refusing to download');
  if(!(size>0))throw new Error('the feed carries no size for this platform; refusing to download');
  const dir=app.getPath('downloads');fs.mkdirSync(dir,{recursive:true});
  const dest=path.join(dir,path.basename(u.pathname)||'minimaDocs-'+version+'.dmg'),part=dest+'.part';
  const hash=crypto.createHash('sha256');let got=0,out=null;
  try{
    const res=await open(file,15*60_000);out=fs.createWriteStream(part,{mode:0o644});
    // Hash and count as it streams; abort early if the server sends more than the feed promised.
    await new Promise((resolve,reject)=>{
      res.on('data',c=>{got+=c.length;hash.update(c);if(got>size)res.destroy(new Error('size mismatch: the download does not match the feed; not saved'));});
      res.on('error',reject);out.on('error',reject);out.on('finish',resolve);res.pipe(out);
    });
    if(hash.digest('hex')!==sha256)throw new Error('sha256 mismatch: the download does not match the feed; not saved');
    if(got!==size)throw new Error('size mismatch: the download does not match the feed; not saved');
    fs.renameSync(part,dest);
  }catch(e){out?.destroy();fs.rmSync(part,{force:true});throw e;}
  status.downloaded=dest;
  shell.showItemInFolder(dest);   // revealed, not opened: the user installs it like a fresh download
  return dest;
}
/** Download the platform's file to ~/Downloads, verify it, reveal it. Returns the path. */
function download(){
  if(!status.available||!status.file)return Promise.reject(new Error('no update to download'));
  if(!downloading)downloading=fetchVerified().finally(()=>{downloading=null;});
  return downloading;
}

function start(){
  if(timer)return;
  setTimeout(()=>check().catch(()=>{}),8000).unref();
  timer=setInterval(()=>check().catch(()=>{}),CHECK_EVERY_MS);timer.unref();
}
function current(){return {...status,feed:FEED,platform:platformKey(),running:app.getVersion(),downloading:!!downloading};}

module.exports={check,download,start,current,cmpVersion,FEED};
