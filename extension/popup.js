const $ = i => document.getElementById(i);
let o = {};
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const send = async (k, d = {}) => { const r = await chrome.runtime.sendMessage({ k, ...d }); if (r?.error) throw Error(r.error); };

function cmpMessage(me, count, rate) {
  const solo = count <= 1 ? ' ほかの方にもこの拡張機能を使ってもらうと、みんなの今週合計も見られます。' : '';
  if (!me) return '';
  const p = me.pace;
  const myWh = me.w * GM.wh;
  if (!p.ready) {
    if (p.reason === 'week') {
      return `今週はまだ${me.w}回のため計測中です。週${GM.MIN_WEEK}回以上になると、自分の過去ペースとの比較が表示されます。` + solo;
    }
    return `今週は${me.w}回（${GM.fmt(myWh)} Wh）です。前の23日間の記録がもう少し貯まると、自分の過去ペースと比べられます。` + solo;
  }
  const baseStr = GM.fmt(p.base, 1);
  const pct = Math.abs(p.improvePct);
  const diffWh = Math.abs(p.base - me.w) * GM.wh;
  if (p.improvePct >= 5) {
    const h = homeOf(diffWh, rate);
    return `自分の前のペース（週平均 ${baseStr}回）より ${pct}% スリムです（${GM.fmt(diffWh)} Wh・スマホ充電 ${h.phone} ぶん軽くなりました）。` + solo;
  }
  if (p.improvePct >= -10) {
    return `自分の前のペース（週平均 ${baseStr}回）とほぼ同じ安定ペースです（今週 ${me.w}回・${GM.fmt(myWh)} Wh）。` + solo;
  }
  return `自分の前のペース（週平均 ${baseStr}回）より ${pct}% 多めに活用しています（今週 ${me.w}回・${GM.fmt(myWh)} Wh）。` + solo;
}

async function draw() {
  o = await chrome.storage.local.get(null);
  const n = GM.today(o), tm = GM.team(o), on = !!tm, p = o.pending || 0;
  $('wh').textContent = GM.fmt(n * GM.wh);
  $('cnt').textContent = '質問 ' + n + '回';
  $('ex').textContent = `CO2 ${GM.fmt(n * GM.co2)} g・水 ${GM.fmt(n * GM.water)} mL`;
  const a = homeOf(n * GM.wh, o.rate);
  $('hy').textContent = a.yen; $('ha').textContent = a.aircon; $('hp').textContent = a.phone; $('hl').textContent = a.led;
  if (document.activeElement !== $('rate')) $('rate').value = o.rate || HOME.yen;
  $('err').hidden = !o.error; $('err').textContent = o.error || '';
  $('out').hidden = on; $('in').hidden = $('acct').hidden = !on;
  $('show').checked = o.show !== false;
  $('last').textContent = o.last ? '最後に数えた時刻：' + new Date(o.last).toLocaleString('ja-JP') : 'まだ質問を数えていません。Geminiで1回質問してみてください。';
  if (!on) return;

  // 上部サマリー: チーム合計（今週）と自分の先週比
  const sumWh = tm.weekTotal * GM.wh;
  $('twh').textContent = GM.fmt(sumWh);
  $('tsub').textContent = `${tm.count}人・合計 ${tm.weekTotal}回`;

  const me = tm.me;
  if (me) {
    const mp = me.pace;
    const mt = $('mtier');
    mt.dataset.t = mp.tier;
    mt.textContent = mp.ready ? `ティア ${mp.tier}（${mp.label}）` : '計測中';
    $('mpace').textContent = GM.paceText(mp);
    $('mweek').textContent = `今週 ${me.w}回（${GM.fmt(me.w * GM.wh)} Wh）`;
    $('cmp').textContent = cmpMessage(me, tm.count, o.rate);
  } else {
    const mt = $('mtier');
    mt.dataset.t = '-';
    mt.textContent = '';
    $('mpace').textContent = '';
    $('mweek').textContent = '';
    $('cmp').textContent = '';
  }

  // 改善率順（計測中は末尾）にソート
  const sorted = [...tm.members].sort((a, b) => {
    if (a.pace.ready !== b.pace.ready) return a.pace.ready ? -1 : 1;
    if (a.pace.ready) {
      const diff = b.pace.improve - a.pace.improve;
      if (Math.abs(diff) > 1e-9) return diff;
    }
    if (b.w !== a.w) return b.w - a.w;
    return String(a.n ?? '').localeCompare(String(b.n ?? ''), 'ja');
  });
  const readyList = sorted.filter(x => x.pace.ready);

  $('rk').replaceChildren(...sorted.map(x => {
    const li = el('li', x.me ? 'me' : '');
    const row = el('div', 'r');
    const pos = x.pace.ready
      ? String(readyList.filter(y => y.pace.improve > x.pace.improve + 1e-9).length + 1)
      : '—';
    const tierBadge = el('span', 'tier', x.pace.tier);
    tierBadge.dataset.t = x.pace.tier;
    row.append(
      el('span', 'pos', pos),
      tierBadge,
      el('b', '', String(x.n ?? '') + (x.me ? '（あなた）' : '')),
      el('span', 'metric', GM.paceShort(x.pace))
    );
    li.append(row);

    if (x.pace.ready) {
      const bar = el('div', 'bar'), fill = el('i');
      const pct = Math.max(12, Math.min(100, Math.round((x.pace.improve + 0.5) * 100)));
      fill.style.width = pct + '%';
      fill.dataset.t = x.pace.tier;
      bar.append(fill);
      li.append(bar);
      li.append(el('span', 's', `今週 ${x.w}回（${GM.fmt(x.w * GM.wh)} Wh）・前ペース 週${GM.fmt(x.pace.base, 1)}回`));
    } else {
      const why = x.pace.reason === 'week'
        ? `今週 ${x.w}回・週${GM.MIN_WEEK}回以上で表示`
        : `今週 ${x.w}回・前の記録を蓄積中`;
      li.append(el('span', 's', why));
    }
    return li;
  }));

  $('sy').textContent = p ? `未送信 ${p}回（自動で送り直します）` : o.synced ? '更新 ' + new Date(o.synced).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : '';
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
form('rf', () => chrome.storage.local.set({ rate: Math.min(200, Math.max(1, Number($('rate').value) || HOME.yen)) }));
$('plus').onclick = () => chrome.runtime.sendMessage({ k: 'ask', how: 'manual' });
$('show').onchange = () => chrome.storage.local.set({ show: $('show').checked });
$('cp').onclick = async () => { try { await navigator.clipboard.writeText(o.me.id + '.' + o.me.token); $('cp').textContent = 'コピーしました（他の人に見せないでください）'; } catch { $('cp').textContent = 'コピーできませんでした'; } };
let arm = 0;
$('bye').onclick = async () => { if (Date.now() - arm > 5000) { arm = Date.now(); $('bye').textContent = 'もう一度押すと消えます（元に戻せません）'; return; } try { await send('leave'); } catch (x) { $('err').textContent = x.message; $('err').hidden = false; } $('bye').textContent = 'ランキングから抜けて記録を消す'; };
chrome.storage.onChanged.addListener(draw); draw(); send('refresh').catch(() => {});
