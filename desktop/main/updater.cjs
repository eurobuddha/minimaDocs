'use strict';
// minimaDocs for Mac learns about its own updates from a one-app store feed. Ported from
// minimaCore Desktop's main/updater.js; the rules are the same:
//   https://eurobuddha.com/pandaapps/minimadocs-desktop.json
//   {"app":"minimaDocs Desktop","version":"0.1.6","date":"…","notes":"…",
//    "platforms":{"mac-arm64":{"file":"https://github.com/eurobuddha/minimaDocs/releases/download/mac-v0.1.6/minimaDocs-0.1.6-mac-arm64.dmg","sha256":"…","size":397017143}}}
// check(): GET the feed (20 s, never an error dialog), compare with app.getVersion(). A row is only
// offered when it is exactly this app's release asset for that version and platform, with a valid
// sha256 and a size. download(): fetch the DMG to ~/Downloads, verify sha256 and size, reveal it.
// Nothing installs by itself.
// Transport: https on EVERY hop, and every hop's host is pinned: the feed may only be served by
// eurobuddha.com, the installer only by github.com and GitHub's release-asset hosts. So no feed and no
// redirect can reach http(s)://127.0.0.1:<a local node's RPC port>/<command> or any other server.
// Differences from minimaCore: no feed override (this app has no config file), and the ~400 MB DMG
// streams to a .part file while it is hashed instead of being held in memory; the size caps the
// stream; a file that fails either check is deleted, never revealed.
const {app,shell}=require('electron');
const https=require('node:https'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');

const FEED='https://eurobuddha.com/pandaapps/minimadocs-desktop.json';
const RELEASES='https://github.com/eurobuddha/minimaDocs/releases/download/';
const FEED_HOSTS=['eurobuddha.com'];
// GitHub answers a release download with a 302 to its asset storage (release-assets.githubusercontent.com
// for mac-v0.1.4, checked with curl -sI on 2026-12-02; objects.githubusercontent.com is the older host).
const FILE_HOSTS=['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'];
const CHECK_EVERY_MS=6*3600_000;
const SHA=/^[0-9a-f]{64}$/,VERSION=/^\d+(\.\d+){1,3}(-[0-9A-Za-z.]+)?$/;
let status={checkedAt:0,available:false,version:'',notes:'',date:'',file:'',sha256:'',size:0,error:'',downloaded:''};
let timer=null,downloading=null;

function platformKey(){const arch=process.arch==='arm64'?'arm64':'x64';return process.platform==='darwin'?'mac-'+arch:process.platform==='win32'?'win-'+arch:'linux-'+arch;}
/** The one installer URL a feed row may name for this version and platform. */
function releaseFile(version){return RELEASES+'mac-v'+version+'/minimaDocs-'+version+'-'+platformKey()+'.dmg';}
/** 1 if a > b, -1 if a < b, 0 if equal: numeric dotted parts, then a pre-release ranks below its release. */
function cmpVersion(a,b){
  const [na,pa='']=String(a||'').split(/-(.*)/s),[nb,pb='']=String(b||'').split(/-(.*)/s);
  const xa=na.split('.').map(x=>parseInt(x,10)),xb=nb.split('.').map(x=>parseInt(x,10));
  for(let i=0;i<Math.max(xa.length,xb.length);i++){const x=Number.isFinite(xa[i])?xa[i]:0,y=Number.isFinite(xb[i])?xb[i]:0;if(x!==y)return x>y?1:-1;}
  if(pa===pb)return 0;
  if(!pa||!pb)return pa?-1:1;
  return Math.sign(pa.localeCompare(pb,'en',{numeric:true}));
}
/** Resolves with the 200 response stream. Every hop, redirects included, must be https on the default
 *  port to one of `hosts`; at most five redirects. */
function open(url,timeout,hosts,redirects=5){
  return new Promise((resolve,reject)=>{
    let u;try{u=new URL(url);}catch(_){reject(new Error('bad update URL'));return;}
    if(u.protocol!=='https:'||u.port||u.username||u.password||!hosts.includes(u.hostname)){reject(new Error('refusing an update URL outside '+hosts.join(', ')+' over https: '+u.protocol+'//'+u.host));return;}
    const req=https.get(u,{headers:{'User-Agent':'minimaDocs-Desktop/'+app.getVersion(),Accept:'*/*'},timeout},res=>{
      if(res.statusCode>=300&&res.statusCode<400&&res.headers.location&&redirects>0){
        res.resume();
        // A malformed Location must reject, not throw inside this callback (an uncaught main-process error).
        let next;try{next=new URL(res.headers.location,url).toString();}catch(_){reject(new Error('bad redirect from the update host'));return;}
        open(next,timeout,hosts,redirects-1).then(resolve,reject);return;
      }
      if(res.statusCode!==200){res.resume();reject(new Error('HTTP '+res.statusCode));return;}
      resolve(res);
    });
    req.on('timeout',()=>req.destroy(new Error('timeout')));
    req.on('error',reject);
  });
}
async function text(url){
  const res=await open(url,20000,FEED_HOSTS),chunks=[];let n=0;
  for await(const c of res){n+=c.length;if(n>1024*1024)throw new Error('the update feed is too large');chunks.push(c);}
  return Buffer.concat(chunks).toString('utf8');
}

/** Read the feed and remember what it says. Never throws; the reason lands in status.error. */
async function check(){
  try{
    const body=JSON.parse(await text(FEED));
    const p=(body&&body.platforms||{})[platformKey()]||{};
    const sha=String(p.sha256||'').toLowerCase(),version=String(body.version||''),size=Number(p.size)||0,file=String(p.file||'');
    // Only THIS app's own release asset, by its exact URL. The version is checked first so it cannot
    // carry path segments into that URL. Cleared, not kept, so an earlier "available" cannot survive.
    if(file&&(!VERSION.test(version)||file!==releaseFile(version))){status={...status,checkedAt:Date.now(),available:false,file:'',sha256:'',size:0,error:'the update feed does not name this app\'s release installer for '+platformKey()+': '+file};return status;}
    // An update the download step would refuse is not available: no dead Update button. The size is
    // required too, because it caps the download.
    const available=!!file&&cmpVersion(version,app.getVersion())>0&&SHA.test(sha)&&Number.isSafeInteger(size)&&size>0;
    status={checkedAt:Date.now(),available,version,notes:String(body.notes||''),date:String(body.date||''),file,sha256:sha,size,error:'',downloaded:status.downloaded&&status.version===version?status.downloaded:''};
  }catch(e){status={...status,checkedAt:Date.now(),error:(e&&e.message)||String(e)};}
  return status;
}

async function fetchVerified(){
  const {file,sha256,size,version}=status;
  if(file!==releaseFile(version))throw new Error('refusing a download that is not this app\'s release installer');
  // The hash is MANDATORY: a feed that omits it must not put an unverified installer in Downloads.
  if(!SHA.test(sha256))throw new Error('the feed carries no sha256 for this platform; refusing to download');
  if(!(size>0))throw new Error('the feed carries no size for this platform; refusing to download');
  const dir=app.getPath('downloads');fs.mkdirSync(dir,{recursive:true});
  const dest=path.join(dir,path.basename(new URL(file).pathname)),part=dest+'.part';
  const hash=crypto.createHash('sha256');let got=0,out=null;
  try{
    const res=await open(file,15*60_000,FILE_HOSTS);out=fs.createWriteStream(part,{mode:0o644});
    // Hash and count as it streams; abort early if the server sends more than the feed promised.
    await new Promise((resolve,reject)=>{
      res.on('data',c=>{got+=c.length;hash.update(c);if(got>size)res.destroy(new Error('size mismatch: the download does not match the feed; not saved'));});
      res.on('error',reject);out.on('error',reject);out.on('finish',resolve);res.pipe(out);
    });
    if(hash.digest('hex')!==sha256)throw new Error('sha256 mismatch: the download does not match the feed; not saved');
    if(got!==size)throw new Error('size mismatch: the download does not match the feed; not saved');
    fs.renameSync(part,dest);
  }catch(e){out?.destroy();fs.rmSync(part,{force:true});throw e;}
  if(status.version===version)status.downloaded=dest;   // a check during the transfer may have moved on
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
