import { renderSVG } from 'uqr';
import JSZip from 'jszip';
import seed from './seed.js';
import art from './art.js';

const encoder = new TextEncoder();
const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const send = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { ...jsonHeaders, ...headers } });
const fail = (message, status = 400) => { const e = new Error(message); e.status = status; throw e; };
const hex = (bytes) => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const hash = async (s) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(s)));
const random = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const transitions = { New: ['Preparing', 'Declined'], Preparing: ['Ready', 'Declined'], Ready: ['Served'], Served: [], Declined: [] };
const routes = new Set(['/healthz','/session','/login','/logout','/menu','/changes','/order','/track','/call','/calls','/attend','/queue','/intake','/advance','/today','/links','/draft','/save','/publish','/upload','/ocr','/qr.svg','/qr.png','/tables.zip']);
const initialized = new WeakMap();
const popularity = new WeakMap();
// Dishes guests really ordered: on at least 3 separate tickets in 30 days. Recounted every 10 minutes.
async function popularDishes(db, rows) {
  let known = popularity.get(db);
  if (!known || known.at < Date.now() - 600000) {
    try {
      const list = (await db.prepare("SELECT json_extract(i.value,'$.name') AS name, json_extract(i.value,'$.category') AS category, COUNT(DISTINCT t.id) AS n FROM tickets t, json_each(t.items) i WHERE t.placed>? AND t.state<>'Declined' GROUP BY 1,2 HAVING n>=3 ORDER BY n DESC,1 LIMIT 8").bind(Date.now()-30*86400000).all()).results;
      known = { at: Date.now(), list };
    } catch (e) { console.error('Popular dishes unavailable', e?.message); known = { at: Date.now(), list: [] }; }
    popularity.set(db, known);
  }
  return known.list.map(p => rows.find(d => d.name === p.name && d.category === p.category)?.id).filter(Boolean);
}
async function initialize(db, demo = false) {
  if (!initialized.has(db)) initialized.set(db, db.batch([
    db.prepare('INSERT OR IGNORE INTO menu(id,draft,live,rev) VALUES(1,?,?,1)').bind(JSON.stringify(seed),demo?JSON.stringify(seed):null),
    db.prepare('INSERT OR IGNORE INTO service(id,open,last_kitchen) VALUES(1,1,0)')
  ]).catch(e => { initialized.delete(db); throw e; }));
  await initialized.get(db);
}

function validate(rows) {
  const check = (ok, field) => { if (!ok) fail('Check ' + field); };
  const str = s => typeof s === 'string' && s.trim().length > 0 && s.length <= 120;
  const amount = n => n === null || (typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 100000 && Math.abs(n * 100 - Math.round(n * 100)) < .000001);
  check(Array.isArray(rows) && rows.length > 0 && rows.length <= 2000, 'menu size');
  const ids = new Set();
  for (const d of rows) {
    check(d && str(d.id) && /^[\w-]+$/.test(d.id) && !ids.has(d.id), 'unique ID'); ids.add(d.id);
    check(str(d.category) && str(d.name) && amount(d.price) && ['v','n','m','u'].includes(d.type), d.name || 'dish');
    for (const k of ['te','description','sub','spice','allergens']) check(d[k] === undefined || (typeof d[k] === 'string' && d[k].length <= 800), k);
    check(!d.image || /^\/media\/[a-f0-9-]{36}\.webp$/.test(d.image), 'photo');
    check(typeof d.available === 'boolean' && typeof d.featured === 'boolean' && Array.isArray(d.variants) && d.variants.length <= 60, 'flags or options');
    const names = new Set();
    for (const v of d.variants) { check(v && str(v.name) && !names.has(v.name) && amount(v.price) && ['v','n','u'].includes(v.type), 'options for ' + d.name); names.add(v.name); }
    if (d.type === 'm') check(d.variants.length, 'mixed options');
  }
  return rows;
}
const cleanTicket = row => ({ id: row.id, seat: row.seat, items: JSON.parse(row.items), total: row.total, note: row.note, state: row.state, placed: row.placed, updated: row.updated });

