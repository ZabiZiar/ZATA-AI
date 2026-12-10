import {active,audit,changed,control,fields,now,role} from './core.ts';
import type {Env} from './core.ts';
import {aiText,createPost} from './content.ts';
import type {Message,User} from './group.ts';
import {captionFits,messageMedia} from './media.ts';
import {telegram,TelegramError} from './telegram.ts';

export type ChannelEvent = {
  chat: {id:number;type:string;title?:string;username?:string};
  from: User;
  new_chat_member:{status:string;can_post_messages?:boolean};
};
export function cleanPashtoTranslation(text:string|null) {
  const clean=text?.replace(/(?:[a-z][a-z0-9+.-]*:\/\/|www\.|t\.me\/|@)\S+/gi,'')
    .replace(/[\u202a-\u202e\u2066-\u2069]/g,'').trim();
  return clean && /[پښټځڅګږڼېۍ]/u.test(clean) ? clean : null;
}
const safeTitle = (text:string) => text.replace(/https?:\/\/\S+|t\.me\/\S+|[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/gi,' ').trim().slice(0,100);

export async function channelMembership(env:Env, event:ChannelEvent) {
  if (event.chat?.type!=='channel' || !Number.isSafeInteger(event.chat.id)) return;
  const id=String(event.chat.id);
  const allowed=role(env,String(event.from?.id))==='owner';
  const connected=event.new_chat_member?.status==='administrator';
  const canPost=connected && event.new_chat_member?.can_post_messages===true;
  if (!allowed) {
    // A permission loss in an already approved channel takes effect regardless of who made it.
    if (!connected || !canPost) await env.DB.prepare(`UPDATE telegram_channels SET connected=?,can_post=0
      WHERE id=?`).bind(+connected,id).run();
    return;
  }
  const title=safeTitle(event.chat.title||'Telegram')||'Telegram';
  const username=event.chat.username && /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(event.chat.username) ? event.chat.username : null;
  await env.DB.prepare(`INSERT INTO telegram_channels(id,title,username,connected,can_post) VALUES(?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET title=excluded.title,username=excluded.username,connected=excluded.connected,can_post=excluded.can_post`)
    .bind(id,title,username,+connected,+canPost).run();
  if (canPost) await env.DB.prepare(`INSERT INTO chats(id,kind,title) SELECT ?,'channel',?
    WHERE (SELECT COUNT(*) FROM chats)<25 ON CONFLICT(id) DO NOTHING`).bind(id,title).run();
  await audit(env,'system',connected?'telegram_channel_connected':'telegram_channel_disconnected',id);
}

type Member = {status:string;can_post_messages?:boolean};
type ChannelLookup = ChannelEvent['chat'] & {has_protected_content?:boolean};
export async function connectChannel(env:Env, actor:string, reference:string) {
  if (role(env,actor)!=='owner' || !Number.isSafeInteger(Number(actor))) return 'owner_required';
  const handle=/^(?:@|https:\/\/t\.me\/)([A-Za-z][A-Za-z0-9_]{3,31})\/?$/i.exec(reference);
  const address=handle?'@'+handle[1]:/^-100[0-9]{4,15}$/.test(reference) && Number.isSafeInteger(Number(reference))?reference:null;
  if (!address) return 'telegram_channel_reference';
  try {
    const chat=await telegram<ChannelLookup>(env,'getChat',{chat_id:address});
    if (chat.type!=='channel' || !Number.isSafeInteger(chat.id) || chat.id>=0) return 'telegram_channel_reference';
    const botId=Number(env.TELEGRAM_BOT_TOKEN?.split(':',1)[0]);
    if (!Number.isSafeInteger(botId) || botId<=0) return 'telegram_check_failed';
    const input={chat_id:chat.id};
    const [bot,owner]=await Promise.all([
      telegram<Member>(env,'getChatMember',{...input,user_id:botId}),
      telegram<Member>(env,'getChatMember',{...input,user_id:Number(actor)}),
    ]);
    if (!['administrator','creator'].includes(owner.status)) return 'telegram_owner_not_admin';
    if (bot.status!=='administrator') {
      await channelMembership(env,{chat,from:{id:Number(actor)},new_chat_member:bot});
      return 'telegram_bot_not_admin';
    }
    await channelMembership(env,{chat,from:{id:Number(actor)},new_chat_member:bot});
    return null;
  } catch (error) {
    return error instanceof TelegramError && [400,403].includes(error.code) ? 'telegram_permissions' : 'telegram_check_failed';
  }
}

export async function setRoute(env:Env, source:string, destination:string, enabled:boolean) {
  if (source===destination) return false;
  if (!enabled) {
    return changed(await env.DB.prepare('UPDATE telegram_routes SET enabled=0 WHERE source_chat=? AND destination=? AND enabled=1').bind(source,destination).run());
  }
  const result=await env.DB.prepare(`INSERT INTO telegram_routes(source_chat,destination)
    SELECT ?,? WHERE EXISTS(SELECT 1 FROM telegram_channels WHERE id=? AND connected=1)
    AND EXISTS(SELECT 1 FROM telegram_channels t JOIN chats d ON d.id=t.id WHERE t.id=? AND t.connected=1 AND t.can_post=1 AND d.kind='channel')
    AND NOT EXISTS(SELECT 1 FROM telegram_routes WHERE enabled=1 AND (destination=? OR source_chat=?))
    AND (SELECT COUNT(*) FROM telegram_routes WHERE enabled=1)<20
    ON CONFLICT(source_chat,destination) DO UPDATE SET enabled=1`).bind(source,destination,source,destination,source,destination).run();
  return changed(result);
}

export async function ingestChannelPost(env:Env, message:Message) {
  if (message.chat?.type!=='channel' || !Number.isSafeInteger(message.chat.id) ||
    !Number.isSafeInteger(message.message_id) || message.message_id<1 ||
    message.has_protected_content || message.media_group_id || message.forward_origin || message.from?.is_bot) return;
  const sourceId=String(message.chat.id);
  const routes=await env.DB.prepare(`SELECT r.id, d.keywords FROM telegram_routes r
    JOIN telegram_channels s ON s.id=r.source_chat JOIN telegram_channels t ON t.id=r.destination
    JOIN chats d ON d.id=r.destination JOIN control c ON c.id=1
    WHERE r.source_chat=? AND r.enabled=1 AND s.connected=1 AND t.connected=1 AND t.can_post=1
    AND c.paused=0 AND c.mode IN ('semi','auto')`).bind(sourceId).all<{id:number;keywords:string}>();
  if (!routes.results.length) return;
  const body=(message.text||message.caption||'').trim();
  const media=messageMedia(message);
  if ((!body && !media) || body.length>1800 || ((message.photo || message.video || message.document) && !media)) {
    if (body.length>1800) await audit(env,'system','relay_text_too_long',sourceId);
    return;
  }
  let queued=false;
  for (const route of routes.results) {
    const keywords=fields(route.keywords);
    if (keywords.length && !keywords.some(key=>body.toLowerCase().includes(key))) continue;
    const saved=await env.DB.prepare(`INSERT OR IGNORE INTO telegram_jobs(route,message,body,next_try,updated,media,media_kind)
      SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM telegram_jobs WHERE state IN ('pending','running'))<100`)
      .bind(route.id,message.message_id,body,now(),now(),media?.id??null,media?.kind??null).run();
    queued=changed(saved)||queued;
  }
  return queued;
}

type Job = {id:number;route:number;message:number;body:string;attempts:number;media:string|null;media_kind:string|null};
export async function translateOne(env:Env) {
  const state=await control(env);
  if (!active(state) || state?.mode==='manual') return;
  const time=now();
  await env.DB.prepare("UPDATE telegram_jobs SET state='pending' WHERE state='running' AND updated<?").bind(time-600).run();
  const job=await env.DB.prepare(`UPDATE telegram_jobs SET state='running',updated=?,attempts=attempts+1 WHERE id=(
    SELECT j.id FROM telegram_jobs j JOIN telegram_routes r ON r.id=j.route
    JOIN telegram_channels s ON s.id=r.source_chat JOIN telegram_channels t ON t.id=r.destination
    WHERE j.state='pending' AND j.next_try<=? AND (j.body='' OR ?=1) AND r.enabled=1 AND s.connected=1 AND t.connected=1 AND t.can_post=1
    ORDER BY j.next_try,j.id LIMIT 1) RETURNING *`).bind(time,time,+(env.AI_ENABLED==='true' && !!env.AI)).first<Job>();
  if (!job) return;
  const route=await env.DB.prepare(`SELECT r.destination,r.source_chat,s.title,s.username,d.auto_publish FROM telegram_routes r
    JOIN telegram_channels s ON s.id=r.source_chat JOIN chats d ON d.id=r.destination WHERE r.id=? AND r.enabled=1`)
    .bind(job.route).first<{destination:string;source_chat:string;title:string;username:string|null;auto_publish:number}>();
  const code='telegram:'+job.route+':'+job.message;
  try {
    const clean=route && job.body ? cleanPashtoTranslation(await aiText(env,'translate',job.body,'ps')) : null;
    if (route && (clean || (!job.body && job.media))) {
      const current=await control(env);
      const link=route.username ? 'https://t.me/'+route.username+'/'+job.message : null;
      const body=clean ? clean+'\n\nسرچینه: '+route.title : '';
      const auto=current?.mode==='auto' && active(current) && route.auto_publish===1
        && (!job.media || captionFits(body,link));
      const id=await createPost(env,route.destination,body,link,job.media,job.media_kind,time,
        auto?'scheduled':'draft',code,auto?job.route:null);
      await env.DB.prepare("UPDATE telegram_jobs SET state='done',body='',media=NULL,media_kind=NULL,updated=? WHERE id=?").bind(time,job.id).run();
      if (id) await audit(env,'system',auto?'relay_scheduled':'relay_draft',id);
      return;
    }
  } catch {
    // Safe retry: the destination post itself has a unique source-event fingerprint.
  }
  const exhausted=job.attempts>=10;
  const delay=Math.min(21600,300*2**job.attempts);
  await env.DB.prepare('UPDATE telegram_jobs SET state=?,next_try=?,updated=? WHERE id=?')
    .bind(exhausted?'held':'pending',time+delay,time,job.id).run();
  if (exhausted) await audit(env,'system','relay_translation_held',String(job.id));
}
