// Production portable SPA acceptance test, with mock CUPS API responses.
// From checkout: npm run build:portable --prefix web
// Then run with playwright available on NODE_PATH and Chromium installed:
// CHROMIUM_PATH=/usr/bin/chromium node web/tests/portable-layout-smoke.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const dist = path.resolve(__dirname, '../../internal/web/portable-dist');
const queue = 'Canon_C257_Front_Office';
let name = 'Canon imageRUNNER ADVANCE DX C257 Front Office — Main Reception and Administration';
const builtins = [
  { id: 'mono', name: 'Black & White · 1-Sided · Letter', options: {}, unsupported: [] },
  { id: 'colour', name: 'Colour · 2-Sided · Letter', options: {}, unsupported: [], notice: 'Uses the driver’s 2-sided option. Binding stays unchanged; check the binding edge in the print dialog.' },
];
const option = (key, display_name, values, value, user = value) => ({
  key, display_name, driver_default: value, default_value: value, current_value: user, group: 'general',
  choices: values.map(([name,label]) => ({ name, label, is_default: name === value })),
});
let options = [
  option('PageSize', 'Paper Size', [['Letter','Letter'],['A4','A4']], 'Letter'),
  option('InputSlot', 'Paper Source', [['Auto','Auto Select'],['Tray1','Drawer 1']], 'Auto'),
  option('CNColorMode', 'Color Mode', [['Color','Color'],['Mono','Black and White']], 'Mono','Color'),
  option('CNPrintStyle', 'Print Style', [['Simplex','1-sided Printing'],['Duplex','2-sided Printing']], 'Simplex'),
];
const saved = Array.from({ length: 20 }, (_, i) => ({ name: 'Custom office preset ' + (i+1), options: {PageSize: 'Letter'} }));
const writes = [], prints = [];
let failNextSave = false;
const server = http.createServer((req,res) => {
  const url = new URL(req.url,'http://localhost');
  const file = path.join(dist,url.pathname === '/' ? 'index.html' : url.pathname);
  const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css'};
  if(!file.startsWith(dist + path.sep) || !fs.existsSync(file)) {res.writeHead(404).end();return;}
  res.setHeader('content-type',mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
async function main() {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, headless: true });
  try {
    const page = await browser.newPage({viewport:{width:1000,height:700},deviceScaleFactor:1});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/api/v1/**', async route => {
      const req=route.request(), key=new URL(req.url()).pathname, method=req.method();
      let body;
      if(key.endsWith('/auth/session')) body={token:'simulated-session'};
      else if(key.endsWith('/printers')) body=[{name:queue,info:name,state:'idle'},{name:'Second_Queue',info:'Second Queue',state:'idle'}];
      else if(key.endsWith('/builtin-presets')) body=builtins;
      else if(key.endsWith('/presets')&&method==='GET') body={portable:true,presets:saved};
      else if(key.endsWith('/test-page')) {prints.push(key);body={status:'ok',job_id:'123',message:'Submitted'};}
      else if(key.endsWith('/options')&&method==='GET') body={printer_name:queue,general:options,accessories:[]};
      else if(key.endsWith('/options')&&method==='PUT') {
        const values=req.postDataJSON().options;writes.push(values);
        if(failNextSave){failNextSave=false;await route.fulfill({status:409,json:{error:"Queue defaults were saved, but user overrides could not all be cleared. Reload the queue."}});return;}
        options=options.map(o=>values[o.key]===undefined?o:{...o,current_value:values[o.key],driver_default:values[o.key]});
        body={};
      } else if(key.endsWith('/apply')) {
        writes.push(key);options=options.map(o=>o.key==='CNPrintStyle'?{...o,current_value:'Duplex',driver_default:'Duplex'}:o);
        body={changed:1,options:{printer_name:queue,general:options,accessories:[]},notice:builtins[1].notice};
      } else {await route.fulfill({status:404,json:{error:'Unknown mock endpoint: '+key}});return;}
      await route.fulfill({json:body});
    });
    await page.goto('http://127.0.0.1:'+server.address().port);
    const select=page.getByRole('button',{name:'Default options for '+name});
    await select.waitFor();
    const screenshot = async name=>{if(process.env.SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,name+'.png')});};
    await screenshot('portable-queue-list');
    // Independent sibling: test print never opens the defaults screen.
    await page.getByRole('button',{name:'Test print for '+name}).click();
    await page.getByText(/Test page submitted to/).waitFor();
    assert.equal(prints.length,1);
    assert.equal(await page.getByRole('tablist').count(),0);
    // Keyboard opens the row just as clicking its name does.
    await select.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('button',{name:'Apply '+builtins[1].name}).waitFor();
    // The colour card contains no always-visible binding explanation; the
    // existing Apply button exposes it to keyboard, mouse and screen readers.
    const colourApply = page.getByRole('button',{name:'Apply '+builtins[1].name});
    const tooltip = page.getByRole('tooltip');
    await page.mouse.move(2,2);
    assert.equal(await tooltip.evaluate(el=>getComputedStyle(el).opacity),'0');
    assert.equal(await colourApply.getAttribute('aria-describedby'),await tooltip.getAttribute('id'));
    await colourApply.focus();
    assert.equal(await tooltip.evaluate(el=>getComputedStyle(el).opacity),'1');
    assert.match(await tooltip.textContent(),/Binding unchanged/);
    await page.getByRole('button',{name:'Apply '+builtins[0].name}).focus();
    assert.equal(await tooltip.evaluate(el=>getComputedStyle(el).opacity),'0');
    await colourApply.hover();
    assert.equal(await tooltip.evaluate(el=>getComputedStyle(el).opacity),'1');
    await page.mouse.move(2,2);
    assert.equal(await tooltip.evaluate(el=>getComputedStyle(el).opacity),'0');
    const mainControls = [page.getByRole('button',{name:'Apply '+builtins[0].name}),page.getByRole('button',{name:'Apply '+builtins[1].name}),page.getByRole('button',{name:'Show saved presets (20)'}),...['Paper Size','Paper Source','Color Mode','Print Style'].map(label=>page.getByLabel(label,{exact:true})),page.getByRole('button',{name:'Save Defaults'}),page.getByRole('button',{name:'Test print',exact:true})];
    const fit = async (width,height,controls=mainControls) => {
      await page.setViewportSize({width,height});
      for(const locator of controls) {
        const box=await locator.boundingBox();
        assert(box && box.x>=0 && box.y>=0 && box.x+box.width<=width && box.y+box.height<=height, (await locator.getAttribute('aria-label') || await locator.textContent())+' not visible: '+JSON.stringify(box)+' @ '+width+'x'+height);
      }
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), 'horizontal overflow');
    };
    const aligned = async () => {
      const geometry = await page.locator('.portable-quick-field').evaluateAll(fields=>fields.map(field=>{
        const rect = el => { const r=el.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom}; };
        const label=rect(field.querySelector('label'));
        const control=rect(field.querySelector('select, .portable-quick-switch'));
        const notes=rect(field.lastElementChild);
        return {label,control,notes,warning:field.lastElementChild.textContent};
      }));
      assert.equal(geometry.length,4);
      for (let i=0;i<geometry.length;i+=2) {
        const a=geometry[i], b=geometry[i+1];
        assert(Math.abs(a.label.y-b.label.y)<1, 'Labels not aligned: '+JSON.stringify([a,b]));
        assert(Math.abs(a.control.y-b.control.y)<1, 'Controls not aligned: '+JSON.stringify([a,b]));
        assert(Math.abs(a.control.height-b.control.height)<1, 'Control heights differ: '+JSON.stringify([a,b]));
        assert(Math.abs(a.control.width-b.control.width)<1, 'Control widths differ: '+JSON.stringify([a,b]));
        for (const item of [a,b]) {
          if(item.warning.trim()) assert(item.notes.y>=item.control.bottom, 'Notice appears above control: '+JSON.stringify(item));
        }
      }
      return geometry;
    };
    await fit(1000,700); await aligned(); await screenshot('portable-defaults-1000x700');
    assert.equal(await page.getByText(/User setting:|Kept unless applied/).count(),0);
    await page.getByRole('button',{name:'Use queue default for Color Mode'}).waitFor();
    await fit(1000,728);
    await fit(900,600); await aligned(); await screenshot('portable-defaults-900x600');
    await page.getByRole('button',{name:'Show saved presets (20)'}).click();
    const list=page.locator('#portable-saved-presets');
    assert(await list.evaluate(el=>el.scrollHeight>el.clientHeight));
    await fit(1000,700,mainControls.filter((_,i)=>i!==2)); await screenshot('portable-saved-presets-1000x700');
    await page.getByRole('button',{name:'Hide saved presets (20)'}).click();
    await page.getByRole('button',{name:'Apply '+builtins[1].name}).click();
    await page.getByText(/Applied Colour/).waitFor();
    await page.getByText(/Applied Colour.*Binding unchanged/).waitFor();
    assert.equal(await page.getByLabel('Print Style').inputValue(),'Duplex');
    assert.equal(writes.length,1);
    await page.getByLabel('Paper Size').selectOption('A4');
    await aligned();
    await page.getByRole('button',{name:'Save Defaults'}).click();
    await page.getByText('Defaults saved and verified.').waitFor();
    assert.deepEqual(writes[1],{PageSize:'A4'});
    assert.equal(options.find(o=>o.key==='CNColorMode').current_value,'Color','Untouched user override changed');
    await page.getByRole('button',{name:'Test print',exact:true}).click();
    await page.getByText('Test page submitted to CUPS (job 123).').waitFor();
    assert.equal(prints.length,2);
    // Minimum native window: page can scroll to reachable controls.
    await page.setViewportSize({width:540,height:400});
    await page.getByRole('button',{name:'Save Defaults'}).scrollIntoViewIfNeeded();
    const box=await page.getByRole('button',{name:'Save Defaults'}).boundingBox();
    assert(box && box.y >= 0 && box.y+box.height<=400);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.setViewportSize({width:1000,height:700});
    await page.emulateMedia({colorScheme:'dark'});
    name='Canon C257';
    await page.reload();
    await page.getByRole('button',{name:'Default options for '+name}).click();
    await page.getByRole('button',{name:'Apply '+builtins[1].name}).waitFor();
    await aligned();
    const theme = async (dark) => {
      await page.waitForFunction(d=>document.documentElement.classList.contains('dark')===d,dark);
      const colors=await page.evaluate(()=>{
        const shell = getComputedStyle(document.querySelector('#root > div')).backgroundColor;
        const field = getComputedStyle(document.getElementById('default-input-CNColorMode')).backgroundColor;
        return [shell,field];
      });
      assert.deepEqual(colors,dark ? ['rgb(32, 32, 32)','rgb(40, 40, 40)'] : ['rgb(255, 255, 255)','rgb(255, 255, 255)']);
    };
    await theme(true);
    await screenshot('portable-dark-1000x700');
    await page.emulateMedia({colorScheme:'light'});
    await theme(false);
    await aligned();
    assert.equal(await page.getByLabel('Print Style').inputValue(),'Duplex');
    await screenshot('portable-light-1000x700');
    await page.emulateMedia({colorScheme:'dark'});
    await theme(true);

    // Align a conflicting user override while the selected queue value is
    // already the desired value. No unrelated defaults may be written.
    assert.equal(await page.getByLabel('Color Mode',{exact:true}).inputValue(),'Mono');
    const align = page.getByRole('button',{name:'Use queue default for Color Mode'});
    assert.match(await align.getAttribute('title'),/Current user setting: Color/);
    await align.click();
    await page.getByRole('button',{name:'Save Defaults'}).click();
    await page.getByText('Defaults saved and verified.').waitFor();
    assert.deepEqual(writes[2],{CNColorMode:'Mono'});
    assert.equal(options.find(o=>o.key==='CNColorMode').current_value,'Mono');
    assert.equal(await align.count(),0);

    // An actual failed update must still visibly report it and require
    // review instead of silently presenting a success.
    failNextSave=true;
    await page.getByLabel('Color Mode',{exact:true}).selectOption('Color');
    await page.getByRole('button',{name:'Save Defaults'}).click();
    await page.getByRole('alert').filter({hasText:'user overrides could not all be cleared'}).waitFor();
    assert.deepEqual(writes[3],{CNColorMode:'Color'});
    assert.equal(await page.getByRole('button',{name:'Test print',exact:true}).isDisabled(),true);

    // A wrapped driver label and missing queue default must not move the
    // neighbouring select. Test missing defaults and override alignment in separate pairs.
    options=options.map(o=>o.key==='InputSlot' ? {...o,display_name:'Paper Source / Automatic drawer selection when the requested media is available in a matching supported feeder or bypass tray'} :
      o.key==='PageSize' ? {...o,driver_default:undefined} : o.key==='CNColorMode' ? {...o,current_value:'Color'} : o);
    await page.reload();
    await page.getByRole('button',{name:'Default options for '+name}).click();
    await page.getByRole('button',{name:'Apply '+builtins[1].name}).waitFor();
    await page.getByText('Queue default could not be read; displayed value may be a user override.').waitFor();
    await page.setViewportSize({width:900,height:600});
    const wrapped=await aligned();
    assert(wrapped[1].label.height>wrapped[0].label.height,'Fixture did not wrap its driver label');
    assert.match(wrapped[0].warning,/Queue default could not be read/);
    await page.getByRole('button',{name:'Use queue default for Color Mode'}).waitFor();
    assert.equal(await page.getByText(/User setting:|Kept unless applied/).count(),0);
    await screenshot('portable-wrapped-labels-900x600');
    assert.deepEqual(errors,[]);
    console.log('Portable layout verified: 1000x700, 1000x728, 900x600, 20 saved presets, 540x400 scroll; keyboard, list test print, preset, defaults save, test print.');
  } finally {await browser.close();server.close();}
}
main().catch(error=>{console.error(error);server.close();process.exitCode=1;});
