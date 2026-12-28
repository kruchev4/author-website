// Quiz counter for merlin.vpickplus.us. Keeps totals only, nothing about who took it.
// Visit /api/count and enter your STATS_KEY to see the numbers.
import { createHash, timingSafeEqual } from 'node:crypto';

const NAMES = {arthur:'Arthur',merlin:'Merlin',guinevere:'Guinevere',morgana:'Morgana',lancelot:'Lancelot',gawain:'Gawain',kay:'Kay',tristram:'Tristram',percival:'Percival',galahad:'Galahad',lot:'Lot',ban:'Ban',unknown:'The Black Knight'};
const EVENTS = new Set(['friend','start','people','finish','share','save','book','story',
  ...Object.keys(NAMES).map(k => 'is:' + k), ...Array.from({length:10}, (_, i) => 'quit:' + (i + 1))]);

const redis = async cmds => {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('The database is not connected to this project yet, or the site needs a redeploy.');
  const r = await fetch(url.replace(/\/$/, '') + '/pipeline', {method:'POST', headers:{Authorization:`Bearer ${token}`}, body:JSON.stringify(cmds)});
  if (!r.ok) throw new Error('The database answered with an error (' + r.status + ').');
  const out = await r.json();
  if (out.some(x => x.error)) throw new Error('The database refused a command.');
  return out.map(x => x.result);
};

const page = (body, status = 200) => new Response(`<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Quiz numbers</title>
<style>*{box-sizing:border-box}body{margin:0 auto;padding:24px 20px 60px;max-width:640px;background:#080705;color:#f1e8d6;font:18px/1.5 Georgia,serif}h1,h2{color:#d8ac5c;line-height:1.15}h2{margin:34px 0 8px;font-size:22px}.big{display:flex;flex-wrap:wrap;gap:12px 36px}.big b{display:block;font-size:42px;line-height:1.1;color:#d8ac5c}.r{display:grid;grid-template-columns:9.5em 1fr 3.5em;gap:10px;align-items:center;margin:6px 0}.r i{height:12px;background:#d8ac5c;display:block;min-width:1px}.r span:last-child{text-align:right}input,button{font:inherit;min-height:48px;padding:10px 14px;border:1px solid #d8ac5c;background:#15110a;color:#f1e8d6}button{background:#d8ac5c;color:#120d04;cursor:pointer}form{display:flex;flex-wrap:wrap;gap:10px}</style>${body}</html>`,
  {status, headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});

const form = note => `<h1>Quiz numbers</h1><p>${note}</p><form method="post"><input type="password" name="key" aria-label="Stats key" autocomplete="current-password" required><button>Show me</button></form>`;
const hash = s => createHash('sha256').update(String(s)).digest();
const rows = list => { const top = Math.max(1, ...list.map(x => x[1])); return list.map(([l, n]) => `<div class="r"><span>${l}</span><i style="width:${n / top * 100}%"></i><span>${n}</span></div>`).join(''); };

export function GET() { return page(form('Enter your stats key.')); }

export async function POST(request) {
  const type = request.headers.get('content-type') || '';

  // You, looking at the numbers
  if (type.includes('application/x-www-form-urlencoded')) {
    if (!process.env.STATS_KEY) return page(form('STATS_KEY is not set in Vercel yet. Add it, then redeploy.'), 500);
    const key = new URLSearchParams(await request.text()).get('key') || '';
    if (!timingSafeEqual(hash(key), hash(process.env.STATS_KEY))) return page(form("That key isn't right."), 401);
    try {
      const [flat, days] = await redis([['HGETALL','knightquiz'],['HGETALL','knightquiz:days']]);
      const obj = a => { const o = {}; for (let i = 0; i < (a || []).length; i += 2) o[a[i]] = Number(a[i + 1]); return o; };
      const t = obj(flat), d = obj(days), n = k => t[k] || 0;
      const who = Object.entries(NAMES).map(([k, v]) => [v, n('is:' + k)]).sort((a, b) => b[1] - a[1]);
      const recent = Object.entries(d).filter(([k]) => /^\d{4}-\d\d-\d\d$/.test(k)).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14);
      const quits = Array.from({length:10}, (_, i) => ['Question ' + (i + 1), n('quit:' + (i + 1))]);
      return page(`<h1>Quiz numbers</h1><div class="big"><div><b>${n('people')}</b>people finished</div><div><b>${n('start')}</b>starts</div><div><b>${n('finish')}</b>finishes, with retakes</div></div>
<h2>What they did next</h2>${rows([['Book One', n('book')], ['Free story', n('story')], ['Shared', n('share')], ['Saved the card', n('save')], ['Came from a friend', n('friend')]])}
<h2>Who they got</h2>${rows(who)}
<h2>Finishes by day</h2>${recent.length ? rows(recent) : '<p>None yet.</p>'}
<h2>Where people left</h2>${rows(quits)}`);
    } catch (e) { return page(`<h1>Quiz numbers</h1><p>${e.message}</p>`, 500); }
  }

  // The quiz, reporting an event
  const origin = request.headers.get('origin');
  try { if (!origin || new URL(origin).host !== request.headers.get('host')) return new Response(null, {status:403}); } catch { return new Response(null, {status:403}); }
  const text = (await request.text()).slice(0, 200);
  const events = [...new Set(text.split(','))].filter(e => EVENTS.has(e));
  if (!events.length) return new Response(null, {status:400});
  const cmds = events.map(e => ['HINCRBY','knightquiz',e,1]);
  if (events.includes('finish')) cmds.push(['HINCRBY','knightquiz:days',new Date().toLocaleDateString('en-CA',{timeZone:'America/New_York'}),1]);
  try { await redis(cmds); return new Response(null, {status:204}); } catch (e) { console.error(e.message); return new Response(null, {status:500}); }
}
