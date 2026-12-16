const $ = i => document.getElementById(i);
let o = {}, R = 'w';
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const send = async (k, d = {}) => { const r = await chrome.runtime.sendMessage({ k, ...d }); if (r?.error) throw Error(r.error); };
async function draw() {
  o = await chrome.storage.local.get(null);
  const n = GM.today(o), on = !!(o.me && o.state), p = o.pending || 0;
  $('wh').textContent = GM.fmt(n * GM.wh); $('cnt').textContent = '質問 ' + n + '回'; $('ex').textContent = `CO2 ${GM.fmt(n * GM.co2)} g・水 ${GM.fmt(n * GM.water)} mL`;
  const a = homeOf(n * GM.wh, o.rate); $('hy').textContent = a.yen; $('ha').textContent = a.aircon; $('hp').textContent = a.phone; $('hl').textContent = a.led;
  if (document.activeElement !== $('rate')) $('rate').value = o.rate || HOME.yen;
  $('err').hidden = !o.error; $('err').textContent = o.error || '';
  $('out').hidden = on; $('in').hidden = $('acct').hidden = !on; $('show').checked = o.show !== false;
  $('last').textContent = o.last ? '最後に数えた時刻：' + new Date(o.last).toLocaleString('ja-JP') : 'まだ質問を数えていません。Geminiで1回質問してみてください。';
  if (!on) return;
  const A = o.state.rank.map(x => x.me ? { ...x, w: x.w + p, m: x.m + p, t: x.t + p } : x).sort((a, b) => b[R] - a[R]);
  const me = A.find(x => x.me), z = A.filter(x => !x.me), mx = Math.max(1, ...A.map(x => x[R])), av = z.reduce((s, x) => s + x[R], 0) / (z.length || 1);
  $('cmp').textContent = !z.length ? 'まだ自分だけです。友達にもこの拡張機能かウェブ版を使ってもらうと比べられます。'
    : `${A.length}人中${A.filter(x => x[R] > me[R]).length + 1}位。他の人の平均より${GM.fmt(Math.abs(me[R] - av) * GM.wh)} Wh${me[R] >= av ? '多い' : '少ない'}です。` + (Math.abs(me[R] - av) < 0.05 ? '' : (d => `電気代で${d.yen}、エアコン${d.aircon}分の差です。`)(homeOf(Math.abs(me[R] - av) * GM.wh, o.rate)));
  $('rk').replaceChildren(...A.map(x => {
    const li = el('li', x.me ? 'me' : ''), r = el('div', 'r'), b = el('div', 'bar'), i = el('i'); i.style.width = x[R] / mx * 100 + '%'; b.append(i);
    r.append(el('span', '', A.filter(y => y[R] > x[R]).length + 1), el('b', '', x.n + (x.me ? '（あなた）' : '')), el('span', '', `${GM.fmt(x[R] * GM.wh)} Wh`)); li.append(r, b, el('span', 's', x[R] + '回')); return li; }));
  $('sy').textContent = p ? `未送信 ${p}回（自動で送り直します）` : o.synced ? '更新 ' + new Date(o.synced).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : '';
  document.querySelectorAll('#seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.r === R));
  if (document.activeElement !== $('nn')) $('nn').value = o.state.name;
}
const form = (id, f) => $(id).onsubmit = async e => {
  e.preventDefault(); const b = $(id).querySelector('button'), t = b.textContent; b.disabled = true; b.textContent = '送信中…'; $('err').hidden = true;
  try { await f(); await chrome.storage.local.set({ error: '' }); await draw(); } catch (x) { $('err').textContent = x.message; $('err').hidden = false; }
  b.disabled = false; b.textContent = t;
};
form('join', () => send('join', { nick: $('nick').value, code: $('inv').value }));
form('link', () => send('link', { code: $('lc').value }));
form('ren', () => send('rename', { nick: $('nn').value }));
$('seg').onclick = e => { if (e.target.dataset.r) { R = e.target.dataset.r; draw(); } };
form('rf', () => chrome.storage.local.set({ rate: Math.min(200, Math.max(1, Number($('rate').value) || HOME.yen)) }));
$('plus').onclick = () => chrome.runtime.sendMessage({ k: 'ask', how: 'manual' });
$('show').onchange = () => chrome.storage.local.set({ show: $('show').checked });
$('web').onclick = e => { e.preventDefault(); chrome.tabs.create({ url: GM.web }); };
$('cp').onclick = async () => { try { await navigator.clipboard.writeText(o.me.id + '.' + o.me.token); $('cp').textContent = 'コピーしました（他の人に見せないでください）'; } catch { $('cp').textContent = 'コピーできませんでした'; } };
let arm = 0;
$('bye').onclick = async () => { if (Date.now() - arm > 5000) { arm = Date.now(); $('bye').textContent = 'もう一度押すと消えます（元に戻せません）'; return; } try { await send('leave'); } catch (x) { $('err').textContent = x.message; $('err').hidden = false; } $('bye').textContent = 'ランキングから抜けて記録を消す'; };
chrome.storage.onChanged.addListener(draw); draw(); send('refresh').catch(() => {});
