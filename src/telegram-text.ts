import type {Message} from './group.ts';

export function cleanTelegramText(text: string) {
  return text
    .replace(/[\u202a-\u202e\u2066-\u2069]/g,'')
    .replace(/(?<![\p{L}\p{N}_])(?:[a-z][a-z0-9+.-]*:\/\/|www\.|(?:t\.me|telegram\.me|telegram\.dog)\/)[^\s<>"'()[\]{}،؛؟]+/giu,'')
    .replace(/(?<![\p{L}\p{N}_.+\-])@[A-Za-z0-9_]+/gu,'')
    .split(/\r?\n/)
    .map(line=>line.trim().replace(/[ \t]{2,}/g,' '))
    .filter(line=>!/^(?:#[\p{L}\p{M}\p{N}_]+(?:\s+|$))+$/u.test(line))
    .join('\n')
    .replace(/\n{3,}/g,'\n\n')
    .trim();
}

export function telegramPostText(message: Message) {
  const text=message.text||message.caption||'';
  const entities=message.text ? message.entities : message.caption_entities;
  // Telegram's offsets and JavaScript's string indices both count UTF-16 code units.
  const removable=(entities||[]).filter(({type,offset,length})=>
    (type==='url' || type==='mention') && Number.isInteger(offset) && Number.isInteger(length) &&
    offset>=0 && length>0 && offset+length<=text.length);
  let cursor=0;
  let visible='';
  for (const {offset,length} of removable.sort((a,b)=>a.offset-b.offset)) {
    if (offset>cursor) visible+=text.slice(cursor,offset);
    cursor=Math.max(cursor,offset+length);
  }
  // A text_link's hidden URL is carried in the entity, never in the visible text.
  return cleanTelegramText(visible+text.slice(cursor));
}

export function cleanPashtoTranslation(text: string|null) {
  const clean=cleanTelegramText(text??'');
  return /[پښټځڅګږڼېۍ]/u.test(clean) ? clean : null;
}
