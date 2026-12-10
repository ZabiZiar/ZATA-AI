import {active, audit, chatId, control, hash, json, now, rate} from './core.ts';
import type {Env} from './core.ts';
import {aiResult, createPost, normalizedPost, postText} from './content.ts';
import type {Message} from './group.ts';
import {captionFits,mediaRequest,messageMedia} from './media.ts';
import {cleanPashtoTranslation,telegramPostText} from './telegram-text.ts';

const albumMessage='د البوم عکسونه یا ویډیوګانې یو په یو Forward کړه.';
const unsupportedMessage='د Forward اجازه لرونکی متن، عکس یا ویډیو راولېږه. متن تر ۱۸۰۰ تورو پورې کېدای شي.';

function forwardedPost(message:Message) {
  if (!message.forward_origin || message.has_protected_content || message.media_group_id) return null;
  const body=telegramPostText(message);
  const media=messageMedia(message);
  if (body.length>1800 || (!media && (!body || message.photo || message.video || message.document))) return null;
  return {body,media};
}

function privateReply(chat:number, text:string, extra:object={}) {
  return json({method:'sendMessage',chat_id:chat,text,link_preview_options:{is_disabled:true},...extra});
}

export async function forwardSetup(env:Env, owner:number) {
  const channels=await env.DB.prepare(`SELECT c.id,c.title FROM chats c JOIN telegram_channels t ON t.id=c.id
    WHERE c.kind='channel' AND t.connected=1 AND t.can_post=1 ORDER BY c.title LIMIT 25`).all<{id:string;title:string}>();
  if (!channels.results.length) {
    return privateReply(owner,'بوټ خپل چینل ته د اډمین په توګه ورزیات کړه او د Post Messages اجازه ورکړه. که چینل دلته ښکاره نه شو، په ډشبورډ کې یې یو ځل ونښلوه.');
  }
  return privateReply(owner,'خپل د خپرولو چینل وټاکه. له دې وروسته ستا Forward شوي پوسټونه همدلته په اتومات ډول خپرېږي. یوازې هغه پوسټونه Forward کړه چې د بیا خپرولو اجازه یې لرې.',{
    reply_markup:{inline_keyboard:channels.results.map(channel=>[{text:channel.title,callback_data:'fwdset:'+channel.id}])},
  });
}

export async function setForwardDestination(env:Env, owner:number, reference:null|string) {
  const id=reference===null ? null : chatId(reference);
  const channel=id ? await env.DB.prepare(`SELECT c.title FROM chats c JOIN telegram_channels t ON t.id=c.id
    WHERE c.id=? AND c.kind='channel' AND t.connected=1 AND t.can_post=1`).bind(id).first<{title:string}>() : null;
  if (reference!==null && !channel) return privateReply(owner,'په دغه چینل کې د بوټ د خپرولو اجازه تایید نه شوه.');
  await env.DB.batch([
    env.DB.prepare('UPDATE control SET forward_chat=? WHERE id=1').bind(id),
    env.DB.prepare(`UPDATE posts SET state='draft',forward_auto=0,updated=? WHERE forward_auto=1
      AND state='scheduled' AND chat IS NOT ?`).bind(now(),id),
  ]);
  await audit(env,String(owner),id?'forward_auto_enabled':'forward_auto_disabled',id??'');
  return privateReply(owner,channel
    ? 'اتومات خپرول فعال شول · '+channel.title+'\nاوس پوسټ دې چټ ته Forward کړه. د بندولو لپاره /forwardoff ولیکه.'
    : 'اتومات Forward خپرول بند شول. پاتې پوسټونه د مسودې په توګه ساتل شوي.');
}

