import {audit, bounded, day, now} from './core.ts';
import type {Env} from './core.ts';
import {telegram} from './telegram.ts';

export async function snapshot(env: Env) {
  const chat = await env.DB.prepare('UPDATE chats SET checked=? WHERE id=(SELECT id FROM chats WHERE checked IS NULL OR checked<? ORDER BY checked LIMIT 1) RETURNING id')
    .bind(now(),now()-86400).first<string>('id');
  if (!chat) return;
  try {
    const count = await telegram<number>(env,'getChatMemberCount',{chat_id:chat});
    if (Number.isSafeInteger(count) && count >= 0) {
      await env.DB.prepare('INSERT INTO snapshots VALUES(?,?,?) ON CONFLICT(chat,day) DO UPDATE SET members=excluded.members').bind(chat,day(),count).run();
    }
  } catch { await audit(env,'system','member_count_error',chat); }
}

export async function maintenance(env: Env) {
  const retention = bounded(Number(env.RETENTION_DAYS),7,365,30);
  const horizon = now() - retention*86400;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM events WHERE id IN (SELECT id FROM events WHERE created<? LIMIT 500)').bind(now()-172800),
    env.DB.prepare('DELETE FROM rate WHERE (key,window) IN (SELECT key,window FROM rate WHERE window<? LIMIT 500)').bind(now()-3600),
    env.DB.prepare('DELETE FROM auth WHERE expires<?').bind(now()),
    env.DB.prepare('DELETE FROM audit WHERE time<?').bind(horizon),
    env.DB.prepare('DELETE FROM moderation WHERE created<?').bind(horizon),
    env.DB.prepare('DELETE FROM discussion WHERE (chat,message) IN (SELECT chat,message FROM discussion WHERE created<? LIMIT 500)').bind(now()-3600),
    env.DB.prepare('DELETE FROM snapshots WHERE day<?').bind(day(horizon)),
    env.DB.prepare('DELETE FROM daily WHERE day<?').bind(day(horizon)),
    env.DB.prepare('DELETE FROM reports WHERE day<?').bind(day(horizon)),
    env.DB.prepare('DELETE FROM telegram_jobs WHERE id IN (SELECT id FROM telegram_jobs WHERE updated<? LIMIT 100)').bind(horizon),
  ]);
}

export async function reports(env: Env) {
  const timestamp = new Date();
  const today = day();
  const periods: [string,number,boolean][] = [['daily',1,true],['weekly',7,timestamp.getUTCDay()===1],['monthly',new Date(Date.UTC(timestamp.getUTCFullYear(),timestamp.getUTCMonth(),0)).getUTCDate(),timestamp.getUTCDate()===1]];
  for (const [period,days,due] of periods) {
    if (!due) continue;
    const metrics = await env.DB.prepare('SELECT key,SUM(value) AS value FROM daily WHERE day>=? AND day<? GROUP BY key').bind(day(now()-days*86400),today).all();
    await env.DB.prepare('INSERT INTO reports VALUES(?,?,?) ON CONFLICT DO NOTHING').bind(period,today,JSON.stringify(metrics.results)).run();
  }
}
