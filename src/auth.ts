import {hash, now, role, token} from './core.ts';
import type {Env} from './core.ts';

export async function issueLink(env: Env, id: string) {
  if (!role(env,id) || !env.PUBLIC_ORIGIN || !/^https:\/\/[a-z0-9.-]+$/i.test(env.PUBLIC_ORIGIN)) return null;
  const code = token();
  await env.DB.prepare("INSERT INTO auth VALUES(?,?,'link',?)").bind(await hash(code),id,now()+120).run();
  return env.PUBLIC_ORIGIN + '/#login=' + code;
}

export async function exchange(env: Env, code: unknown) {
  if (typeof code !== 'string' || !/^[a-f0-9]{64}$/.test(code)) return null;
  const actor = await env.DB.prepare("DELETE FROM auth WHERE hash=? AND kind='link' AND expires>? RETURNING actor")
    .bind(await hash(code),now()).first<string>('actor');
  if (!actor || !role(env,actor)) return null;
  const session = token();
  await env.DB.prepare("INSERT INTO auth VALUES(?,?,'session',?)").bind(await hash(session),actor,now()+28800).run();
  return session;
}

export async function session(request: Request, env: Env) {
  const value = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-zata=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!value) return null;
  const digest = await hash(value);
  const actor = await env.DB.prepare("SELECT actor FROM auth WHERE hash=? AND kind='session' AND expires>?")
    .bind(digest, now()).first<string>('actor');
  const permission = actor && role(env,actor);
  return actor && permission ? {actor, role:permission, digest} : null;
}

export const cookie = (value: string, maxAge: number) => '__Host-zata=' + value +
  '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + maxAge;