export async function pickForwardDestination(env:Env, message:Message, onQueued?:(id:string)=>void) {
  const owner=message.chat.id;
  if (!await rate(env,'forward:'+owner,60,6)) return privateReply(owner,'لږ تم شه، بیا پوسټ Forward کړه.');
  const post=forwardedPost(message);
  if (!post) return privateReply(owner,message.media_group_id ? albumMessage : unsupportedMessage);
  const state=await control(env);
  if (!active(state) || (post.body && (!env.AI || env.AI_ENABLED!=='true'))) {
    return privateReply(owner,'دا کار اوس ځنډول شوی دی. د ډشبورډ امستنې وګوره.');
  }
  if (state?.forward_chat && state.mode!=='manual') {
    return translateForward(env,message,state.forward_chat,true,onQueued);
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
  return translateForward(env,message,destination,false);
}

async function translateForward(env:Env, message:Message, destination:string, automatic:boolean, onQueued?:(id:string)=>void) {
  const owner=message.chat.id;
  const post=forwardedPost(message);
  if (!post) return privateReply(owner,message.media_group_id ? albumMessage : unsupportedMessage);
  if (!active(await control(env))) return privateReply(owner,'دا کار اوس ځنډول شوی دی.');
  const {body,media}=post;
  const channel=await env.DB.prepare("SELECT id,title FROM chats WHERE id=? AND kind='channel'").bind(destination).first<{id:string;title:string}>();
  if (!channel) return privateReply(owner,'دغه چینل نور په ډشبورډ کې وصل نه دی.');
  const origin=message.forward_origin;
  const fromChannel=origin?.type==='channel' && Number.isSafeInteger(origin.chat?.id) && Number.isSafeInteger(origin.message_id) && Number(origin.message_id)>0;
  const identity=fromChannel ? origin?.chat?.id+':'+origin?.message_id : (media ? media.kind+':'+media.key+':' : '')+normalizedPost(body);
  const fingerprint='forward:'+identity;
  const username=origin?.chat?.username;
  const link=fromChannel && typeof username==='string' && /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(username)
    ? 'https://t.me/'+username+'/'+origin?.message_id : null;
  const existing=await env.DB.prepare('SELECT id FROM posts WHERE chat=? AND (fingerprint=? OR source=?)')
    .bind(channel.id,await hash(fingerprint),link).first();
  if (existing) return privateReply(owner,'دغه پوسټ له مخکې په دې چینل کې ثبت شوی دی.');
  let translated='';
  if (body) {
    for (const style of ['', 'Translate the entire text into natural Afghan Pashto in Pashto script. Return only the translation.']) {
      const result=await aiResult(env,'translate',body,'ps',style);
      if (result.error==='disabled') return privateReply(owner,'ژباړه اوس بنده ده. د بوټ امستنې وګوره.');
      if (result.error==='limit') return privateReply(owner,'د بوټ د نن ورځې د AI غوښتنو حد پوره شو. د کابل پر وخت د سهار له ۴:۳۰ وروسته پوسټ بیا Forward کړه.');
      if (result.error==='service') return privateReply(owner,'د Cloudflare AI غوښتنه ناکامه شوه. لږ وروسته پوسټ بیا Forward کړه.');
      translated=cleanPashtoTranslation(result.text)??'';
      if (translated) break;
    }
    if (!translated) return privateReply(owner,'له دوو هڅو وروسته بوټ بشپړه پښتو ژباړه تایید نه کړه. پوسټ کتار ته داخل نه شو.');
  }
  const tooLong=!!media && !captionFits(translated,link);
  const scheduled=automatic && !tooLong;
  const id=await createPost(env,channel.id,translated,link,media?.id??null,media?.kind??null,now(),
    scheduled?'scheduled':'draft',fingerprint,null,scheduled);
  if (!id) return privateReply(owner,scheduled
    ? 'پوسټ په کتار کې داخل نه شو. ښايي مخکې ثبت شوی وي یا د خپرولو اجازه بدله شوې وي.'
    : 'دغه پوسټ له مخکې په دې چینل کې ثبت شوی دی.');
  await audit(env,String(owner),scheduled?'forward_scheduled':'forward_draft',id);
  if (scheduled) {
    onQueued?.(id);
    return privateReply(owner,'پوسټ د اتومات خپرولو کتار ته داخل شو · '+channel.title);
  }
  const preview=postText({body:translated,source:link,media:media?.id??null});
  const reply_markup={inline_keyboard:[[{text:'خپور یې کړه',callback_data:'post:'+id}]]};
  const destinationLabel='مقصد: '+channel.title;
  if (!media) return privateReply(owner,destinationLabel+'\n\n'+preview,{reply_markup});
  if (tooLong) {
    return privateReply(owner,destinationLabel+'\nلیک تر اجازې اوږد دی. د مسودې لیک په ډشبورډ کې لنډ کړه.\n\n'+preview);
  }
  const {method,data}=mediaRequest(media.kind,media.id,
    captionFits(destinationLabel+'\n\n'+translated,link) ? destinationLabel+(preview ? '\n\n'+preview : '') : preview);
  return json({method,chat_id:owner,...data,reply_markup});
}
