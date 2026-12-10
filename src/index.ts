import {api} from './api.ts';
import {webhook} from './bot.ts';
import {publishOne,researchOne} from './content.ts';
import {audit,control,json,now} from './core.ts';
import type {Env} from './core.ts';
import {translateOne} from './relay.ts';
import {maintenance,reports,snapshot} from './metrics.ts';

async function cron(env: Env) {
  await env.DB.prepare('UPDATE control SET heartbeat=? WHERE id=1').bind(now()).run();
  const minute = new Date().getUTCMinutes();
  const work = [['translation',translateOne],['publication',publishOne],['members',snapshot],['research',researchOne]] as const;
  for (const [name,task] of work) {
    try { await task(env); }
    catch { await audit(env,'system','cron_error',name).catch(() => {}); }
  }
  if (minute < 5) await reports(env).catch(() => audit(env,'system','cron_error','reports'));
  await maintenance(env).catch(() => audit(env,'system','cron_error','retention'));
}

export default {
  async fetch(request: Request, env: Env, ctx?:ExecutionContext) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/health' && request.method === 'GET') {
        const state = await control(env);
        const running = !!state?.heartbeat && state.heartbeat > now()-900;
        return json({database:!!state,heartbeat:running},state ? 200 : 503);
      }
      if (env.RECOVERY_LOCK==='true' && (url.pathname==='/telegram/webhook' || (url.pathname.startsWith('/api/') && request.method!=='GET'))) return json({error:'recovery_lock'},503);
      if (url.pathname === '/telegram/webhook') {
        if (request.method!=='POST') return json({error:'method'},405);
        return webhook(request,env,
          ()=>ctx?.waitUntil(translateOne(env).then(()=>publishOne(env))
            .catch(()=>audit(env,'system','relay_background_error','Telegram relay'))),
          id=>ctx?.waitUntil(publishOne(env,id)
            .catch(()=>audit(env,'system','forward_background_error',id))),
        ).catch(()=>json({error:'retry'},503));
      }
      if (url.pathname.startsWith('/api/')) return await api(request,env,url);
      const response = await env.ASSETS.fetch(request);
      const headers = new Headers(response.headers);
      headers.set('content-security-policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; form-action 'self'; object-src 'none'");
      headers.set('referrer-policy','no-referrer');
      headers.set('x-content-type-options','nosniff');
      return new Response(response.body,{status:response.status,headers});
    } catch { return json({error:'unavailable'},503); }
  },
  scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (env.RECOVERY_LOCK!=='true') ctx.waitUntil(cron(env));
  },
};
