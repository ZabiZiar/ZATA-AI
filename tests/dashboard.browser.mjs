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
  const state={role:'owner',state:{mode:'semi',paused:0,heartbeat:null,backup_at:null},chats:[],posts:[],feeds:[],counts:[],daily:[],snapshots:[],activity:[],moderation:[],reports:[],ai:{enabled:false,callLimit:20,neurons:null},cloudflareUsage:null};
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
        return void res.end('{"ok":true}');
      }
      return void res.end(JSON.stringify({...state,state:{...state.state,paused}}));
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
    await page.getByLabel('ژبه',{exact:true}).selectOption('fa');
    await page.getByRole('heading',{name:'نمای کلی'}).waitFor();
    assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
    await page.getByLabel('زبان',{exact:true}).selectOption('en');
    await page.getByRole('heading',{name:'Overview'}).waitFor();
    assert.equal(await page.locator('html').getAttribute('dir'),'ltr');
    await page.getByRole('button',{name:'Switch theme'}).click();
    assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
    await page.getByRole('button',{name:'Content editor'}).click();
    await page.getByLabel('Post text').fill('IPv6 learning notes');
    assert.equal(await page.locator('.telegram-preview').innerText(),'IPv6 learning notes');
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();server.close()}
});
