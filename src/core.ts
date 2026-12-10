export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  AI?: {run(model: string, input: object): Promise<unknown>};
  AI_ENABLED?: string;
  AI_DAILY_CALLS?: string;
  RETENTION_DAYS?: string;
  RECOVERY_LOCK?: string;
  PUBLIC_ORIGIN?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  OWNER_TELEGRAM_ID?: string;
  ADMIN_TELEGRAM_IDS?: string;
  VIEWER_TELEGRAM_IDS?: string;
}

export type Role = 'owner' | 'admin' | 'viewer';
export interface Control {mode: string; paused: number; heartbeat: number | null; backup_at: number | null; forward_chat:string|null}
export interface Chat {
  id: string; kind: 'group' | 'channel'; title: string; language: string;
  style: string; keywords: string; frequency: number; auto_publish: number;
  welcome: string; rules: string; faq: string; allowed_hosts: string;
  flood: number; restrict_seconds: number; summaries: number; auto_join: number; checked: number | null;
}
export interface Post {
  id: string; chat: string; body: string; source: string | null; media: string | null;
  media_kind: string | null; forward_auto: number; fingerprint: string; state: string; due: number;
  updated: number; attempts: number; published: number | null; error: string | null;
}

export const now = () => Math.floor(Date.now() / 1000);
export const day = (time = now()) => new Date(time * 1000).toISOString().slice(0, 10);
export const chars = (value: unknown, limit: number) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
export const bounded = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback;
export const control = (env: Env) => env.DB.prepare('SELECT * FROM control WHERE id=1').first<Control>();
export const active = (state: Control | null) => !!state && !state.paused && state.mode !== 'safe';
export const chatId = (v: unknown) => typeof v === 'string' && /^-[1-9][0-9]{0,15}$/.test(v) ? v : '';
export const postId = (v: unknown) => typeof v === 'string' && /^[a-f0-9-]{36}$/.test(v) ? v : '';
export const validLang = (v: unknown) => v === 'ps' || v === 'fa' || v === 'en' ? v : 'ps';
export const fields = (value: string) => value.split(/[\n,]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
export const changed = (r: D1Result) => !!r.meta.changes;
export const json = (value: unknown, status = 200, headers: HeadersInit = {}) => new Response(JSON.stringify(value), {
  status, headers: {'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer', ...headers},
});

export async function audit(env: Env, actor: string, kind: string, detail: string) {
  await env.DB.prepare('INSERT INTO audit(time,actor,kind,detail) VALUES(?,?,?,?)').bind(now(), actor, kind, detail.slice(0, 300)).run();
}

export async function increment(env: Env, key: string, ceiling = 100_000) {
  return env.DB.prepare(`INSERT INTO daily(day,key,value) VALUES(?,?,1)
    ON CONFLICT(day,key) DO UPDATE SET value=value+1 WHERE value < ? RETURNING value`).bind(day(), key, ceiling).first<number>('value');
}

export async function rate(env: Env, key: string, period: number, ceiling: number) {
  const window = Math.floor(now() / period) * period;
  return env.DB.prepare(`INSERT INTO rate(key,window,count) VALUES(?,?,1)
    ON CONFLICT(key,window) DO UPDATE SET count=count+1 WHERE count < ? RETURNING count`).bind(key, window, ceiling).first<number>('count');
}

export async function hash(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
    byte => byte.toString(16).padStart(2, '0')).join('');
}

export function token() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function sameSecret(expected: string, supplied: string) {
  const [a, b] = await Promise.all([hash(expected), hash(supplied)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

export function role(env: Env, id: string): Role | null {
  if (!/^[1-9][0-9]{0,15}$/.test(id)) return null;
  if (id === env.OWNER_TELEGRAM_ID) return 'owner';
  if (fields(env.ADMIN_TELEGRAM_IDS || '').includes(id)) return 'admin';
  if (fields(env.VIEWER_TELEGRAM_IDS || '').includes(id)) return 'viewer';
  return null;
}

export function publicUrl(value: string) {
  if (!value || value.length > 1800 || /[\x00-\x20\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/.test(url.hostname) ||
        /(?:^|\.)(localhost|internal|local|test|invalid|onion|example)$/.test(url.hostname)) return null;
    url.hash = '';
    return url;
  } catch { return null; }
}

export async function readText(input: Request | Response, limit: number) {
  if (Number(input.headers.get('content-length')) > limit) throw new Error('body_too_large');
  const reader = input.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let size = 0;
  let result = '';
  while (true) {
    const {done, value} = await reader.read();
    if (done) return result + decoder.decode();
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error('body_too_large');
    }
    result += decoder.decode(value, {stream:true});
  }
}

export async function setMode(env: Env, actor: string, mode: string) {
  if (!['manual','semi','auto','safe'].includes(mode)) return false;
  // A mode change cannot clear a publishing stop.
  await env.DB.prepare('UPDATE control SET mode=?, paused=CASE WHEN ?=\'safe\' THEN 1 ELSE paused END WHERE id=1').bind(mode,mode).run();
  await audit(env, actor, 'mode', mode);
  return true;
}

export async function setPause(env: Env, actor: string, paused: boolean) {
  await env.DB.prepare(`UPDATE control SET paused=?,mode=CASE WHEN mode='safe' AND ?=0 THEN 'semi' ELSE mode END WHERE id=1`).bind(+paused,+paused).run();
  await audit(env, actor, 'pause', paused ? 'stopped' : 'resumed');
}
