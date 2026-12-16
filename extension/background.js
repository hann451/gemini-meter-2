importScripts('common.js');
const db = chrome.storage.local;
let q = Promise.resolve();                       // 保存の順番待ち
const lock = f => { const r = q.then(f); q = r.catch(e => console.error(e)); return r; };

async function api(f, ...a) {
  let j;
  try {
    const r = await fetch(GM.api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ f, a }), credentials: 'omit', signal: AbortSignal.timeout(30000) });
    j = await r.json();
  } catch { throw Error('サーバーにつながりませんでした。通信を確認してください。'); }
  if (j.error) throw Error(String(j.error).replace(/^Error:\s*/, ''));
  return j.ok;
}
async function badge() {
  const n = GM.today(await db.get(null));
  await chrome.action.setBadgeBackgroundColor({ color: '#d4261f' });
  await chrome.action.setBadgeText({ text: n ? String(n) : '' });
}
const add = (n, how) => lock(async () => {
  const { days = {}, pending = 0, me } = await db.get(['days', 'pending', 'me']), t = GM.day(), old = GM.day(40);
  days[t] = (days[t] || 0) + n;
  for (const k in days) if (k < old) delete days[k];
  await db.set({ days, pending: me ? pending + n : 0, last: Date.now(), how });
  await badge();
});
// 未送信の回数を1回ずつサーバーへ送る。失敗したら残しておき、1分ごとに送り直す。
let sending = false;
async function flush() {
  if (sending) return; sending = true;
  try {
    for (;;) {
      const { me, pending = 0 } = await db.get(['me', 'pending']);
      if (!me || pending < 1) break;
      const state = await api('record', me.id, me.token);
      await lock(async () => {
        const x = await db.get(['me', 'pending']);
        if (x.me?.id === me.id) await db.set({ state, pending: Math.max(0, (x.pending || 0) - 1), error: '', synced: Date.now() });
      });
    }
  } catch (e) { await fail(e); }
  sending = false; await badge();
}
async function fail(e) {
  const m = e.message;
  if (m === 'AUTH') { await db.remove(['me', 'state', 'pending']); await db.set({ error: 'ランキングの記録が見つかりません。もう一度参加してください。' }); }
  else if (/上限/.test(m)) await db.set({ pending: 0, error: m });
  else await db.set({ error: m });
}
async function refresh() {
  const { me, pending } = await db.get(['me', 'pending']);
  if (!me) return;
  if (pending) return flush();
  try { const state = await api('getState', me.id, me.token);
    await lock(async () => { const x = await db.get(['me', 'pending']); if (x.me?.id === me.id && !x.pending) await db.set({ state, error: '', synced: Date.now() }); });
  } catch (e) { await fail(e); }
  await badge();
}
const run = {
  async join({ nick, code }) {
    const me = await api('register', nick, code), state = await api('getState', me.id, me.token);
    await lock(async () => { const { days = {} } = await db.get('days'); await db.set({ me, state, error: '', synced: Date.now(), pending: Math.min(50, days[GM.day()] || 0) }); });
    flush();
  },
  async link({ code }) {
    const [id, token] = String(code).trim().split('.');
    let state; try { state = await api('getState', id, token || ''); } catch (e) { throw Error(e.message === 'AUTH' ? '引き継ぎコードが正しくありません。' : e.message); }
    await lock(() => db.set({ me: { id, token }, state, error: '', synced: Date.now(), pending: 0 })); await badge();
  },
  async rename({ nick }) { const { me } = await db.get('me'); await db.set({ state: await api('rename', me.id, me.token, nick) }); },
  async leave() { const { me } = await db.get('me'); await api('leave', me.id, me.token); await lock(() => db.remove(['me', 'state', 'pending', 'synced'])); await badge(); },
  refresh
};
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (m?.k === 'ask') { add(1, m.how || 'manual').then(flush).then(() => reply(true)); return true; }
  if (Object.hasOwn(run, m?.k ?? '') && s.url?.startsWith(chrome.runtime.getURL(''))) { run[m.k](m).then(() => reply({}), e => reply({ error: e.message })); return true; }
});
chrome.alarms.onAlarm.addListener(() => flush());
async function init() { if (!await chrome.alarms.get('flush')) await chrome.alarms.create('flush', { periodInMinutes: 1 }); await badge(); }
chrome.runtime.onStartup.addListener(() => init().then(refresh));
chrome.runtime.onInstalled.addListener(async () => {
  await init();
  for (const t of await chrome.tabs.query({ url: 'https://gemini.google.com/*' }))  // 開いたままのGeminiにもすぐ入れる
    chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['common.js', 'home.js', 'detect.js', 'content.js'] }).catch(() => {});
});
