import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleAPI } from './worker/backend.js';

// Execute the real Worker API against SQLite through D1's asynchronous interface.
const sqlite=new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('./drizzle/0000_restaurant.sql',import.meta.url),'utf8').replaceAll('--> statement-breakpoint',''));
const callsTable=readFileSync(new URL('./drizzle/0002_calls.sql',import.meta.url),'utf8');
class Statement {
  constructor(sql,args=[]) { this.sql=sql;this.args=args; }
  bind(...args) { return new Statement(this.sql,args); }
  async first() { return sqlite.prepare(this.sql).get(...this.args)||null; }
  async all() { return {results:sqlite.prepare(this.sql).all(...this.args)}; }
  async run() { const r=sqlite.prepare(this.sql).run(...this.args);return {success:true,meta:{changes:r.changes,last_row_id:Number(r.lastInsertRowid)}}; }
}
const env={DB:{prepare:sql=>new Statement(sql),batch:async stmts=>{sqlite.exec('BEGIN');try{const results=[];for(const s of stmts)results.push(await s.run());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}},ADMIN_PASSWORD:'test-manager-very-long-secret',KITCHEN_PASSWORD:'test-chef-very-long-secret',TABLES_SECRET:'test-tables-signing-key-do-not-use-production'};
const origin='https://jabili.example';
async function call(path,body,cookie='',extra={}) {
  const r=await handleAPI(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{Origin:origin,'X-Menu':'1','Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{}),...extra},body:body===undefined?undefined:JSON.stringify(body)}),env);
  const text=await r.text(); let data;try{data=JSON.parse(text);}catch{data=text;} return {r,data};
}
assert.equal((await call('/healthz')).data.ok,true);
assert.equal((await call('/session')).data.role,null);
assert.equal((await call('/draft')).r.status,401);
const unpublished=(await call('/menu')).data;
assert.equal(unpublished.rows.length,160,'Public visitors can browse a draft preview');
assert.equal(unpublished.preview,true,'Unpublished menu is clearly a preview');
assert.equal(unpublished.open,false,'Unpublished preview cannot accept orders');
assert.equal(unpublished.seat,undefined,'Unpublished preview has no orderable table');
assert.equal((await call('/login',{password:env.ADMIN_PASSWORD},'',{Origin:'https://evil.test'})).r.status,403);
const managerLogin=await call('/login',{password:env.ADMIN_PASSWORD});
assert.equal(managerLogin.data.role,'manager');
assert.match(managerLogin.r.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);
const manager=managerLogin.r.headers.get('set-cookie').split(';')[0];
const chefLogin=await call('/login',{password:env.KITCHEN_PASSWORD});
const chef=chefLogin.r.headers.get('set-cookie').split(';')[0];
assert.equal((await call('/session',undefined,chef)).data.role,'chef');
assert.equal((await call('/draft',undefined,chef)).r.status,403);
assert.equal((await call('/today',undefined,chef)).r.status,403);
const draft=(await call('/draft',undefined,manager)).data;
assert.equal(draft.rows.length,160);
assert.equal(draft.links.length,10);
assert.equal(new Set(draft.links).size,10);
const unpublishedToken=new URL(draft.links[0]).searchParams.get('t');
assert.equal((await call('/menu?t='+unpublishedToken)).data.seat,undefined,'Signed link remains browse-only before publication');
await call('/queue',undefined,chef);
assert.equal((await call('/order',{token:unpublishedToken,receipt:'f'.repeat(48),items:[],note:''})).r.status,409,'Orders rejected until menu is published even with a kitchen online');
sqlite.prepare('UPDATE service SET last_kitchen=0').run();
assert.equal((await call('/publish',{rows:draft.rows,rev:draft.rev,confirmed:false},manager)).r.status,400);
assert.equal((await call('/save',{rows:[{...draft.rows[0],price:-1}],rev:draft.rev},manager)).r.status,400);
assert.equal((await call('/publish',{rows:draft.rows,rev:draft.rev,confirmed:true},manager)).data.rev,2);
assert.equal((await call('/save',{rows:draft.rows,rev:1},manager)).r.status,409);
const token=new URL(draft.links[0]).searchParams.get('t');
assert.equal((await call('/menu?t='+token)).data.seat,1);
assert.equal((await call('/menu?t=1.forged')).data.seat,undefined);
const d=draft.rows.find(d=>d.available&&!d.variants.length&&d.price!==null&&!/estimated/i.test(d.description));
const order={token,receipt:'a'.repeat(48),items:[{id:d.id,name:d.name,price:d.price,option:'',qty:2}],note:'Less spicy'};
assert.equal((await call('/order',order)).r.status,409,'Kitchen presence is required');
assert.equal((await call('/queue',undefined,chef)).r.status,200);
const created=await call('/order',order); assert.equal(created.r.status,201); assert.equal(created.data.total,d.price*2);
assert.equal((await call('/order',order)).data.id,created.data.id,'Retries return same ticket');
assert.equal((await call('/order',{...order,note:'Changed note'})).r.status,409);
assert.equal((await call('/track',{token,receipt:order.receipt})).data.id,created.data.id);
assert.equal((await call('/track',{token,receipt:'b'.repeat(48)})).r.status,404);
assert.equal((await call('/track',{token:'1.forged',receipt:order.receipt})).r.status,403);
assert.equal((await call('/order',{...order,receipt:'c'.repeat(48),items:[{...order.items[0],price:1}]})).r.status,409,'Client cannot change price');
assert.equal((await call('/advance',{id:created.data.id,from:'New',to:'Served'},chef)).r.status,400);
assert.equal((await call('/advance',{id:created.data.id,from:'New',to:'Preparing'},chef)).r.status,200);
assert.equal((await call('/advance',{id:created.data.id,from:'New',to:'Preparing'},chef)).r.status,409,'Stale state rejected');
assert.equal((await call('/advance',{id:created.data.id,from:'Preparing',to:'Ready'},chef)).r.status,200);
assert.equal((await call('/track',{token,receipt:order.receipt})).data.state,'Ready');
assert.equal((await call('/advance',{id:created.data.id,from:'Ready',to:'Served'},chef)).r.status,200);
// Waiter and bill calls
assert.deepEqual((await call('/queue',undefined,chef)).data.calls,[],'Queue works before the calls migration');
sqlite.exec(callsTable);
assert.equal((await call('/call',{token:'1.forged',kind:'Waiter'})).r.status,403);
assert.equal((await call('/call',{token,kind:'Pizza'})).r.status,400);
const called=(await call('/call',{token,kind:'Waiter'})).data.calls;
assert.equal(called.length,1); assert.equal(called[0].done,null);
assert.equal((await call('/call',{token,kind:'Waiter'})).data.calls[0].placed,called[0].placed,'Tapping again keeps the same call');
assert.equal((await call('/call',{token,kind:'Bill'})).data.calls.length,2);
const waiting=(await call('/queue',undefined,chef)).data.calls;
assert.deepEqual(waiting.map(c=>[c.seat,c.kind]).sort(),[[1,'Bill'],[1,'Waiter']]);
const waiter=waiting.find(c=>c.kind==='Waiter');
assert.equal((await call('/attend',waiter)).r.status,401);
assert.equal((await call('/attend',waiter,chef)).r.status,200);
assert.equal((await call('/attend',waiter,chef)).r.status,409,'A call is attended once');
assert.ok((await call('/calls',{token})).data.calls.find(c=>c.kind==='Waiter').done,'Guest sees the call was answered');
assert.equal((await call('/queue',undefined,chef)).data.calls.length,1);
const online=sqlite.prepare('SELECT last_kitchen AS t FROM service').get().t;
sqlite.prepare('UPDATE service SET last_kitchen=0').run();
assert.equal((await call('/call',{token,kind:'Waiter'})).r.status,409,'Calls need a staff screen online');
sqlite.prepare('UPDATE service SET last_kitchen=?').run(online);
// Popular dishes come from real tickets only
const freshCache=()=>{env.DB={...env.DB};};
assert.deepEqual((await call('/menu')).data.popular,[]);
const copy=sqlite.prepare("INSERT INTO tickets(seat,proof,stamp,items,total,note,state,placed,updated) SELECT seat,?,stamp,items,total,note,?,placed,updated FROM tickets WHERE id=?");
copy.run('p1','Served',created.data.id); copy.run('p2','Declined',created.data.id); freshCache();
assert.deepEqual((await call('/menu')).data.popular,[],'Two served tickets and a declined one are not enough');
copy.run('p3','Served',created.data.id); freshCache();
assert.deepEqual((await call('/menu')).data.popular,[d.id]);
sqlite.prepare("DELETE FROM tickets WHERE proof LIKE 'p_'").run();
const beforeVersion=(await call('/changes')).data.version;
const stock=(await call('/today',undefined,manager)).data;
assert.equal((await call('/today',{day:'1900-01-01',id:d.id,name:d.name,hide:true},manager)).r.status,409);
assert.equal((await call('/today',{day:stock.day,id:d.id,name:d.name,hide:true},manager)).r.status,200);
assert.ok(!(await call('/menu')).data.rows.some(row=>row.id===d.id));
assert.notEqual((await call('/changes')).data.version,beforeVersion);
assert.equal((await call('/order',{...order,receipt:'d'.repeat(48)})).r.status,409,'Hidden dish unavailable to new orders');
assert.equal((await call('/track',{token,receipt:order.receipt})).data.state,'Served','Existing tickets survive visibility changes');
sqlite.prepare('UPDATE hidden SET day=?').run('1900-01-01');
assert.ok((await call('/menu')).data.rows.some(row=>row.id===d.id),'Old daily hide expires');
assert.equal((await call('/intake',{open:false},chef)).r.status,200);
assert.equal((await call('/order',{...order,receipt:'e'.repeat(48)})).r.status,409);
assert.equal((await call('/order',order)).data.id,created.data.id,'Accepted receipt retries work while paused');
await call('/intake',{open:true},chef);
sqlite.prepare('UPDATE service SET last_kitchen=0').run();
assert.equal((await call('/menu')).data.open,false);
assert.equal((await call('/qr.svg?table=1',undefined,manager)).r.status,200);
assert.equal((await call('/qr.svg?table=11',undefined,manager)).r.status,400);
assert.equal((await call('/qr.svg?table=1',undefined,chef)).r.status,403);
assert.equal((await call('/logout',{},manager)).r.status,200);
assert.equal((await call('/draft',undefined,manager)).r.status,401);
for(let i=0;i<8;i++) assert.equal((await call('/login',{password:'wrong'},'',{'CF-Connecting-IP':'test-rate-source'})).r.status,401);
assert.equal((await call('/login',{password:'wrong'},'',{'CF-Connecting-IP':'test-rate-source'})).r.status,429);
assert.equal(sqlite.prepare('SELECT count(*) AS n FROM tickets').get().n,1);
assert.ok(!sqlite.prepare('SELECT token FROM sessions').get().token.includes(chef.split('=')[1]),'Session cookie stored as hash');
console.log('Cloud API passed: roles, unpublished draft, price validation, signed tables, idempotent orders, kitchen presence, transitions, daily availability, expiry, sessions and rate limiting.');
sqlite.close();
