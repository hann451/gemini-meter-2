(() => {
  if (window.__gemMeter) return;
  window.__gemMeter = true;
  document.getElementById('gemini-power-meter')?.remove();
  const host = document.createElement('div');
  host.id = 'gemini-power-meter';
  host.style.cssText = 'position:fixed;right:16px;top:72px;z-index:2147483000;pointer-events:none';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<style>div{background:#ffd41f;color:#191710;border:2px solid #191710;border-radius:10px;padding:5px 11px;font:13px/1.4 sans-serif;text-align:right;transition:transform .2s}div.up{transform:scale(1.12)}em{display:block;font-style:normal;font-weight:700;max-width:230px}em:empty{display:none}b{display:block;font-size:19px;font-variant-numeric:tabular-nums}@media(prefers-reduced-motion:reduce){div{transition:none}}</style><div><b></b><span></span><em></em></div>';
  const box = root.querySelector('div'), v = root.querySelector('b'), s = root.querySelector('span'), t = root.querySelector('em');
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  let o = {};
  const draw = () => {
    host.style.display = o.show === false ? 'none' : '';
    const n = GM.today(o);
    const h = homeOf(n * GM.wh, o.rate);
    t.textContent = n ? '電気代 ' + h.yen + '・' + ['エアコン ' + h.aircon, 'スマホ充電 ' + h.phone, '照明 ' + h.led][n % 3] : '';
    const r = o.me && o.state && o.state.rank, me = r && r.find(x => x.me);
    v.textContent = GM.fmt(n * GM.wh) + ' Wh';
    s.textContent = '今日 ' + n + '回（推定）' + (me && r.length > 1 ? '・' + (r.filter(x => x.w > me.w).length + 1) + '位' : '');
  };
  const stop = watchGemini(how => {
    if (!alive()) { v.textContent = '更新されました'; t.textContent = ''; s.textContent = 'このページを再読み込みしてください'; stop(); return; }
    chrome.runtime.sendMessage({ k: 'ask', how }).catch(() => {});
    box.classList.add('up'); setTimeout(() => box.classList.remove('up'), 250);
  });
  chrome.storage.local.get(null).then(x => { o = x; draw(); document.documentElement.append(host); });
  chrome.storage.onChanged.addListener(c => { for (const k in c) o[k] = c[k].newValue; draw(); });
  setInterval(() => { if (alive()) draw(); }, 60000);
})();
