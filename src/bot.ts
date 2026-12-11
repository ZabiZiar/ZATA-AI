import {showQueue} from './queue.ts';
import {issueLink} from './auth.ts';
import {approve} from './content.ts';
import {audit, changed, control, day, json, now, postId, rate, readText, role, sameSecret, setPause} from './core.ts';
import type {Env} from './core.ts';
import {joinRequest, manageGroup, review} from './group.ts';
import type {Join,Message,User} from './group.ts';
import {channelMembership,ingestChannelPost} from './relay.ts';
import type {ChannelEvent} from './relay.ts';
import {forwardSetup,pickForwardDestination,setForwardDestination,translateSelectedForward} from './quick-forward.ts';
import {send,telegram} from './telegram.ts';

const help = '/dashboard · /status · /channels · /groups\n/queue · /schedule · /analytics · /pending · /security\n/backup · /pause · /resume · /settings · /help\n/forwardsetup · /forwardoff';
type Update = {update_id:number; message?:Message; chat_join_request?:Join;
  my_chat_member?:ChannelEvent; channel_post?:Parameters<typeof ingestChannelPost>[1];
  callback_query?:{id:string;from:User;message?:Message;data?:string}};

async function adminCommand(env: Env, message: Message, command: string) {
  const id = String(message.from?.id);
  const permission = role(env,id);
  if (!permission || String(message.chat.id) !== id || !await rate(env,'command:' + id,60,15)) return;
  const reply = (text: string, extra?:object) => send(env,id,text,extra);
  if (command === '/dashboard') {
    const url = await issueLink(env,id);
    // Telegram can deliver a private reply from the authenticated webhook response.
    return json({method:'sendMessage',chat_id:message.chat.id,
      text:url ? 'ZATA AI · Open dashboard within 2 minutes.\n' + url : 'Set PUBLIC_ORIGIN to enable dashboard links.',
      link_preview_options:{is_disabled:true},
    });
  } else if (command === '/forwardsetup' || command === '/forwardoff') {
    if (permission !== 'owner') return;
    return command === '/forwardsetup' ? forwardSetup(env,message.chat.id) : setForwardDestination(env,message.chat.id,null);
  } else if (command === '/pause' || command === '/resume') {
    if (permission !== 'owner') return;
    await setPause(env,id,command === '/pause');
    await reply(command === '/pause' ? 'Emergency stop enabled.' : 'Automation resumed.');
  } else if (command === '/status' || command === '/settings' || command === '/backup') {
    const state = await control(env);
    if (!state) return reply('د سیسټم حالت اوس نه دی معلوم.');
    const modes:Record<string,string> = {manual:'لاسي',semi:'نیمه اتومات',auto:'بشپړ اتومات',safe:'خوندي'};
    const kabulTime=(seconds:number)=>new Intl.DateTimeFormat('en-GB',{
      timeZone:'Asia/Kabul',dateStyle:'short',timeStyle:'medium',
    }).format(new Date(seconds*1000));
    if (command === '/backup') {
      await reply('د وروستي تایید شوي بیک‌اپ وخت (کابل): '+(state.backup_at ? kabulTime(state.backup_at) : 'لا نه دی ثبت شوی'));
      return;
    }
    await reply([
      'د ZATA AI حالت',
      'د کار ډول: '+(modes[state.mode]??'نامعلوم'),
      'بیړنی تم: '+(state.paused ? 'فعال دی' : 'غیرفعال دی'),
      'د مهال‌وېش وروستۍ کتنه (د کابل وخت): '+(state.heartbeat ? kabulTime(state.heartbeat) : 'لا نه ده ثبت شوې'),
    ].join('\n'),{reply_markup:{inline_keyboard:[[{text:'د خپرولو کتار',callback_data:'queue:0'}]]}});
  } else if (command === '/groups' || command === '/channels') {
    const rows = await env.DB.prepare('SELECT title,id FROM chats WHERE kind=? ORDER BY title LIMIT 20').bind(command === '/groups' ? 'group' : 'channel').all<{title:string;id:string}>();
    await reply(rows.results.map(x=>x.title + ' · ' + x.id).join('\n') || 'No configured chats.');
  } else if (command === '/pending') {
    const draft = await env.DB.prepare("SELECT id,body FROM posts WHERE state='draft' ORDER BY updated DESC LIMIT 1").first<{id:string;body:string}>();
    const pending = await env.DB.prepare("SELECT COUNT(*) n FROM moderation WHERE state='review'").first<number>('n');
    const keyboard = permission === 'owner' && draft ? {reply_markup:{inline_keyboard:[[{text:'Approve scheduling',callback_data:'post:' + draft.id}]]}} : {};
    await reply((draft ? draft.body : 'No drafts.') + '\n\nModeration reviews: ' + pending,keyboard);
  } else if (command === '/schedule' || command === '/queue') {
    await showQueue(env,message.chat.id);
  } else if (command === '/analytics') {
    const rows = await env.DB.prepare('SELECT key,value FROM daily WHERE day=? ORDER BY key').bind(day()).all<{key:string;value:number}>();
    await reply(rows.results.map(r=>r.key + ': ' + r.value).join('\n') || 'No recorded activity today.');
  } else if (command === '/security') {
    const rows = await env.DB.prepare('SELECT kind,detail FROM audit ORDER BY time DESC LIMIT 5').all<{kind:string;detail:string}>();
    await reply(rows.results.map(r=>r.kind + ' · ' + r.detail).join('\n') || 'Security log is empty.');
  } else if (command === '/help') {
    await reply(help);
  }
}

