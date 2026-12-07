import readline from 'node:readline';
import {randomBytes} from 'node:crypto';
import {Writable} from 'node:stream';
import {spawn} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
const hidden = new Writable({write(_chunk,_encoding,callback){callback()}});
const terminal = readline.createInterface({input:process.stdin,output:hidden,terminal:true,historySize:0});
async function secret(label) {
  process.stderr.write(label);
  const value = await new Promise(resolve=>terminal.question('',resolve));
  process.stderr.write('\n');
  return value.trim();
}
async function local(command,args,input) {
  await new Promise((resolve,reject)=>{
    const child=spawn(command,args,{stdio:[input===undefined?'inherit':'pipe','inherit','inherit']});
    child.on('error',reject);
    child.on('close',code=>code===0?resolve():reject(new Error('Deployment step failed: '+command+' '+args.join(' '))));
    if(input!==undefined) {
      child.stdin.on('error',reject);
      child.stdin.end(input);
    }
  });
}

async function deploy(origin,database,username,token,webhook,relayEnabled) {
  if (!process.env.CLOUDFLARE_API_TOKEN || !/^[a-f0-9]{32}$/i.test(process.env.CLOUDFLARE_ACCOUNT_ID||'')) {
    throw new Error('Use the Codespaces Terminal where the Cloudflare token and account ID were exported.');
  }
  const owner=await secret('OWNER_TELEGRAM_ID (hidden): ');
  if (!/^[1-9]\d{0,15}$/.test(owner)) throw new Error('Enter the numeric Telegram owner ID only.');
  terminal.close();

  const path='wrangler.jsonc';
  const project=JSON.parse(readFileSync('wrangler.example.jsonc','utf8'));
  if (existsSync(path)) {
    const current=JSON.parse(readFileSync(path,'utf8'));
    if (current.name!==project.name || current.d1_databases?.[0]?.database_id!==database ||
      current.vars?.PUBLIC_ORIGIN!==origin.origin || current.vars?.TELEGRAM_BOT_USERNAME!==username ||
      (!relayEnabled && current.vars?.AI_ENABLED!=='false') || current.vars?.RECOVERY_LOCK!=='false') {
      throw new Error('Existing wrangler.jsonc targets a different configuration. Inspect it before deploying.');
    }
    if (relayEnabled) {
      current.vars.AI_ENABLED='true';
      writeFileSync(path,JSON.stringify(current,null,2)+'\n');
    }
  } else {
    project.d1_databases[0].database_id=database;
    project.vars.PUBLIC_ORIGIN=origin.origin;
    project.vars.TELEGRAM_BOT_USERNAME=username;
    if (relayEnabled) project.vars.AI_ENABLED='true';
    writeFileSync(path,JSON.stringify(project,null,2)+'\n',{flag:'wx'});
  }
  await local('npm',['run','check']);
  await local('npm',['test']);
  await local('npm',['run','build']);
  await local('npx',['--no-install','wrangler','d1','migrations','apply','DB','--remote','--force']);
  await local('npx',['--no-install','wrangler','deploy']);
  const response=await fetch(origin.origin+'/health',{redirect:'error',signal:AbortSignal.timeout(10_000)});
  if (!response.ok || (await response.json()).database!==true) throw new Error('Worker health did not confirm the D1 binding. Webhook not changed.');
  await local('npx',['--no-install','wrangler','secret','bulk'],JSON.stringify({
    TELEGRAM_BOT_TOKEN:token,TELEGRAM_WEBHOOK_SECRET:webhook,OWNER_TELEGRAM_ID:owner,
  }));
}

