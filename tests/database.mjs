import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const schema = ['0001_initial.sql','0002_telegram_relay.sql','0003_telegram_media.sql'].map(name=>readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8')).join('\n');

export function database(path = ':memory:', migrate = true) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON');
  if (migrate) db.exec(schema);
  const make = (query, args = []) => ({
    bind:(...values)=>make(query,values),
    async first(col) {const row=db.prepare(query).get(...args);return col ? row?.[col]??null : row??null},
    async run() {return {meta:{changes:Number(db.prepare(query).run(...args).changes)}}},
    async all() {return {results:db.prepare(query).all(...args)}},
  });
  return {raw:db,prepare:make,async batch(statements){return Promise.all(statements.map(statement=>statement.all()))}};
}

export function example(db) {
  db.raw.exec("INSERT INTO chats(id,kind,title,frequency) VALUES('-1001','channel','Network news',300),('-1002','group','Network lab',300)");
}
