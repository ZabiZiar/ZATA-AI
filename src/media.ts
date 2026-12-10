import type {Message} from './group.ts';

const methods = {photo:'sendPhoto',video:'sendVideo',document:'sendDocument'} as const;

export function messageMedia(message: Message) {
  const kind = message.video ? 'video' : 'photo';
  const file = message.video ?? message.photo?.at(-1);
  return file && /^[A-Za-z0-9_-]{20,500}$/.test(file.file_id)
    ? {kind,id:file.file_id,key:file.file_unique_id || file.file_id} : null;
}

export function mediaRequest(kind: string | null, id: string, caption: string) {
  const type = kind === 'document' || kind === 'video' ? kind : 'photo';
  return {method:methods[type],data:{[type]:id,...(caption ? {caption} : {})}};
}

export function captionFits(body: string, source: string | null) {
  return [...[body,source].filter(Boolean).join('\n\n')].length <= 1024;
}