export async function handleAPI(request, env) {
  const url = new URL(request.url), path = url.pathname;
  if (!routes.has(path) && !path.startsWith('/media/')) return null;
  try {
    if (!env.DB) return send({ error: 'Restaurant database is not configured.' }, 503);
    if (!['GET','POST'].includes(request.method)) return send({ error: 'Method not allowed' }, 405);
    const post = request.method === 'POST';
    if (post && (request.headers.get('Origin') !== url.origin || request.headers.get('X-Menu') !== '1')) return send({ error: 'Invalid origin' }, 403);
    const db = env.DB;
    const first = (sql, ...args) => db.prepare(sql).bind(...args).first();
    const run = (sql, ...args) => db.prepare(sql).bind(...args).run();
    const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
    const body = async (limit = 10000000) => {
      if (Number(request.headers.get('content-length') || 0) > limit) fail('File too large', 413);
      const reader = request.body?.getReader();
      if (!reader) return new Uint8Array();
      const chunks = []; let size = 0;
      while (true) { const {done,value} = await reader.read(); if (done) break; size += value.byteLength; if (size > limit) { await reader.cancel(); fail('File too large', 413); } chunks.push(value); }
      const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.byteLength; } return bytes;
    };
    const json = async () => { try { const value=JSON.parse(new TextDecoder().decode(await body(['/order','/track','/login','/call','/calls'].includes(path) ? 48000 : 10000000))); if(!value||typeof value!=='object'||Array.isArray(value)) fail('Invalid request data'); return value; } catch(e) { if(e.status) throw e; fail('Invalid request data'); } };

    if (!post && path === '/healthz') {
      // Verify migration-owned tables rather than reporting a database-only ping.
      await first('SELECT id FROM menu WHERE id=1');
      await first('SELECT id FROM service WHERE id=1');
      return send({ ok: true, storage: 'D1' });
    }
    const token = request.headers.get('Cookie')?.match(/(?:^|;\s*)jabili=([a-f0-9]{64})(?:;|$)/)?.[1];
    const session = token ? await first('SELECT role FROM sessions WHERE token=? AND expires>?', await hash(token), Date.now()) : null;
    const role = session?.role || null, staff = !!role, manager = role === 'manager';
    if (!post && path === '/session') return send({ role });
    if (post && path === '/login') {
      const minimum = env.DEMO_MODE === 'true' ? 8 : 16;
      if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < minimum || !env.KITCHEN_PASSWORD || env.KITCHEN_PASSWORD.length < minimum || env.ADMIN_PASSWORD === env.KITCHEN_PASSWORD) return send({ error: 'Staff access has not been configured.' }, 503);
      const source = await hash(request.headers.get('CF-Connecting-IP') || request.headers.get('X-Real-IP') || 'unknown');
      const now = Date.now(), attempt = await first('SELECT count,started FROM login_attempts WHERE source=?', source);
      if (attempt && attempt.started > now - 60000 && attempt.count >= 8) return send({ error: 'Try again in one minute' }, 429);
      const supplied = await hash(String((await json()).password || ''));
      const managerMatch = supplied === await hash(env.ADMIN_PASSWORD), chefMatch = supplied === await hash(env.KITCHEN_PASSWORD);
      if (!managerMatch && !chefMatch) {
        await run('INSERT INTO login_attempts(source,count,started) VALUES(?,1,?) ON CONFLICT(source) DO UPDATE SET count=CASE WHEN started>? THEN count+1 ELSE 1 END,started=CASE WHEN started>? THEN started ELSE excluded.started END', source, now, now-60000, now-60000);
        return send({ error: 'Incorrect password' }, 401);
      }
      const id = random(), signedRole = managerMatch ? 'manager' : 'chef';
      await db.batch([db.prepare('DELETE FROM login_attempts WHERE source=? OR started<?').bind(source,now-60000),db.prepare('DELETE FROM sessions WHERE expires<?').bind(now),db.prepare('INSERT INTO sessions(token,role,expires) VALUES(?,?,?)').bind(await hash(id), signedRole, now+28800000)]);
      return send({ ok: true, role: signedRole },200,{ 'Set-Cookie': `jabili=${id}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800` });
    }
    if (post && path === '/logout') {
      if (token) await run('DELETE FROM sessions WHERE token=?', await hash(token));
      return send({ ok: true },200,{ 'Set-Cookie':'jabili=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0' });
    }
    // Seed data is runtime content; schema changes belong to deployment migrations.
    await initialize(db, env.DEMO_MODE === 'true');
    const getMenu = () => first('SELECT draft,live,rev FROM menu WHERE id=1');
    const hidden = async () => (await all('SELECT id FROM hidden WHERE day=? ORDER BY id', today())).map(r => r.id);
    const getService = () => first('SELECT open,last_kitchen FROM service WHERE id=1');
    const isOpen = s => !!s.open && s.last_kitchen > Date.now()-45000;
    const visible = async (menu) => { const off = new Set(await hidden()); return JSON.parse(menu.live || '[]').filter(d => !off.has(d.id)); };
    const tableTokens = async () => {
      if (!env.TABLES_SECRET || env.TABLES_SECRET.length < 24) fail('Table codes have not been configured.',503);
      const key = await crypto.subtle.importKey('raw',encoder.encode(env.TABLES_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
      return await Promise.all(Array.from({length:10}, async (_,i) => {
        const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key,encoder.encode('table/'+(i+1))));
        const tag = btoa(String.fromCharCode(...signature)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','').slice(0,13);
        return (i+1)+'.'+tag;
      }));
    };
    const origin = env.PUBLIC_URL ? new URL(env.PUBLIC_URL).origin : url.origin;
    const tableLinks = async () => (await tableTokens()).map(t => origin+'/?t='+t);
    const tableOf = async t => { if(typeof t!=='string'||!/^(10|[1-9])\.[A-Za-z0-9_-]{13}$/.test(t)) return undefined; const idx = (await tableTokens()).indexOf(t); return idx < 0 ? undefined : idx+1; };
    const version = async (menu) => await hash(JSON.stringify([menu.rev,await hidden(),isOpen(await getService())]));
    if (!post && path === '/changes') { const menu=await getMenu(); return send({ version: await version(menu) }); }
    if (!post && path === '/menu') {
      const menu = await getMenu(), preview = !menu.live || (manager && url.searchParams.has('preview'));
      const rows = preview ? JSON.parse(menu.draft) : await visible(menu);
      const references = Object.fromEntries(rows.filter(d => art[d.id]?.name === d.name && art[d.id]?.category === d.category && !d.image).map(d => [d.id,d.name]));
      return send({ rows,references, popular: preview ? [] : await popularDishes(db, rows), version:await version(menu), preview, seat: preview ? undefined : await tableOf(url.searchParams.get('t')), open:!preview && isOpen(await getService()) });
    }
    if (post && ['/order','/track'].includes(path)) {
      const b=await json(), seat=await tableOf(b.token);
      if (!seat || typeof b.receipt !== 'string' || !/^[a-f0-9]{48}$/.test(b.receipt)) return send({error:'Scan the code on your table.'},403);
      const proof=await hash(seat+':'+b.receipt), existing=await first('SELECT * FROM tickets WHERE proof=?',proof);
      if(path==='/track') return existing ? send(cleanTicket(existing)) : send({error:'No order found'},404);
      const stamp=await hash(JSON.stringify([b.items,b.note]));
      if(existing) return existing.stamp===stamp ? send(cleanTicket(existing)) : send({error:'Order already sent. Check its status.'},409);
      if(!isOpen(await getService())) return send({error:'Ordering is paused. Please speak to staff.'},409);
      const menu=await getMenu(); if(!menu.live) return send({error:'Menu not yet published.'},409);
      if(!Array.isArray(b.items)||!b.items.length||b.items.length>50||typeof b.note!=='string'||b.note.length>180) return send({error:'Check quantities and note.'},400);
      const rows=await visible(menu),items=[],seen=new Set(); let total=0,units=0;
      for(const item of b.items) {
        const d=rows.find(d=>d.id===item?.id), key=JSON.stringify([item?.id,item?.option]);
        if(!d?.available||seen.has(key)||!Number.isInteger(item.qty)||item.qty<1||item.qty>99) return send({error:'Item unavailable or invalid quantity. Refresh the menu.'},409);
        seen.add(key); const v=d.variants.find(v=>v.name===item.option);
        if(d.variants.length ? !v : item.option!=='') return send({error:'Check the selected preparation.'},409);
        const price=v?v.price:d.price;
        if(price===null||(/estimated/i.test(d.description||'')&&(!v||v.name==='Half'))) return send({error:'Please confirm the price of '+d.name+' with staff and order it separately.'},409);
        if(item.price!==price||item.name!==d.name) return send({error:'The menu changed. Refresh and review your total.'},409);
        total+=Math.round(price*100)*item.qty; units+=item.qty;
        items.push({name:d.name,sub:d.sub,category:d.category,option:item.option,price,qty:item.qty,type:v?.type||d.type});
      }
      if(units>99) return send({error:'Up to 99 portions per ticket.'},400);
      const now=Date.now(),recent=await first('SELECT COUNT(*) AS n FROM tickets WHERE seat=? AND placed>?',seat,now-60000);
      if(recent.n>=12) return send({error:'Too many tickets. Ask staff or retry in one minute.'},429);
      // Unique receipt proof makes concurrent retries idempotent across Worker instances.
      const inserted=await run("INSERT OR IGNORE INTO tickets(seat,proof,stamp,items,total,note,state,placed,updated) VALUES(?,?,?,?,?,?,'New',?,?)",seat,proof,stamp,JSON.stringify(items),total/100,b.note.trim(),now,now);
      const ticket=await first('SELECT * FROM tickets WHERE proof=?',proof);
      if(ticket.stamp!==stamp) return send({error:'Order already sent. Check its status.'},409);
      return send(cleanTicket(ticket),inserted.meta.changes?201:200);
    }
    if (post && ['/call','/calls'].includes(path)) {
      const b=await json(), seat=await tableOf(b.token);
      if(!seat) return send({error:'Scan the code on your table.'},403);
      if(path==='/call') {
        if(!['Waiter','Bill'].includes(b.kind)) fail('Choose waiter or bill');
        if((await getService()).last_kitchen<=Date.now()-45000) return send({error:'Our staff screen is offline. Please ask a member of staff.'},409);
        // One row per table and kind, so tapping again never queues duplicates.
        await run('INSERT INTO calls(seat,kind,placed,done) VALUES(?,?,?,NULL) ON CONFLICT(seat,kind) DO UPDATE SET placed=excluded.placed,done=NULL WHERE calls.done IS NOT NULL',seat,b.kind,Date.now());
      }
      return send({calls:await all('SELECT kind,placed,done FROM calls WHERE seat=? AND (done IS NULL OR done>?) ORDER BY placed',seat,Date.now()-300000),now:Date.now()});
    }
    if (path.startsWith('/media/') && !post) {
      if(!/^\/media\/[a-f0-9-]{36}\.webp$/.test(path)) return send({error:'Image not found'},404);
      const menu=await getMenu(); if(!manager && !menu.live?.includes(path)) return send({error:'Image not found'},404);
      const object=await env.BUCKET?.get(path.slice(1));
      return object ? new Response(object.body,{headers:{'Content-Type':'image/webp','Cache-Control':'public,max-age=3600','X-Content-Type-Options':'nosniff'}}) : send({error:'Image not found'},404);
    }
    if(!staff) return send({error:'Sign in to continue'},401);
    if(!post && path==='/queue') {
      const now=Date.now(); await run('UPDATE service SET last_kitchen=? WHERE id=1 AND last_kitchen<?',now,now-10000);
      const tickets=await all("SELECT * FROM tickets WHERE state IN ('New','Preparing','Ready') OR updated>? ORDER BY placed,id",now-12*3600000);
      // Orders must keep flowing even if the calls table has not been created yet.
      const calls=await all('SELECT seat,kind,placed FROM calls WHERE done IS NULL ORDER BY placed').catch(()=>[]);
      return send({open:isOpen(await getService()),tickets:tickets.map(cleanTicket),calls,now});
    }
    if(post && path==='/intake') { const b=await json(); if(typeof b.open!=='boolean') fail('Invalid action'); await run('UPDATE service SET open=? WHERE id=1',Number(b.open)); return send({open:isOpen(await getService())}); }
    if(post && path==='/advance') {
      const b=await json(); if(!Number.isSafeInteger(b.id)||!Object.hasOwn(transitions,b.from)||!transitions[b.from].includes(b.to)) fail('Invalid action');
      const changed=await run('UPDATE tickets SET state=?,updated=? WHERE id=? AND state=?',b.to,Date.now(),b.id,b.from);
      return changed.meta.changes ? send({ok:true}) : send({error:'This ticket has already changed.'},409);
    }
    if(post && path==='/attend') {
      const b=await json(); if(!Number.isInteger(b.seat)||!['Waiter','Bill'].includes(b.kind)||!Number.isSafeInteger(b.placed)) fail('Invalid action');
      const changed=await run('UPDATE calls SET done=? WHERE seat=? AND kind=? AND placed=? AND done IS NULL',Date.now(),b.seat,b.kind,b.placed);
      return changed.meta.changes ? send({ok:true}) : send({error:'Someone has already attended this table.'},409);
    }
    if(!manager) return send({error:'Manager access required'},403);
    if(path==='/today') {
      const menu=await getMenu(),list=JSON.parse(menu.live||'[]').map(({id,name,category,sub,available})=>({id,name,category,sub,available}));
      if(post) { const b=await json(); if(b.day!==today()||typeof b.hide!=='boolean'||!list.some(d=>d.id===b.id&&d.name===b.name)) return send({error:'The menu or day changed. Reopen daily availability.'},409);
        if(b.hide) await run('INSERT INTO hidden(id,day) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET day=excluded.day',b.id,today()); else await run('DELETE FROM hidden WHERE id=?',b.id);
      }
      return send({list,hidden:await hidden(),day:today()});
    }
    if(!post && path==='/links') { const menu=await getMenu(); return send({links:await tableLinks(),origin,lan:false,live:!!menu.live}); }
    if(!post && path==='/draft') { const menu=await getMenu(); return send({rows:JSON.parse(menu.draft),rev:menu.rev,origin,links:await tableLinks(),local:false,published:!!menu.live}); }
    if(post && ['/save','/publish'].includes(path)) {
      const {rows,rev,confirmed}=await json(), data=JSON.stringify(validate(rows)),menu=await getMenu();
      if(path==='/publish'&&(!confirmed||data!==menu.draft)) return send({error:'Save and review the draft first'},400);
      const field=path==='/save'?'draft':'live';
      const changed=await run(`UPDATE menu SET ${field}=?,rev=rev+1 WHERE id=1 AND rev=?`,data,rev);
      return changed.meta.changes ? send({rev:rev+1}) : send({error:'Draft changed elsewhere. Reload before editing.'},409);
    }
    if(post && path==='/upload') {
      if(!env.BUCKET) return send({error:'Image storage is not configured.'},503);
      const bytes=await body(5000000);
      const magic=new TextDecoder().decode(bytes.slice(0,4)),format=new TextDecoder().decode(bytes.slice(8,12));
      if(magic!=='RIFF'||format!=='WEBP') return send({error:'Choose a WebP image or convert the photograph before uploading.'},415);
      const image='/media/'+crypto.randomUUID()+'.webp';
      await env.BUCKET.put(image.slice(1),bytes,{httpMetadata:{contentType:'image/webp'}}); return send({image});
    }
    if(post && path==='/ocr') return send({error:'Photo text extraction is unavailable on this host. Compare the source preview and enter one dish per line, ending with its price.'},422);
    if(!post && ['/qr.svg','/qr.png','/tables.zip'].includes(path)) {
      const table=url.searchParams.get('table')||''; if(table&&!/^(10|[1-9])$/.test(table)) fail('Use table 1–10');
      const links=await tableLinks();
      const qr=i=>renderSVG(i?links[i-1]:origin+'/',{border:4,ecc:'M',boostEcc:false,pixelSize:24});
      if(path==='/qr.svg') return new Response(qr(Number(table)),{headers:{'Content-Type':'image/svg+xml','Cache-Control':'no-store'}});
      if(path==='/qr.png') return send({error:'Use the SVG download or print table codes.'},422);
      const zip=new JSZip(); links.forEach((link,i)=>zip.file('Jabili-Table-'+String(i+1).padStart(2,'0')+'.svg',qr(i+1)));
      zip.file('Addresses.txt',links.map((link,i)=>'Table '+(i+1)+'  '+link).join('\r\n'));
      return new Response(await zip.generateAsync({type:'uint8array'}),{headers:{'Content-Type':'application/zip','Content-Disposition':'attachment; filename=Jabili-Tables.zip','Cache-Control':'no-store'}});
    }
    return send({error:'Not found'},404);
  } catch(e) {
    if(e.status) return send({error:e.message},e.status);
    console.error('Restaurant API error',e?.name,e?.message);
    return send({error:'Unable to complete this request. Please retry.'},500);
  }
}
