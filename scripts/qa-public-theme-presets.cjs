// Read-only browser fixtures: inject only the public theme response, never write Site settings.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require('./perf/node_modules/playwright-core');
function ratio(a,b){
  const luminance=value=>{const c=value.match(/[\d.]+/g).slice(0,3).map(x=>{x=Number(x)/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});return .2126*c[0]+.7152*c[1]+.0722*c[2];};
  const values=[luminance(a),luminance(b)].sort((a,b)=>b-a);return (values[0]+.05)/(values[1]+.05);
}
(async()=>{
  const output='docs/qa/public-theme-presets-2026-12-17';fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  const results=[];
  try{
    for(const theme of ['institutional','blue','navy-blue'])for(const width of [1440,390]){
      const page=await browser.newPage({viewport:{width,height:1000},reducedMotion:'reduce'});
      await page.goto('http://aau-review.localhost/',{waitUntil:'networkidle',timeout:60000});
      const json=await page.evaluate(async()=>{const response=await fetch('/api/v1/site-context/');if(!response.ok)throw Error('Public Site context unavailable');return response.json();});
      json.configuration.theme=theme;
      await page.route('**/api/v1/site-context/',route=>route.fulfill({json}));
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await page.locator(`[data-public-site][data-theme="${theme}"]`).waitFor();
      await page.evaluate(()=>document.fonts.ready);
      const styles=async el=>el.evaluate(e=>{const s=getComputedStyle(e);return {text:s.color,background:s.backgroundColor};});
      const action=page.locator('a.MuiButton-contained').first();
      const normal=await styles(action);
      await action.hover();await page.waitForTimeout(250);const hover=await styles(action);
      assert.ok(ratio(normal.text,normal.background)>=4.5,`${theme} normal`);
      assert.ok(ratio(hover.text,hover.background)>=4.5,`${theme} hover`);
      await page.evaluate(()=>window.scrollTo(0,1000));
      const top=page.getByRole('button',{name:'Back to top',exact:true});await top.hover();await page.waitForTimeout(250);
      const topHover=await styles(top);assert.ok(ratio(topHover.text,topHover.background)>=4.5,`${theme} top hover`);
      await top.focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>scrollY===0);
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);assert.equal(overflow,false);
      await page.screenshot({path:`${output}/${theme}-${width}.png`,fullPage:true});
      await page.addScriptTag({path:'.git/task-data/release-tools/node_modules/axe-core/axe.min.js'});
      const a11y=await page.evaluate(async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}});return {violations:r.violations.map(v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target)})),incomplete:r.incomplete.map(v=>v.id)};});
      results.push({theme,width,fixture:'Public theme response override; no database write',normal,hover,normalContrast:ratio(normal.text,normal.background),hoverContrast:ratio(hover.text,hover.background),header:await styles(page.locator('[data-site-header]')),footer:await styles(page.locator('footer').last()),topHover,topContrast:ratio(topHover.text,topHover.background),overflow,a11y});
      assert.deepEqual(a11y.violations,[],`${theme} at ${width}px`);
      await page.close();
    }
  }finally{fs.writeFileSync(`${output}/browser-results.json`,JSON.stringify(results,null,2));await browser.close();}
  console.log(`Passed ${results.length} theme/viewport browser checks.`);
})().catch(error=>{console.error(error);process.exitCode=1;});
