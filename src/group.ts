import {active, audit, control, fields, hash, increment, now, publicUrl, rate, role} from './core.ts';
import type {Chat, Env} from './core.ts';
import {aiText} from './content.ts';
import {send, telegram} from './telegram.ts';

export interface User {id:number; is_bot?:boolean}
interface TelegramFile {file_id:string;file_unique_id?:string}
export interface Message {
  chat:{id:number;type:string}; from?:User; sender_chat?:unknown; message_id:number;
  forward_origin?:{type?:string;chat?:{id?:number;username?:string};message_id?:number};
  has_protected_content?:boolean; reply_to_message?:Message;
  new_chat_members?:User[]; text?:string; caption?:string;
  photo?:TelegramFile[]; document?:TelegramFile; video?:TelegramFile; media_group_id?:string;
  entities?:{type:string;url?:string;offset:number;length:number}[];
  caption_entities?:{type:string;url?:string;offset:number;length:number}[];
}
export interface Join {chat:{id:number};from:User}

const prompts = {
  ps:{rules:'د ډلې اصول',faq:'د عامو پوښتنو لپاره /faq ولیکئ.',pending:'د ګډون غوښتنه د مدیر کتنې ته اړتیا لري.'},
  fa:{rules:'قوانین گروه',faq:'برای پرسش‌های رایج /faq را بفرستید.',pending:'درخواست عضویت نیاز به بررسی مدیر دارد.'},
  en:{rules:'Group rules',faq:'Send /faq for common questions.',pending:'A join request needs review.'},
};

export function suspiciousLink(message: Message, allowedHosts: string) {
  const text = message.text || message.caption || '';
  const allowed = fields(allowedHosts);
  const entities = message.entities || message.caption_entities || [];
  return entities.filter(e => e.type === 'url' || e.type === 'text_link').some(e => {
    const url = publicUrl(e.url || text.slice(e.offset,e.offset+e.length));
    return !url || !allowed.includes(url.hostname);
  });
}

async function flag(env: Env, chat: Chat, member: number, reason: string, state: string) {
  const recent = await env.DB.prepare('SELECT id FROM moderation WHERE chat=? AND member=? AND reason=? AND created>?')
    .bind(chat.id,String(member),reason,now()-600).first();
  if (recent) return null;
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO moderation VALUES(?,?,?,?,?,?)').bind(id,chat.id,String(member),reason,state,now()).run();
  await increment(env,'moderation_' + reason);
  if (env.OWNER_TELEGRAM_ID && await rate(env,'moderation-notices',300,3)) {
    await send(env,env.OWNER_TELEGRAM_ID,chat.title + ' · ' + reason + '\n/pending · /dashboard').catch(() => {});
  }
  return id;
}

export async function joinRequest(env: Env, request: Join) {
  const chat = await env.DB.prepare("SELECT * FROM chats WHERE id=? AND kind='group'").bind(String(request.chat.id)).first<Chat>();
  const state = await control(env);
  if (!chat || !active(state) || state?.mode === 'manual' || !Number.isSafeInteger(request.from?.id)) return;
  const id = await flag(env,chat,request.from.id,'join','review');
  if (id && chat.auto_join && state?.mode === 'auto' && active(await control(env))) {
    await review(env,id,'system','join_approve');
  }
}

export async function review(env: Env, id: string, actor: string, decision: string) {
  if (!['dismiss','join_approve','join_decline'].includes(decision)) return false;
  if (decision === 'dismiss') {
    const row = await env.DB.prepare("UPDATE moderation SET state='dismissed' WHERE id=? AND state='review' RETURNING id").bind(id).first();
    if (row) await audit(env,actor,'moderation_dismiss',id);
    return !!row;
  }
  const row = await env.DB.prepare(`UPDATE moderation SET state='processing' WHERE id=? AND state='review' AND reason='join'
    AND EXISTS(SELECT 1 FROM control WHERE paused=0 AND mode!='safe') RETURNING chat,member`).bind(id).first<{chat:string;member:string}>();
  if (!row) return false;
  if (!active(await control(env))) {
    await env.DB.prepare("UPDATE moderation SET state='review' WHERE id=?").bind(id).run();
    return false;
  }
  try {
    await telegram(env,decision==='join_approve' ? 'approveChatJoinRequest' : 'declineChatJoinRequest',{chat_id:row.chat,user_id:Number(row.member)});
  } catch {
    await env.DB.prepare("UPDATE moderation SET state='verify_in_telegram' WHERE id=?").bind(id).run();
    await audit(env,actor,'join_uncertain',id);
    return false;
  }
  await env.DB.prepare('UPDATE moderation SET state=? WHERE id=?').bind(decision,id).run();
  await audit(env,actor,decision,id);
  return true;
}

