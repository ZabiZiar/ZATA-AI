import type {Env} from './core.ts';

export class TelegramError extends Error {
  readonly code: number;
  readonly retryAfter: number | null;
  constructor(code: number, retryAfter: number | null = null) {
    super('telegram_' + code);
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export async function telegram<T = unknown>(env: Env, method: string, data: object = {}, timeout = 8_000): Promise<T> {
  if (!env.TELEGRAM_BOT_TOKEN || !/^[0-9]+:[A-Za-z0-9_-]+$/.test(env.TELEGRAM_BOT_TOKEN)) throw new TelegramError(401);
  const chat = 'chat_id' in data ? data.chat_id : null;
  const address = typeof chat==='string' && /^-?\d+$/.test(chat) ? Number(chat) : null;
  const body = address!==null && Number.isSafeInteger(address) ? {...data,chat_id:address} : data;
  try {
    const response = await fetch('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/' + method, {
      method:'POST', redirect:'manual', body:JSON.stringify(body), headers:{'content-type':'application/json'}, signal:AbortSignal.timeout(timeout),
    });
    if (response.status >= 300 && response.status < 400) throw new TelegramError(response.status);
    const result = await response.json<{ok:boolean; result:T; error_code?:number; parameters?:{retry_after?:number}}>()
      .catch(() => { throw new TelegramError(response.ok ? 0 : response.status); });
    if (!result.ok) throw new TelegramError(result.error_code ?? response.status, result.parameters?.retry_after ?? null);
    return result.result;
  } catch (error) {
    if (error instanceof TelegramError) throw error;
    // Suppress fetch errors containing the token and treat delivery as unknown.
    throw new TelegramError(0);
  }
}

export const send = (env: Env, chat: number | string, text: string, extra: object = {}, timeout?: number) =>
  telegram(env, 'sendMessage', {chat_id:chat, text:text.slice(0,4000), link_preview_options:{is_disabled:true}, ...extra},timeout);
