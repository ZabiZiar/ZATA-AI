import {active, audit, chatId, control, hash, json, now, rate} from './core.ts';
import type {Env} from './core.ts';
import {aiText, createPost, normalizedPost, postText} from './content.ts';
import type {Message} from './group.ts';
import {cleanPashtoTranslation} from './relay.ts';

function sourceText(message:Message) {
  if (!message.forward_origin || message.has_protected_content) return '';
  const body=(message.text||message.caption||'').trim();
  return body.length<=1800 ? body : '';
}

function privateReply(chat:number, text:string, extra:object={}) {
  return json({method:'sendMessage',chat_id:chat,text,link_preview_options:{is_disabled:true},...extra});
}

export async function pickForwardDestination(env:Env, message:Message) {
  const owner=message.chat.id;
  if (!await rate(env,'forward:'+owner,60,6)) return privateReply(owner,'لږ تم شه، بیا پوسټ Forward کړه.');
  if (!sourceText(message)) return privateReply(owner,'یوازې د Forward اجازه لرونکی متن یا Caption تر ۱۸۰۰ تورو پورې ژباړل کېږي.');
  if (!env.AI || env.AI_ENABLED!=='true' || !active(await control(env))) {
    return privateReply(owner,'ژباړه اوس فعاله نه ده. د ډشبورډ امستنې وګوره.');
  }
  const channels=await env.DB.prepare("SELECT id,title FROM chats WHERE kind='channel' ORDER BY title LIMIT 25").all<{id:string;title:string}>();
  if (!channels.results.length) return privateReply(owner,'لومړی د ډشبورډ له لارې خپل د خپرولو چینل ونښلوه.');
  return privateReply(owner,'که د دې پوسټ د ژباړې او بیا خپرولو اجازه لرې، خپل چینل وټاکه.',{
    reply_parameters:{message_id:message.message_id},
    reply_markup:{inline_keyboard:channels.results.map(channel=>[{text:channel.title,callback_data:'fwd:'+channel.id}])},
  });
}

export async function translateSelectedForward(env:Env, choice:Message, reference:string) {
  const owner=choice.chat.id;
  const message=choice.reply_to_message;
  const destination=chatId(reference);
  if (!destination || !message || message.from?.id!==owner || message.chat?.type!=='private' || message.chat.id!==owner) {
    return privateReply(owner,'د ژباړې لپاره اصلي پیغام بیا Forward کړه.');
  }
  const body=sourceText(message);
  if (!body) return privateReply(owner,'د دغه پیغام ژباړه ممکنه نه ده.');
  const channel=await env.DB.prepare("SELECT id,title FROM chats WHERE id=? AND kind='channel'").bind(destination).first<{id:string;title:string}>();
  if (!channel) return privateReply(owner,'دغه چینل نور په ډشبورډ کې وصل نه دی.');
  const origin=message.forward_origin;
  const fromChannel=origin?.type==='channel' && Number.isSafeInteger(origin.chat?.id) && Number.isSafeInteger(origin.message_id) && Number(origin.message_id)>0;
  const identity=fromChannel ? origin?.chat?.id+':'+origin?.message_id : normalizedPost(body);
  const fingerprint='forward:'+identity;
  const username=origin?.chat?.username;
  const link=fromChannel && typeof username==='string' && /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(username)
    ? 'https://t.me/'+username+'/'+origin?.message_id : null;
  const existing=await env.DB.prepare('SELECT id FROM posts WHERE chat=? AND (fingerprint=? OR source=?)')
    .bind(channel.id,await hash(fingerprint),link).first();
  if (existing) return privateReply(owner,'دغه پوسټ له مخکې په دې چینل کې ثبت شوی دی.');
  const translated=cleanPashtoTranslation(await aiText(env,'translate',body,'ps'));
  if (!translated) return privateReply(owner,'پښتو ژباړه اوس بشپړه نه شوه. لږ وروسته بیا هڅه وکړه.');
  const id=await createPost(env,channel.id,translated,link,null,null,now(),'draft',fingerprint);
  if (!id) return privateReply(owner,'دغه پوسټ له مخکې په دې چینل کې ثبت شوی دی.');
  await audit(env,String(owner),'forward_draft',id);
  return privateReply(owner,'مقصد: '+channel.title+'\n\n'+postText({body:translated,source:link,media:null}),{
    reply_markup:{inline_keyboard:[[{text:'خپور یې کړه',callback_data:'post:'+id}]]},
  });
}