export async function restriction(env: Env, chat: Chat, member: number) {
  const details = await telegram<{status:string}>(env,'getChatMember',{chat_id:chat.id,user_id:member});
  if (details.status !== 'member' || !active(await control(env))) return false;
  await telegram(env,'restrictChatMember',{chat_id:chat.id,user_id:member,permissions:{can_send_messages:false},
    use_independent_chat_permissions:true,until_date:now()+chat.restrict_seconds});
  return true;
}

export async function manageGroup(env: Env, message: Message) {
  const chat = await env.DB.prepare("SELECT * FROM chats WHERE id=? AND kind='group'").bind(String(message.chat.id)).first<Chat>();
  const state = await control(env);
  if (!chat || !active(state) || state?.mode === 'manual') return;
  if (message.new_chat_members?.some(user => !user.is_bot) && chat.welcome && await rate(env,'welcome:' + chat.id,60,2)) {
    await send(env,chat.id,chat.welcome);
    return;
  }
  const member = message.from;
  if (!member || member.is_bot || message.sender_chat || !Number.isSafeInteger(member.id)) return;
  const raw = (message.text || message.caption || '').slice(0,4000);
  const language = prompts[chat.language as keyof typeof prompts] || prompts.ps;
  const [command, ...arg] = raw.split(/\s+/u);
  const [name, target] = command.split('@');
  const faq = JSON.parse(chat.faq) as Record<string,string>;
  const question = arg.join(' ').trim().toLowerCase();
  if (target && target.toLowerCase() !== env.TELEGRAM_BOT_USERNAME?.toLowerCase()) return;
  if (['/rules','/faq','/ask'].includes(name)) {
    if (!await rate(env,'assist:' + chat.id + ':' + member.id,60,2)) return;
    let answer = name === '/rules' ? chat.rules || language.rules : (Object.hasOwn(faq,question) ? faq[question] : '');
    if (!answer && name === '/faq') answer = Object.keys(faq).join('\n');
    if (!answer && name === '/ask' && question && Object.keys(faq).length) {
      // Present model output only in the private dashboard; group answers use approved FAQ text.
      answer = language.faq;
    }
    await send(env,chat.id,answer || language.faq);
    return;
  }
  if (!raw || command.startsWith('/') || role(env,String(member.id))) return;
  const traffic = await rate(env,'group:' + chat.id + ':' + member.id,30,chat.flood);
  let reason = !traffic ? 'flood' : suspiciousLink(message,chat.allowed_hosts) ? 'link' : null;
  if (!reason && raw.length>=30) {
    const digest = await hash(raw.toLowerCase().replace(/\s+/gu,' '));
    if (!await rate(env,'repeat:' + chat.id + ':' + member.id + ':' + digest,60,3)) reason = 'spam';
  }
  const id = reason ? await flag(env,chat,member.id,reason,'review') : null;
  if (id && reason === 'flood' && chat.restrict_seconds >= 60 && message.chat.type === 'supergroup') {
    try {
      if (await restriction(env,chat,member.id)) {
        await env.DB.prepare("UPDATE moderation SET state='restricted' WHERE id=?").bind(id).run();
        await audit(env,'system','temporary_restriction',id);
      }
    } catch { await audit(env,'system','restriction_uncertain',id); }
  }
  if (!reason && chat.summaries && traffic && traffic <= 2) {
    // Store short text only for a group that opted in. Strip obvious links and handles.
    const sample = raw.replace(/(?:https?:\/\/|www\.)\S+|[@+][\w.+-]+|\b\d{5,}\b|[\w.+-]+@[\w.-]+/gu,'').slice(0,240);
    if (sample.trim()) await env.DB.prepare('INSERT OR IGNORE INTO discussion VALUES(?,?,?,?)').bind(chat.id,message.message_id,sample,now()).run();
  }
}

export async function summarizeDiscussion(env: Env, id: string) {
  const chat = await env.DB.prepare("SELECT * FROM chats WHERE id=? AND kind='group' AND summaries=1").bind(id).first<Chat>();
  if (!chat) return null;
  const rows = await env.DB.prepare('SELECT sample FROM discussion WHERE chat=? AND created>? ORDER BY message DESC LIMIT 10').bind(id,now()-3600).all<{sample:string}>();
  if (!rows.results.length) return null;
  return aiText(env,'summary',rows.results.reverse().map(r=>r.sample).join('\n'),chat.language);
}
