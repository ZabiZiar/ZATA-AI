import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {once} from 'node:events';
import {test} from 'node:test';
import {chromium} from 'playwright-core';

test('dashboard works on Android-sized viewport, switches RTL and themes, and submits emergency stop',async()=>{
  let authorized=false;
  let paused=0;
  let connected=false;
  let checkedReference=null;
  const state={role:'owner',state:{mode:'semi',paused:0,heartbeat:null,backup_at:null},chats:[{id:'-10012345002',kind:'channel',title:'Study Destination',language:'ps',frequency:3600,auto_publish:0}],posts:[],feeds:[],counts:[],daily:[],snapshots:[],activity:[],moderation:[],reports:[],ai:{enabled:false,callLimit:20,neurons:null},cloudflareUsage:null};
  const server=createServer(async(req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    if(path.startsWith('/api/')){
      res.setHeader('Content-Type','application/json');
      if(path==='/api/login'){
        authorized=true;
        return void res.end('{"ok":true}');
      }
      if(!authorized) {res.statusCode=401;return void res.end('{"error":"unauthorized"}')}
      if(path==='/api/action'){
        const pieces=[];
        for await(const piece of req)pieces.push(piece);
        const body=JSON.parse(Buffer.concat(pieces).toString());
        if(body.action==='pause')paused=Number(body.paused);
        if(body.action==='telegram_connect'){checkedReference=body.reference;connected=true;}
        return void res.end('{"ok":true}');
      }
      return void res.end(JSON.stringify({...state,telegramChannels:[{id:'-10012345002',title:'Study Destination',connected:1,can_post:1},...(connected?[{id:'-10012345001',title:'Study Source',connected:1,can_post:0}]:[])],state:{...state.state,paused}}));
    }
    try{
      const file=path==='/'?'index.html':path.slice(1);
      const types={html:'text/html',js:'application/javascript',css:'text/css'};
      res.setHeader('Content-Type',types[file.split('.').at(-1)]||'text/plain');
      res.end(await readFile(join(process.cwd(),'dist',file)));
    }catch{res.statusCode=404;res.end()}
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
    const page=await browser.newPage({viewport:{width:360,height:800},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const base='http://127.0.0.1:'+server.address().port;
    await page.goto(base);
    await page.getByText(/خپل بوټ ته/).waitFor();
    await page.goto(base+'/#login='+'a'.repeat(64));
    await page.reload();
    await page.getByRole('heading',{name:'عمومي کتنه'}).waitFor();
    assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),360);
    await page.getByRole('button',{name:'بیړنی بند'}).click();
    await page.getByRole('button',{name:'اتومات بیا فعالول'}).waitFor();
    assert.equal(paused,1);
    const drawer=page.getByRole('dialog');
    const menu=page.locator('.menu-trigger');
    assert.equal(await menu.getAttribute('aria-expanded'),'false');
    assert.equal(await drawer.count(),0);
    await menu.click();
    assert.equal(await menu.getAttribute('aria-expanded'),'true');
    assert.equal(await drawer.getByRole('navigation').getByRole('button').count(),16);
    await page.keyboard.press('Escape');
    await drawer.waitFor({state:'hidden'});
    assert.equal(await menu.evaluate(element=>document.activeElement===element),true);
    await menu.click();
    await drawer.getByRole('button',{name:'امستنې',exact:true}).click();
    await drawer.waitFor({state:'hidden'});
    await page.getByLabel('ژبه',{exact:true}).selectOption('fa');
    await page.getByRole('heading',{name:'تنظیمات',exact:true,level:1}).waitFor();
    assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
    await page.getByLabel('زبان',{exact:true}).selectOption('en');
    await page.getByRole('heading',{name:'Settings',exact:true,level:1}).waitFor();
    assert.equal(await page.locator('html').getAttribute('dir'),'ltr');
    await page.getByRole('button',{name:'Switch theme'}).click();
    assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
    await menu.click();
    await drawer.getByRole('button',{name:'Content editor'}).click();
    await drawer.waitFor({state:'hidden'});
    await page.getByLabel('Post text').fill('IPv6 learning notes');
    assert.equal(await page.locator('.telegram-preview').innerText(),'IPv6 learning notes');
    await menu.click();
    await drawer.getByRole('button',{name:'Channels',exact:true}).click();
    await drawer.waitFor({state:'hidden'});
    await page.getByRole('textbox',{name:/public t.me link/}).fill('@source_test');
    await page.getByRole('button',{name:'Check and connect'}).click();
    await page.getByText('Source only',{exact:true}).waitFor();
    assert.equal(checkedReference,'@source_test');
    await page.getByRole('button',{name:/Study Destination/}).click();
    await page.getByText(/Translation is off because Workers AI/).waitFor();
    assert.equal(await page.getByRole('option',{name:'Study Source'}).count(),1);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),360);
    await menu.click();
    await drawer.getByRole('button',{name:'Content editor'}).click();
    await drawer.waitFor({state:'hidden'});
    await page.setViewportSize({width:1280,height:800});
    await menu.click();
    const settings=drawer.getByRole('button',{name:'Settings',exact:true});
    await settings.waitFor();
    assert.equal(await drawer.getByRole('button',{name:'Content editor'}).getAttribute('aria-current'),'page');
    await drawer.getByRole('button',{name:'Close menu'}).click();
    await drawer.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),1280);
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();server.close()}
});