try {
  const relayEnabled=process.argv[2]==='--enable-relay';
  const provision=relayEnabled || process.argv[2]==='--deploy';
  const [address,database,username]=process.argv.slice(3);
  const diagnose = process.argv[2]==='--diagnose';
  const identify = process.argv[2]==='--owner-id';
  const origin = identify || diagnose ? null : new URL(provision ? address : process.argv[2]);
  if (provision && (!/^https:\/\/zata-ai\.[a-z0-9-]+\.workers\.dev$/.test(origin?.origin||'') ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(database||'') ||
    !/^[a-z0-9_]+bot$/i.test(username||''))) throw new Error('Expected --deploy WORKER_URL DATABASE_ID BOT_USERNAME.');
  if (origin && (origin.protocol!=='https:' || origin.username || origin.password || origin.href!==origin.origin+'/')) throw new Error('Provide the HTTPS Worker origin only.');
  const token = await secret('BotFather token (hidden): ');
  if (!/^\d+:[\w-]+$/.test(token)) throw new Error('Token format is invalid.');
  const base = 'https://api.telegram.org/bot' + token + '/';
  async function call(method,body) {
    let response;
    try { response = await fetch(base+method,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12_000)}); }
    catch { throw new Error('Cannot reach Telegram Bot API.'); }
    const result = await response.json();
    if (!result.ok) throw new Error('Telegram returned code ' + (result.error_code||response.status));
    return result.result;
  }
  const me = await call('getMe',{});
  const current = await call('getWebhookInfo',{});
  if (diagnose) {
    terminal.close();
    const lastError = typeof current.last_error_message==='string' ? current.last_error_message.replace(/[\r\n]/g,' ').slice(0,300) : null;
    console.log(JSON.stringify({bot:me.username,webhook:current.url,pending:current.pending_update_count,allowed_updates:current.allowed_updates,
      last_error:lastError,last_error_at:current.last_error_date ? new Date(current.last_error_date*1000).toISOString() : null},null,2));
    if (process.env.CLOUDFLARE_API_TOKEN) {
      await local('npx',['--no-install','wrangler','d1','execute','DB','--remote','--command',
        `SELECT
          (SELECT COUNT(*) FROM events WHERE created>unixepoch()-1800) AS recent_updates,
          (SELECT COALESCE(SUM(count),0) FROM rate WHERE key LIKE 'command:%' AND window>unixepoch()-1800) AS authorized_commands,
          (SELECT COUNT(*) FROM auth WHERE kind='link' AND expires>unixepoch()-1800) AS dashboard_links,
          (SELECT COUNT(*) FROM audit WHERE kind='update_error' AND time>unixepoch()-1800) AS update_errors`]);
    }
  } else if (identify) {
    if (current.url) throw new Error('Use owner discovery before registering a webhook on a dedicated bot.');
    const challenge = '/ownerid ' + randomBytes(12).toString('hex');
    process.stderr.write('Send this one-time command privately to @'+me.username+': '+challenge+'\n');
    process.stderr.write('Press Enter after sending: ');
    await new Promise(resolve=>terminal.question('',resolve));
    process.stderr.write('\n');
    const updates = await call('getUpdates',{allowed_updates:['message'],limit:100,timeout:4});
    const message = updates.map(item=>item.message).find(m=>m?.chat?.type==='private' && m.text===challenge);
    if (!Number.isSafeInteger(message?.from?.id)) throw new Error('Matching private message was not received. Start the dedicated bot and retry.');
    process.stdout.write('OWNER_TELEGRAM_ID='+message.from.id+'\n');
  } else {
    const url = origin.origin+'/telegram/webhook';
    if (current.url && current.url!==url) throw new Error('This bot already has a different webhook. Use a dedicated bot or migrate it intentionally.');
    if (provision && me.username?.toLowerCase()!==username.toLowerCase()) throw new Error('The BotFather token belongs to a different bot.');
    const webhook = provision ? randomBytes(32).toString('hex') : await secret('Webhook secret (hidden): ');
    if (!/^[\w-]{32,256}$/.test(webhook)) throw new Error('Webhook secret format is invalid.');
    if (provision) await deploy(origin,database,username,token,webhook,relayEnabled);
    await call('setWebhook',{url,secret_token:webhook,max_connections:4,
      allowed_updates:['message','callback_query','chat_join_request','my_chat_member','channel_post']});
    const info = await call('getWebhookInfo',{});
    if (info.url!==url || (relayEnabled && !info.allowed_updates?.includes('channel_post'))) throw new Error('Webhook confirmation mismatch.');
    process.stdout.write('Verified webhook for @'+me.username+' at '+info.url+'\n');
  }
} catch(error) {
  process.stderr.write((error instanceof TypeError ? 'Invalid URL or response.' : error.message)+'\n');
  process.exitCode=1;
} finally { terminal.close(); }
