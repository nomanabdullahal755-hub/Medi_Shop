import { getStore } from '@netlify/blobs';
import crypto from 'node:crypto';

const E = process.env, SECRET = E.SESSION_SECRET || '', OWNER = (E.OWNER_USER || 'owner').toLowerCase(), OWNER_PW = E.OWNER_PASSWORD || '', KEY = E.OUSHODH_KEY;
const json = (o, c = 200, h = {}) => new Response(JSON.stringify(o), { status: c, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...h } });
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const eq = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const sign = p => { const d = Buffer.from(JSON.stringify(p)).toString('base64url'); return d + '.' + crypto.createHmac('sha256', SECRET).update(d).digest('base64url'); };
const verify = t => { try { const [d, s] = String(t).split('.'); if (!eq(s, crypto.createHmac('sha256', SECRET).update(d).digest('base64url'))) return null; const p = JSON.parse(Buffer.from(d, 'base64url')); return p.exp > Date.now() ? p : null; } catch { return null; } };
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 64, (e, k) => e ? rej(e) : res(k)));
const str = (v, n = 200) => String(v == null ? '' : v).slice(0, n);
const validName = n => /^[a-z0-9._-]{3,30}$/.test(n);
const DEFAULT_SHOP = { name: 'My Medicine Shop', addr: '', phone: '', foot: 'Please keep this receipt for returns or reference.' };
const cache = new Map();

async function allBills(st, limit) {
  const { blobs } = await st.list({ prefix: 'bills/' });
  const keys = blobs.map(b => b.key).sort().slice(-limit), out = [];
  for (let i = 0; i < keys.length; i += 40) out.push(...await Promise.all(keys.slice(i, i + 40).map(k => st.get(k, { type: 'json' }))));
  return out.filter(Boolean);
}

