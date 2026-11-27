import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, webkit, expect } from '@playwright/test';
import { createServer } from './web-server.mjs';
import { applyProjectPublicEnv } from './project-env.mjs';
applyProjectPublicEnv(process.cwd());
const output='Q:/NAVA-Workspace/NAVA-App/Build/TestRuns/App-Checks/desktop-simulator';
await mkdir(output,{recursive:true});
const server=await createServer({cacheDir:`${output}/vite-cache`,server:{host:'127.0.0.1',port:0},logLevel:'silent'});
await server.listen();
const results=[];
try {
 for (const [engine,launcher] of Object.entries({chromium,webkit})) {
  const browser=await launcher.launch();
  try {
   const context=await browser.newContext({viewport:{width:1365,height:1000},locale:'zh-CN'});
   await context.route('**/*.supabase.co/**',route=>route.fulfill({json:[]}));
   await context.addInitScript(()=>{
    // A previously selected model must not override the newly fixed device.
    localStorage.setItem('nava.desktop-preview-device.v1','iphone-14');
    const uid='00000000-0000-4000-8000-000000000001';
    localStorage.setItem(`nava.onboarding.v3.${uid}`,JSON.stringify({completed:true,version:3,answers:{},completedAt:new Date().toISOString()}));
    const date=new Date().toLocaleDateString('en-CA');
    localStorage.setItem(`nava-growth-activities:${uid}:${date}:v1`,JSON.stringify(['checkin']));
   });
   const page=await context.newPage();
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   for(const route of ['', '?demo=1#tab=today','?demo=1#tab=today&view=calendar','?demo=1#tab=todo']) {
    if(route) await page.evaluate(()=>sessionStorage.setItem('nava.review.demo.auth.v1','signed-in'));
    await page.goto(server.resolvedUrls.local[0]+route,{waitUntil:'domcontentloaded'});
    await expect(page.locator(route?'.phone-frame':'.auth-screen')).toBeVisible({timeout:30000});
    for(const [width,height] of [[1920,1080],[1365,1000],[901,740],[700,700],[1280,600]]) {
     await page.setViewportSize({width,height});await page.waitForTimeout(250);
     await expect(page.locator('.nava-preview-controls,.nava-device-selector,.nava-focus-event-simulator,.ios-system-layer')).toHaveCount(0);
     const state=await page.evaluate(()=>{
      const stage=document.querySelector('.nava-app-stage');
      const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
      return {device:stage.dataset.navaPreviewDevice,cutout:stage.dataset.navaPreviewCutout,chrome:rect('.nava-device-preview'),content:rect('.nava-app-stage > .phone-frame,.nava-app-stage > .auth-screen'),overflow:document.documentElement.scrollWidth>innerWidth};
     });
     assert.equal(state.device,'iphone-15-plus');assert.equal(state.cutout,'dynamic-island');
     assert.equal(state.overflow,false);
     const {chrome,content}=state;
     assert(Math.abs(chrome.x+chrome.width/2-width/2)<1,'Phone must be centered');
     assert(Math.abs(chrome.width/chrome.height-430/932)<.001,'Phone proportions changed');
     assert(chrome.x>=20&&chrome.right<=width-20&&chrome.y>=20&&chrome.bottom<=height-20,'Phone bezel does not fit');
     for(const key of ['x','y','width','height']) assert(Math.abs(content[key]-chrome[key])<1,`Content and phone mismatch: ${JSON.stringify(state)}`);
     results.push({engine,route:route||'login',width,height,...state});
     if(!route&&(width===1365||height===600))await page.screenshot({path:`${output}/${engine}-fixed-phone-${width}x${height}.png`});
    }
   }
   assert.deepEqual(errors,[]);await context.close();
   // A physical mobile browser retains its usable edge-to-edge app canvas.
   const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
   const mobilePage=await mobile.newPage();await mobilePage.goto(server.resolvedUrls.local[0]);
   await expect(mobilePage.locator('.auth-screen')).toBeVisible();
   await expect(mobilePage.locator('.nava-device-preview')).toBeHidden();
   await expect(mobilePage.locator('.nava-preview-controls')).toHaveCount(0);
   await mobile.close();
  } finally {await browser.close();}
 }
} finally {await server.close();await writeFile(`${output}/ui.json`,JSON.stringify({results},null,2));}
console.log(`Fixed iPhone 15 Plus browser preview: ${results.length} resize/navigation states passed.`);
