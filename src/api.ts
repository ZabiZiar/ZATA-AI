import {captionFits} from './media.ts';
import {cookie,exchange,session} from './auth.ts';
import {active,audit,bounded,changed,chars,chatId,control,day,fields,hash,json,now,postId,publicUrl,rate,readText,setMode,setPause,validLang} from './core.ts';
import type {Env} from './core.ts';
import {aiText,approve,createPost,normalizedPost} from './content.ts';
import {review,summarizeDiscussion} from './group.ts';
import {connectChannel,setRoute} from './relay.ts';
import {telegram} from './telegram.ts';

async function overview(env: Env, access: {role:string}, page: number) {
  const results = await env.DB.batch([
    env.DB.prepare('SELECT * FROM control WHERE id=1'),
    env.DB.prepare('SELECT * FROM chats ORDER BY title LIMIT 25'),
    env.DB.prepare('SELECT * FROM feeds ORDER BY id DESC LIMIT 100'),
    env.DB.prepare('SELECT * FROM posts ORDER BY updated DESC LIMIT 40 OFFSET ?').bind(page*40),
    env.DB.prepare('SELECT state,COUNT(*) AS value FROM posts GROUP BY state'),
    env.DB.prepare('SELECT time,kind,detail FROM audit ORDER BY time DESC LIMIT 50'),
    env.DB.prepare('SELECT chat,day,members FROM snapshots WHERE day>=? ORDER BY day,chat LIMIT 750').bind(day(now()-30*86400)),
    env.DB.prepare('SELECT * FROM daily WHERE day>=? ORDER BY day,key LIMIT 500').bind(day(now()-30*86400)),
    env.DB.prepare(access.role === 'owner' ? 'SELECT * FROM moderation ORDER BY created DESC LIMIT 50' : 'SELECT id,chat,reason,state,created FROM moderation ORDER BY created DESC LIMIT 50'),
    env.DB.prepare('SELECT * FROM reports ORDER BY day DESC LIMIT 40'),
    env.DB.prepare('SELECT id,title,username,connected,can_post FROM telegram_channels ORDER BY connected DESC,title LIMIT 100'),
    env.DB.prepare('SELECT source_chat,destination,enabled FROM telegram_routes WHERE enabled=1 ORDER BY id LIMIT 20'),
    env.DB.prepare("SELECT j.state, r.destination, COUNT(*) AS value FROM telegram_jobs j JOIN telegram_routes r ON r.id=j.route WHERE r.enabled=1 AND j.state IN ('pending','running','held') GROUP BY j.state,r.destination"),
  ]);
  const [state,chats,feeds,posts,counts,activity,snapshots,daily,moderation,reports,telegramChannels,telegramRoutes,telegramQueue] = results.map(x=>x.results);
  return json({role:access.role, state:state[0],chats,feeds,posts,counts,activity,snapshots,daily,moderation,reports,telegramChannels,telegramRoutes,telegramQueue,
    ai:{enabled:env.AI_ENABLED==='true',callLimit:Math.min(20,Math.max(0,Number(env.AI_DAILY_CALLS)||0)),neurons:null},
    cloudflareUsage:null});
}

const invalid = () => json({error:'invalid_input'},400);
const conflict = () => json({error:'state_conflict_or_duplicate'},409);

async function saveChat(env: Env, b: Record<string,unknown>, actor: string) {
  const id = chatId(b.id);
  const title = chars(b.title,100);
  if (!id || !title || (b.kind!=='group' && b.kind!=='channel')) return invalid();
  const existing = await env.DB.prepare('SELECT kind FROM chats WHERE id=?').bind(id).first<string>('kind');
  if (existing && existing !== b.kind) return invalid();
  if (!existing) {
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM chats').first<number>('n');
    if (Number(count) >= 25) return conflict();
    try {
      const [me,chat] = await Promise.all([telegram<{id:number}>(env,'getMe'),telegram<{type:string}>(env,'getChat',{chat_id:id})]);
      const member = await telegram<{status:string;can_post_messages?:boolean}>(env,'getChatMember',{chat_id:id,user_id:me.id});
      if (b.kind === 'group' ? !['group','supergroup'].includes(chat.type) || member.status !== 'administrator' :
          chat.type !== 'channel' || member.status !== 'administrator' || !member.can_post_messages) return json({error:'telegram_permissions'},422);
    } catch { return json({error:'telegram_permissions'},422); }
  }
  let faq: Record<string,string> = Object.create(null);
  try {
    const input = JSON.parse(chars(b.faq,8000) || '{}');
    if (!input || Array.isArray(input) || typeof input !== 'object') return invalid();
    for (const [question,answer] of Object.entries(input).slice(0,20)) {
      const key = chars(question,100).toLowerCase();
      if (key && typeof answer === 'string') faq[key] = chars(answer,500);
    }
  } catch { return invalid(); }
  const hosts = fields(chars(b.allowed_hosts,1000));
  if (hosts.some(host=>publicUrl('https://' + host)?.hostname !== host)) return invalid();
  await env.DB.prepare(`INSERT INTO chats(id,kind,title,language,style,keywords,frequency,auto_publish,welcome,rules,faq,allowed_hosts,flood,restrict_seconds,auto_join,summaries)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET title=excluded.title,language=excluded.language,style=excluded.style,keywords=excluded.keywords,frequency=excluded.frequency,
    auto_publish=excluded.auto_publish,welcome=excluded.welcome,rules=excluded.rules,faq=excluded.faq,allowed_hosts=excluded.allowed_hosts,flood=excluded.flood,
    restrict_seconds=excluded.restrict_seconds,auto_join=excluded.auto_join,summaries=excluded.summaries`)
    .bind(id,b.kind,title,validLang(b.language),chars(b.style,180),chars(b.keywords,500),bounded(b.frequency,300,86400,3600),+(b.auto_publish===true),
      chars(b.welcome,500),chars(b.rules,2000),JSON.stringify(faq),hosts.join(','),bounded(b.flood,5,25,8),
      bounded(b.restrict_seconds,60,600,0),+(b.auto_join===true),+(b.summaries===true)).run();
  await audit(env,actor,'chat_saved',id);
  return json({ok:true});
}

