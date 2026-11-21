import { chromium, webkit, expect } from '@playwright/test';
import { createServer } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';
import { applyProjectPublicEnv } from './project-env.mjs';
applyProjectPublicEnv(process.cwd());
const out='Q:/NAVA-Workspace/NAVA-App/Build/TestRuns/App-Checks/release-54/journal-menu';await mkdir(out,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'silent'});await server.listen();
const results=[];
try {
 for(const [engine,type] of Object.entries({chromium,webkit})) {
  const browser=await type.launch();
  try {
   for(const [width,height] of [[360,740],[375,812],[390,844],[430,932]]) {
    const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'});
    await context.addInitScript(()=>{
     sessionStorage.setItem('nava.review.demo.auth.v1','signed-in');localStorage.setItem('nava.locale','zh');
     localStorage.setItem('nava.onboarding.v3.00000000-0000-4000-8000-000000000001',JSON.stringify({completed:true,version:3,answers:{}}));
    });
    const page=await context.newPage();page.setDefaultTimeout(20000);
    await page.goto(`${server.resolvedUrls.local[0]}?demo=1#tab=record&module=mood&view=editor`);
    if(await page.locator('.launch-sequence').isVisible())await page.locator('.launch-sequence').click();
    const iframe=page.locator('.journal-experience:not(.is-staged) iframe');await expect(iframe).toBeVisible();
    const frame=iframe.contentFrame();await expect(frame.locator('#loading')).toBeHidden();
    const field=frame.locator('#field-notes');await field.fill('保留这段未保存的草稿');
    const identity=await frame.locator('body').evaluate(()=>{window.__draftIdentity=crypto.randomUUID();return window.__draftIdentity;});
    await frame.locator('#entry-more').click();
    await expect(frame.locator('#entry-menu [role=menuitem]')).toHaveCount(5);
    for (const action of ['date','language','history','skin','guide']) await expect(frame.locator(`#entry-menu [data-action="${action}"]`)).toBeVisible();
    await page.screenshot({path:`${out}/${engine}-${width}-entry.png`});
    await frame.locator('[data-action=skin]').click();
    await expect(page.getByRole('dialog',{name:'界面皮肤'})).toBeVisible();
    await page.locator('.app-skin-option--violet-dusk').click();
    await expect(page.locator('.phone-frame')).toHaveAttribute('data-app-skin','violet-dusk');
    await expect(frame.locator('html')).toHaveAttribute('data-app-skin','violet-dusk');
    await expect(field).toHaveValue('保留这段未保存的草稿');
    if(await frame.locator('body').evaluate(()=>window.__draftIdentity)!==identity)throw Error('Skin change reloaded journal');
    await page.screenshot({path:`${out}/${engine}-${width}-skin-draft.png`});
    results.push({engine,width,height,draftPreserved:true});await context.close();
   }
  } finally {await browser.close();}
 }
 await writeFile(`${out}/receipt.json`,JSON.stringify({passed:true,results},null,2));console.log(JSON.stringify({passed:true,checks:results.length}));
} finally {await server.close();}