export async function webhook(request: Request,env: Env, onRelayQueued?:()=>void, onForwardQueued?:(id:string)=>void) {
  const secret = env.TELEGRAM_WEBHOOK_SECRET;
  const provided = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
  if (!secret || secret.length < 32 || provided.length > 256 || !await sameSecret(secret,provided)) return json({error:'unauthorized'},401);
  let update: Update;
  try {
    update = JSON.parse(await readText(request,80_000));
    if (!Number.isSafeInteger(update?.update_id) || update.update_id < 0) return json({error:'invalid_update'},400);
  } catch { return json({error:'invalid_update'},400); }
  const saved = await env.DB.prepare('INSERT OR IGNORE INTO events VALUES(?,?)').bind(update.update_id,now()).run();
  if (!changed(saved)) return json({ok:true,duplicate:true});
  try {
    const cb = update.callback_query;
    const message = update.message;
    if (cb) {
      const actor = String(cb.from?.id);
      if (role(env,actor) && cb.message?.chat.type === 'private' && String(cb.message.chat.id) === actor &&
          await rate(env,'callback:' + actor,60,10)) {
        const [action,id] = (cb.data || '').split(':');
        if (action==='queue' && /^\d{1,7}$/.test(id)) {
          await telegram(env,'answerCallbackQuery',{callback_query_id:cb.id}).catch(()=>{});
          await showQueue(env,cb.message.chat.id,Number(id),cb.message.message_id,cb.message.text);
          return json({ok:true});
        }
        if (role(env,actor)!=='owner') return json({ok:true});
        if (action==='fwdset' || action==='fwd') {
          // The chat reply and Telegram's inline-button acknowledgment are separate.
          await telegram(env,'answerCallbackQuery',{callback_query_id:cb.id}).catch(() => {});
          return action==='fwdset' ? await setForwardDestination(env,cb.message.chat.id,id??'') :
            await translateSelectedForward(env,cb.message,id);
        }
        const done = !!postId(id) && (action === 'post' ? await approve(env,actor,id) : action === 'join' ? await review(env,id,actor,'join_approve') : false);
        await telegram(env,'answerCallbackQuery',{callback_query_id:cb.id,text:done ? 'Approved' : 'Unavailable'});
      }
    } else if (update.my_chat_member) {
      const event = update.my_chat_member;
      const actor = String(event.from?.id);
      if (event.chat?.type==='channel') await channelMembership(env,event);
      if (role(env,actor)==='owner' && event.new_chat_member?.status==='administrator' && ['supergroup','group'].includes(event.chat?.type)) {
        await send(env,actor,(event.chat.title||event.chat.type) + ' · ' + event.chat.id + '\n/dashboard');
      }
    } else if (update.channel_post) {
      if (await ingestChannelPost(env,update.channel_post)) onRelayQueued?.();
    } else if (message?.chat?.type === 'private' && message.forward_origin) {
      if (message.from?.id===message.chat.id && role(env,String(message.from.id))==='owner') return await pickForwardDestination(env,message,onForwardQueued);
    } else if (message?.chat?.type === 'private' && role(env,String(message.from?.id)) === 'owner' &&
      (message.photo?.length || message.document?.file_id) && await rate(env,'file-id:' + message.chat.id,60,6)) {
      const file = message.document?.file_id || message.photo?.at(-1)?.file_id;
      if (file) await send(env,message.chat.id,'Telegram file ID\n' + file);
    } else if (message?.chat?.type === 'private' && typeof message.text === 'string') {
      const [command,target] = message.text.split(/\s+/u)[0].split('@');
      if (!target || target.toLowerCase() === env.TELEGRAM_BOT_USERNAME?.toLowerCase()) {
        const response = await adminCommand(env,message,command);
        if (response) return response;
      }
    } else if (message?.chat?.type === 'group' || message?.chat?.type === 'supergroup') await manageGroup(env,message);
    else if (update.chat_join_request?.chat) await joinRequest(env,update.chat_join_request);
  } catch {
    await audit(env,'system','update_error',String(update.update_id)).catch(() => {});
  }
  return json({ok:true});
}