export async function api(request: Request, env: Env, url: URL) {
  if (request.method !== 'GET' && request.method !== 'POST') return json({error:'method'},405);
  let body: Record<string,unknown> = {};
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin || !request.headers.get('Content-Type')?.startsWith('application/json')) return json({error:'origin'},403);
    try {
      body = JSON.parse(await readText(request,24_000));
      if (!body || Array.isArray(body) || typeof body !== 'object') return invalid();
    } catch { return invalid(); }
  }
  if (request.method === 'POST' && url.pathname === '/api/login') {
    if (typeof body.code !== 'string' || !/^[a-f0-9]{64}$/.test(body.code)) return invalid();
    if (!await rate(env,'login:' + (request.headers.get('CF-Connecting-IP') || 'local'),60,12)) return json({error:'rate_limit'},429);
    const result = await exchange(env,body.code);
    return result ? json({ok:true},200,{'set-cookie':cookie(result,28800)}) : json({error:'expired_link'},401);
  }
  const access = await session(request,env);
  if (!access) return json({error:'unauthorized'},401);
  if (request.method === 'GET') {
    if (url.pathname==='/api/overview') return overview(env,access,bounded(Number(url.searchParams.get('page')),0,50,0));
    if (url.pathname==='/api/calendar') {
      const from = Number(url.searchParams.get('from'));
      const to = Number(url.searchParams.get('to'));
      if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from<1 || to<=from || to-from>32*86400) return invalid();
      const results = await env.DB.prepare(`SELECT * FROM posts
        WHERE (state='scheduled' AND due>=? AND due<?) OR (state='published' AND published>=? AND published<?)
        ORDER BY COALESCE(published,due) LIMIT 501`).bind(from,to,from,to).all();
      return json({posts:results.results.slice(0,500),limited:results.results.length>500});
    }
    return json({error:'route'},404);
  }
  if (!await rate(env,'write:' + access.actor,60,25)) return json({error:'rate_limit'},429);
  if (url.pathname === '/api/logout') {
    await env.DB.prepare('DELETE FROM auth WHERE hash=?').bind(access.digest).run();
    return json({ok:true},200,{'set-cookie':cookie('',0)});
  }
  if (url.pathname !== '/api/action') return json({error:'route'},404);
  if (access.role === 'viewer') return json({error:'role'},403);
  const owner = access.role === 'owner';
  const actor = access.actor;
  const id = postId(body.id);
  const action = body.action;
  if (action === 'save_post') {
    const chat = chatId(body.chat);
    const text = chars(body.body,3900);
    const source = body.source ? publicUrl(chars(body.source,1800))?.href : null;
    const media = chars(body.media,500);
    const mediaKind = media ? body.media_kind === 'video' || body.media_kind === 'document' ? body.media_kind : 'photo' : null;
    if (!chat || (!text && !media) || (body.source && !source) || (media && !/^[A-Za-z0-9_-]{20,500}$/.test(media)) ||
        (media && !captionFits(text,source??null))) return invalid();
    const due = bounded(body.due,now()-300,now()+365*86400,now());
    if (!await env.DB.prepare("SELECT id FROM chats WHERE id=? AND kind='channel'").bind(chat).first()) return invalid();
    try {
      if (id) {
        // A sourced draft retains its original attribution and deduplication key.
        const result = await env.DB.prepare(`UPDATE posts SET body=?,media=?,media_kind=?,due=?,updated=?,fingerprint=CASE WHEN source IS NULL AND media IS NULL THEN ? ELSE fingerprint END
          WHERE id=? AND chat=? AND state='draft' AND COALESCE(source,'')=COALESCE(?,'')`).bind(text,media||null,mediaKind,due,now(),await hash(normalizedPost(text)||media),id,chat,source||null).run();
        return changed(result) ? json({ok:true,id}) : conflict();
      }
      const saved = await createPost(env,chat,text,source||null,media||null,mediaKind,due,'draft',text ? undefined : media);
      if (!saved) return conflict();
      await audit(env,actor,'draft',saved);
      return json({ok:true,id:saved});
    } catch { return conflict(); }
  }
  if (action === 'ai' || action === 'discussion') {
    const state = await control(env);
    if (!active(state)) return conflict();
    const text = chars(body.body,2400);
    const task = body.task;
    if (action==='discussion' && !chatId(body.chat)) return invalid();
    if (action==='ai' && (!text || (task!=='draft' && task!=='translate' && task!=='summary' && task!=='answer'))) return invalid();
    const result = action==='discussion' ? await summarizeDiscussion(env,String(body.chat)) :
      await aiText(env,task as 'draft'|'translate'|'summary'|'answer',text,validLang(body.language),chars(body.style,180));
    return json({text:result, fallback:result===null});
  }
  if (!owner) return json({error:'owner_required'},403);
  switch(action) {
    case 'chat': return saveChat(env,body,actor);
    case 'pause':
      if (typeof body.paused !== 'boolean') return invalid();
      await setPause(env,actor,body.paused);
      return json({ok:true});
    case 'mode': return typeof body.mode==='string' && await setMode(env,actor,body.mode) ? json({ok:true}) : invalid();
    case 'approve': return id && await approve(env,actor,id) ? json({ok:true}) : conflict();
    case 'cancel': {
      const result = await env.DB.prepare("UPDATE posts SET state='cancelled',updated=? WHERE id=? AND state IN ('draft','scheduled')").bind(now(),id).run();
      if (changed(result)) await audit(env,actor,'cancel',id);
      return changed(result) ? json({ok:true}) : conflict();
    }
    case 'confirm_published': {
      const result = await env.DB.prepare("UPDATE posts SET state='published',published=?,updated=?,error='confirmed by owner' WHERE id=? AND state='uncertain'").bind(now(),now(),id).run();
      if (changed(result)) await audit(env,actor,'confirm_published',id);
      return changed(result) ? json({ok:true}) : conflict();
    }
    case 'retry_post': {
      // Reapproval is required after the owner checks that Telegram contains no copy.
      const result = await env.DB.prepare("UPDATE posts SET state='draft',attempts=0,updated=?,error=NULL WHERE id=? AND state IN ('failed','uncertain')").bind(now(),id).run();
      if (changed(result)) await audit(env,actor,'return_to_draft',id);
      return changed(result) ? json({ok:true}) : conflict();
    }
    case 'review': return id && await review(env,id,actor,String(body.decision)) ? json({ok:true}) : conflict();
    case 'backup_confirm':
      await env.DB.prepare('UPDATE control SET backup_at=? WHERE id=1').bind(now()).run();
      await audit(env,actor,'backup_confirm','Owner confirmed encrypted export');
      return json({ok:true});
    case 'telegram_connect': {
      const reference=chars(body.reference,120);
      if (!reference) return invalid();
      const error=await connectChannel(env,actor,reference);
      return error ? json({error},422) : json({ok:true});
    }
    case 'telegram_route': {
      const source=chatId(body.source);
      const destination=chatId(body.destination);
      if (!source || !destination || typeof body.enabled!=='boolean') return invalid();
      if (body.enabled && body.authorized!==true) return invalid();
      if (!await setRoute(env,source,destination,body.enabled)) return conflict();
      await audit(env,actor,body.enabled?'telegram_route_enabled':'telegram_route_disabled',source+' → '+destination);
      return json({ok:true});
    }
    case 'feed_remove':
      if (!Number.isSafeInteger(body.feed)) return invalid();
      await env.DB.prepare('DELETE FROM feeds WHERE id=?').bind(body.feed).run();
      await audit(env,actor,'source_removed',String(body.feed));
      return json({ok:true});
    case 'feed': {
      const chat = chatId(body.chat);
      const address = publicUrl(chars(body.url,1800));
      if (!chat || !address || !await env.DB.prepare("SELECT id FROM chats WHERE kind='channel' AND id=?").bind(chat).first()) return invalid();
      const result = await env.DB.prepare(`INSERT OR IGNORE INTO feeds(channel,url,format)
        SELECT ?,?,? WHERE (SELECT COUNT(*) FROM feeds)<100`).bind(chat,address.href,body.format==='json' ? 'json' : 'rss').run();
      if (changed(result)) await audit(env,actor,'source_approved',address.hostname);
      return changed(result) ? json({ok:true}) : conflict();
    }
    default: return invalid();
  }
}
