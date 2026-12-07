import readline from 'node:readline';
import {randomBytes} from 'node:crypto';
import {Writable} from 'node:stream';
const hidden = new Writable({write(_chunk,_encoding,callback){callback()}});
const terminal = readline.createInterface({input:process.stdin,output:hidden,terminal:true,historySize:0});
async function secret(label) {
  process.stderr.write(label);
  const value = await new Promise(resolve=>terminal.question('',resolve));
  process.stderr.write('\n');
  return value.trim();
}
try {
  const identify = process.argv[2]==='--owner-id';
  const origin = identify ? null : new URL(process.argv[2]);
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
  if (identify) {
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
    const webhook = await secret('Webhook secret (hidden): ');
    if (!/^[\w-]{32,256}$/.test(webhook)) throw new Error('Webhook secret format is invalid.');
    const url = origin.origin+'/telegram/webhook';
    if (current.url && current.url!==url) throw new Error('This bot already has a different webhook. Use a dedicated bot or migrate it intentionally.');
    await call('setWebhook',{url,secret_token:webhook,max_connections:4,
      allowed_updates:['message','callback_query','chat_join_request','my_chat_member']});
    const info = await call('getWebhookInfo',{});
    if (info.url!==url) throw new Error('Webhook confirmation mismatch.');
    process.stdout.write('Verified webhook for @'+me.username+' at '+info.url+'\n');
  }
} catch(error) {
  process.stderr.write((error instanceof TypeError ? 'Invalid URL or response.' : error.message)+'\n');
  process.exitCode=1;
} finally { terminal.close(); }
