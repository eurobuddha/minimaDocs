'use strict';
// The workspace shows its version pill; when the feed has a newer build the Update pill appears and
// opens Settings at the Updates section. The feed is faked in the main process: no network.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {_electron:electron}=require('playwright-core');
const root=path.resolve(__dirname,'..'),version=require('../package.json').version;
test('version pill, Update pill and the Settings update section',{timeout:120000},async()=>{
 const dir=await fs.mkdtemp(path.join(root,'build/update-ui-'));let app;
 try{
  app=await electron.launch({executablePath:require('electron'),args:[root],env:{...process.env,MINIMADOCS_TEST_DIR:dir},timeout:60000});
  const home=await app.firstWindow();await home.waitForFunction(()=>document.getElementById('connection').textContent==='Offline session');
  await home.waitForFunction(v=>document.getElementById('app-version').textContent==='v'+v,version);
  assert.equal(await home.locator('#update-pill').isHidden(),true,'no pill without a newer build');
  // Same absolute path, so this is the module instance main.cjs already loaded.
  await app.evaluate((_electron,[file,v])=>{process.mainModule.require(file).current=()=>({available:true,version:'9.9.9',running:v,date:'2026-12-01',notes:'Test notes.',checkedAt:Date.now(),error:'',downloaded:'',file:'',sha256:'',size:0});},[path.join(root,'main/updater.cjs'),version]);
  await home.evaluate(()=>refreshPill());
  await home.waitForFunction(()=>!document.getElementById('update-pill').hidden);
  assert.equal(await home.locator('#update-pill').textContent(),'Update 9.9.9');
  await home.screenshot({path:path.join(root,'build/update-pill.png')});
  await home.locator('#update-pill').click();
  await home.locator('#updates').waitFor();
  await home.getByText('minimaDocs 9.9.9 is available (you run '+version+') · 2026-12-01. Test notes.',{exact:true}).waitFor();
  assert.equal(await home.getByRole('button',{name:'Download',exact:true}).isVisible(),true);
  assert.equal(await home.getByRole('button',{name:'Check now',exact:true}).isVisible(),true);
  await home.screenshot({path:path.join(root,'build/update-settings.png')});
 }finally{if(app){await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy()));await app.close();}await fs.rm(dir,{recursive:true,force:true});}
});
