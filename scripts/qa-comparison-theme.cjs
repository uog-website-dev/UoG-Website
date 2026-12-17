const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require('./perf/node_modules/playwright-core');
function ratio(a,b){
  const luminance=value=>{const c=value.match(/[\d.]+/g).slice(0,3).map(x=>{x=Number(x)/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});return .2126*c[0]+.7152*c[1]+.0722*c[2];};
  const values=[luminance(a),luminance(b)].sort((a,b)=>b-a);return (values[0]+.05)/(values[1]+.05);
}
(async()=>{
  const output='docs/qa/aau-theme-2026-12-17';fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  const results=[];
  try{
    for(const width of [1440,390]){
      const page=await browser.newPage({viewport:{width,height:1000},reducedMotion:'reduce'});
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      const response=await page.goto('http://aau-review.localhost/',{waitUntil:'networkidle',timeout:60000});
      await page.evaluate(()=>document.fonts.ready);
      const state=async el=>el.evaluate(e=>{const s=getComputedStyle(e);return {color:s.color,background:s.backgroundColor};});
      const controls=[];
      const links=await page.locator('a.MuiButton-contained').all();
      for(const el of links){
        const label=(await el.innerText()).trim();
        await page.mouse.move(0,0);const normal=await state(el);
        await el.hover();await page.waitForTimeout(250);const hover=await state(el);
        controls.push({label,normal,hover,normalContrast:ratio(normal.color,normal.background),hoverContrast:ratio(hover.color,hover.background)});
        assert.ok(ratio(normal.color,normal.background)>=4.5,`${label}: normal contrast`);
        assert.ok(ratio(hover.color,hover.background)>=4.5,`${label}: hover contrast`);
      }
      await page.evaluate(()=>window.scrollTo(0,1000));
      const top=page.getByRole('button',{name:'Back to top',exact:true});
      await top.hover();await page.waitForTimeout(250);const topHover=await state(top);
      assert.ok(ratio(topHover.color,topHover.background)>=4.5,'Back to top hover contrast');
      await top.focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>scrollY===0);
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
      assert.equal(overflow,false);
      await page.screenshot({path:`${output}/comparison-${width}.png`,fullPage:true});
      await page.addScriptTag({path:'.git/task-data/release-tools/node_modules/axe-core/axe.min.js'});
      const a11y=await page.evaluate(async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}});return {violations:r.violations.map(v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target)})),incomplete:r.incomplete.map(v=>v.id)};});
      results.push({width,status:response.status(),errors,overflow,controls,backToTop:{hover:topHover,contrast:ratio(topHover.color,topHover.background),keyboard:'passed'},a11y});
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{fs.writeFileSync(`${output}/browser-results.json`,JSON.stringify(results,null,2));await browser.close();}
  console.log(JSON.stringify(results.map(r=>({width:r.width,controls:r.controls.length,backToTop:r.backToTop,violations:r.a11y.violations}))));
})().catch(e=>{console.error(e);process.exitCode=1;});