export default async (req, ctx) => {
  if (SECRET.length < 32 || !OWNER_PW) return json({ error: 'Server is not configured (see setup steps)' }, 500);
  const url = new URL(req.url), p = url.pathname.replace(/^\/api/, ''), st = getStore({ name: 'billing', consistency: 'strong' });
  if (req.method !== 'GET') { // CSRF guard on top of SameSite=Strict
    if (req.headers.get('x-requested-with') !== 'billing') return json({ error: 'Bad request' }, 403);
    const o = req.headers.get('origin'); if (o && new URL(o).host !== url.host) return json({ error: 'Bad origin' }, 403);
  }
  const body = async () => { try { return await req.json(); } catch { return {}; } };

  if (p === '/login' && req.method === 'POST') {
    const b = await body(), name = str(b.username, 40).trim().toLowerCase(), pw = str(b.password, 200);
    const ip = ctx.ip || req.headers.get('x-nf-client-connection-ip') || '?';
    const rk = 'rl/' + sha(ip + '|' + name).toString('hex').slice(0, 32);
    const rl = (await st.get(rk, { type: 'json' })) || { n: 0, until: 0 };
    if (rl.until > Date.now()) return json({ error: 'Too many attempts. Try again in 15 minutes.' }, 429);
    let role = null;
    if (name === OWNER) { if (eq(pw, OWNER_PW)) role = 'owner'; }
    else {
      const u = validName(name) ? await st.get('users/' + name, { type: 'json' }) : null;
      if (u && u.active) { const h = await scrypt(pw, Buffer.from(u.salt, 'hex')); if (crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex'))) role = 'staff'; }
      else await scrypt(pw, 'x'); // similar timing for unknown users
    }
    if (!role) { rl.n++; if (rl.n >= 5) { rl.until = Date.now() + 9e5; rl.n = 0; } await st.setJSON(rk, rl); return json({ error: 'Wrong username or password' }, 401); }
    if (rl.n) await st.delete(rk);
    return json({ ok: 1 }, 200, { 'Set-Cookie': `sid=${sign({ u: name, r: role, exp: Date.now() + 432e5 })}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200` });
  }
  if (p === '/logout') return json({ ok: 1 }, 200, { 'Set-Cookie': 'sid=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0' });

  const c = (req.headers.get('cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith('sid='));
  const sess = c && verify(c.slice(4));
  if (!sess) return json({ error: 'Sign in required' }, 401);
  if (sess.r === 'staff') { const u = await st.get('users/' + sess.u, { type: 'json' }); if (!u || !u.active) return json({ error: 'Account disabled' }, 401); }
  const owner = sess.r === 'owner';

  if (p === '/init') return json({ shop: (await st.get('shop', { type: 'json' })) || DEFAULT_SHOP, bills: await allBills(st, 200), search: !!KEY, role: sess.r, user: sess.u });
  if (p === '/shop' && req.method === 'PUT') {
    if (!owner) return json({ error: 'Owner only' }, 403);
    const b = await body(), shop = { name: str(b.name), addr: str(b.addr), phone: str(b.phone, 40), foot: str(b.foot, 400) };
    await st.setJSON('shop', shop); return json(shop);
  }
  if (p === '/search') {
    const q = str(url.searchParams.get('q'), 60).trim().toLowerCase();
    if (q.length < 2) return json({ items: [] });
    if (!KEY) return json({ error: 'No Oushodh key set on the server' }, 503);
    const hit = cache.get(q); if (hit && Date.now() - hit.t < 6e5) return json(hit.d);
    try {
      const r = await fetch('https://api.oushodh.dev/v1/medicines/search?q=' + encodeURIComponent(q), { headers: { Authorization: 'Bearer ' + KEY } });
      if (!r.ok) return json({ error: 'Catalogue error ' + r.status }, 502);
      const d = await r.json(); if (cache.size > 300) cache.clear(); cache.set(q, { t: Date.now(), d }); return json(d);
    } catch { return json({ error: 'Catalogue unreachable' }, 502); }
  }
  if (p === '/bills' && req.method === 'POST') {
    const b = await body();
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 200).map(i => ({ name: str(i.name), strength: str(i.strength, 60), generic: str(i.generic), maker: str(i.maker), unit: str(i.unit, 30), qty: Math.floor(+i.qty), price: +i.price, src: str(i.src, 80) }));
    if (!items.length || items.some(i => !(i.qty > 0) || !(i.price >= 0) || !i.name)) return json({ error: 'Check item names, quantities and prices' }, 400);
    const sub = items.reduce((a, i) => a + i.qty * i.price, 0), dv = Math.max(+b.dval || 0, 0);
    const disc = b.dtype === 'pct' ? sub * Math.min(dv, 100) / 100 : Math.min(dv, sub), total = Math.max(sub - disc, 0);
    const paid = b.paid === '' || b.paid == null ? total : Math.max(+b.paid || 0, 0);
    const bill = { at: new Date().toISOString(), cust: str(b.cust), phone: str(b.phone, 30), pay: str(b.pay, 30), items, sub, disc, total, paid, due: Math.max(total - paid, 0), change: Math.max(paid - total, 0), by: sess.u, shop: (await st.get('shop', { type: 'json' })) || DEFAULT_SHOP };
    const ymd = new Date(Date.now() + 6 * 36e5).toISOString().slice(2, 10).replace(/-/g, ''); // Bangladesh date
    let seq = (await st.list({ prefix: 'bills/' + ymd })).blobs.length + 1;
    for (let t = 0; t < 25; t++, seq++) { // claim a free number; never overwrites a saved bill
      bill.no = ymd + '-' + String(seq).padStart(3, '0');
      if ((await st.setJSON('bills/' + bill.no, bill, { onlyIfNew: true })).modified) return json(bill);
    }
    return json({ error: 'Could not allocate a receipt number, try again' }, 503);
  }
  if (p.startsWith('/users') || p === '/export') {
    if (!owner) return json({ error: 'Owner only' }, 403);
    if (p === '/export') return json({ exported: new Date().toISOString(), shop: await st.get('shop', { type: 'json' }), bills: await allBills(st, 1e6) });
    if (p === '/users' && req.method === 'GET') {
      const { blobs } = await st.list({ prefix: 'users/' });
      const us = await Promise.all(blobs.map(b => st.get(b.key, { type: 'json' })));
      return json({ users: us.filter(Boolean).map(u => ({ name: u.name, active: u.active })) });
    }
    const b = await body(), name = str(b.name, 40).trim().toLowerCase();
    if (!validName(name) || name === OWNER) return json({ error: 'Username: 3–30 letters, numbers, . _ -' }, 400);
    if (p === '/users/toggle') {
      const u = await st.get('users/' + name, { type: 'json' }); if (!u) return json({ error: 'No such user' }, 404);
      u.active = !!b.active; await st.setJSON('users/' + name, u); return json({ ok: 1 });
    }
    if (p === '/users' && req.method === 'POST') {
      const pw = str(b.password, 200); if (pw.length < 10) return json({ error: 'Password must be at least 10 characters' }, 400);
      const salt = crypto.randomBytes(16), hash = await scrypt(pw, salt);
      const r = await st.setJSON('users/' + name, { name, active: true, salt: salt.toString('hex'), hash: hash.toString('hex') }, { onlyIfNew: true });
      return r.modified ? json({ ok: 1 }) : json({ error: 'That username already exists' }, 409);
    }
  }
  return json({ error: 'Not found' }, 404);
};
export const config = { path: '/api/*' };
