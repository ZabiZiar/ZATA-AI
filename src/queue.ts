import {now} from './core.ts';
import type {Env} from './core.ts';
import {send,telegram} from './telegram.ts';

const size=5;
const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kabul',dateStyle:'short',timeStyle:'short'});
type Row={title:string;body:string;media_kind:string|null;state:string;blocked:number;earliest:number;total:number};
function describe(row:Row,time:number) {
  if (row.state==='sending') return 'لېږل کېږي';
  if (row.state==='uncertain') return 'رسېدل یې تایید شوي نه دي';
  if (row.state==='failed') return 'لېږل ناکام شول';
  if (row.state==='draft') return 'مسوده · تایید ته پاتې';
  if (row.blocked) return 'خپرول ځنډېدلي';
  if (row.earliest>time) return 'تر دې وخت وروسته · '+clock.format(new Date(row.earliest*1000));
  return 'خپرولو ته چمتو';
}

export async function showQueue(env:Env,chat:number,page=0,messageId?:number,previousText?:string) {
  const rows=await env.DB.prepare(`SELECT c.title,substr(p.body,1,141) body,p.media_kind,p.state,
    COUNT(*) OVER() total,
    MAX(p.due,COALESCE((SELECT MAX(prev.published) FROM posts prev WHERE prev.chat=p.chat),0)+c.frequency) earliest,
    (a.paused=1 OR a.mode='safe' OR (p.forward_auto=1 AND
      (a.mode='manual' OR a.forward_chat IS NOT p.chat OR NOT EXISTS
       (SELECT 1 FROM telegram_channels t WHERE t.id=p.chat AND t.connected=1 AND t.can_post=1)))
      OR (p.relay_route IS NOT NULL AND (a.mode!='auto' OR c.auto_publish=0 OR NOT EXISTS
       (SELECT 1 FROM telegram_routes r JOIN telegram_channels s ON s.id=r.source_chat
        JOIN telegram_channels d ON d.id=r.destination WHERE r.id=p.relay_route AND r.enabled=1
        AND s.connected=1 AND d.connected=1 AND d.can_post=1)))) blocked
    FROM posts p JOIN chats c ON c.id=p.chat JOIN control a ON a.id=1
    WHERE p.state IN ('scheduled','sending','draft','failed','uncertain')
    ORDER BY CASE p.state WHEN 'sending' THEN 0 WHEN 'scheduled' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END,
      earliest,p.due,p.id LIMIT ? OFFSET ?`).bind(size,page*size).all<Row>();
  if (!rows.results.length && page) return showQueue(env,chat,0,messageId);
  const total=rows.results[0]?.total??0;
  const time=now();
  const lines=rows.results.map((row,i)=>{
    const text=Array.from(row.body.replace(/\s+/g,' '));
    const preview=text.slice(0,140).join('')+(text.length>140?'…':'');
    const icon=row.media_kind==='video'?'🎬':row.media_kind==='photo'?'📷':row.media_kind?'📎':'';
    return (page*size+i+1)+'. '+row.title+' · '+describe(row,time)+'\n'+icon+' '+preview;
  });
  const heading=total?'د خپرولو کتار · '+total+' پوسټونه\nپاڼه '+(page+1)+' / '+Math.ceil(total/size)+' · د کابل وخت':'د خپرولو کتار تش دی.';
  const text=[heading,...lines].join('\n\n');
  const buttons=[];
  if (page) buttons.push({text:'مخکینۍ',callback_data:'queue:'+(page-1)});
  buttons.push({text:'تازه کول',callback_data:'queue:'+page});
  if ((page+1)*size<total) buttons.push({text:'راتلونکې',callback_data:'queue:'+(page+1)});
  const reply_markup={inline_keyboard:[buttons]};
  if (messageId && previousText===text) return;
  if (messageId) await telegram(env,'editMessageText',{chat_id:chat,message_id:messageId,text,reply_markup,link_preview_options:{is_disabled:true}});
  else await send(env,chat,text,{reply_markup});
}
