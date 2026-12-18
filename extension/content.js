(() => {
  if (window.__gemMeter) return;
  window.__gemMeter = true;
  document.getElementById('gemini-power-meter')?.remove();
  const host = document.createElement('div');
  host.id = 'gemini-power-meter';
  host.style.cssText = 'position:fixed;right:max(16px,env(safe-area-inset-right));top:calc(72px + env(safe-area-inset-top));z-index:2147483000;pointer-events:none';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
<style>
  :host{all:initial;--glass:rgba(255,255,255,.82);--ink:#23211c;--sub:#6d6a5e;--line:rgba(35,33,28,.10);--brass:#c9a227;--leaf:#4a7c59;--card:rgba(35,33,28,.045);--shadow:0 4px 20px rgba(35,33,28,.10),0 1px 3px rgba(35,33,28,.06)}
  @media(prefers-color-scheme:dark){:host{--glass:rgba(28,30,34,.78);--ink:#ece9e0;--sub:#a8a496;--line:rgba(236,233,224,.12);--brass:#e3c04a;--leaf:#7fb08c;--card:rgba(236,233,224,.06);--shadow:0 4px 20px rgba(0,0,0,.35),0 1px 3px rgba(0,0,0,.25)}}
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  [hidden]{display:none!important}
  .wrap{display:flex;flex-direction:column;align-items:flex-end;gap:8px;font:13px/1.5 "Hiragino Sans","Yu Gothic UI",Meiryo,-apple-system,sans-serif;color:var(--ink)}
  .glass{background:var(--glass);-webkit-backdrop-filter:blur(18px) saturate(160%);backdrop-filter:blur(18px) saturate(160%);border:1px solid var(--line);box-shadow:var(--shadow)}
  /* バッジ: 倍率が主役。押下90msで沈み、戻り180msはバネ */
  .badge{pointer-events:auto;appearance:none;-webkit-appearance:none;color:var(--ink);border-radius:999px;min-height:36px;padding:6px 14px;font:inherit;cursor:pointer;touch-action:manipulation;transition:transform 180ms cubic-bezier(.34,1.56,.64,1),box-shadow 180ms ease-out}
  .badge:active{transform:scale(.97) translateY(1px);box-shadow:0 1px 6px rgba(35,33,28,.10);transition-duration:90ms;transition-timing-function:ease-out}
  .badge.up{transform:scale(1.03);transition:transform 240ms cubic-bezier(.22,1,.36,1)}
  .badge:focus-visible,.close:focus-visible,.btn:focus-visible,.guide:focus-visible,.guide-x:focus-visible{outline:2px solid var(--brass);outline-offset:2px}
  .b-top{display:flex;align-items:center;gap:8px}
  .dot{width:7px;height:7px;border-radius:50%;flex-shrink:0;background:var(--brass)}
  .dot[data-t="-"]{background:var(--sub);opacity:.5}
  .b-mult{font-size:15px;font-weight:700;line-height:1.2;font-variant-numeric:tabular-nums;white-space:nowrap}
  .b-cnt{font-size:11.5px;color:var(--sub);font-variant-numeric:tabular-nums;white-space:nowrap}
  .chev{font-size:10px;line-height:1;color:var(--sub)}
  /* 導線ピル */
  .guide-row{pointer-events:auto;display:flex;align-items:center;gap:2px}
  .guide{appearance:none;-webkit-appearance:none;color:var(--ink);border-radius:999px;min-height:32px;padding:5px 12px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;touch-action:manipulation;transition:transform 180ms cubic-bezier(.34,1.56,.64,1)}
  .guide:active{transform:scale(.97) translateY(1px);transition-duration:90ms}
  .guide-x{appearance:none;-webkit-appearance:none;background:none;border:none;color:var(--sub);width:28px;height:28px;font-size:14px;cursor:pointer;padding:0;touch-action:manipulation}
  /* パネル: 右上起点で開く */
  .panel{pointer-events:auto;width:320px;max-width:calc(100vw - 32px);max-height:calc(100dvh - 148px);overflow-y:auto;border-radius:20px;transform-origin:top right}
  .panel.opening{animation:gm-in 280ms cubic-bezier(.22,1,.36,1)}
  .panel.closing{animation:gm-out 200ms ease-in forwards}
  @keyframes gm-in{from{opacity:0;transform:scale(.96) translateY(-6px)}to{opacity:1;transform:none}}
  @keyframes gm-out{to{opacity:0;transform:scale(.97) translateY(-4px)}}
  .p-head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px 0}
  .p-title{font-size:12px;font-weight:700;letter-spacing:.08em;color:var(--sub);margin:0}
  .close{appearance:none;-webkit-appearance:none;width:28px;height:28px;border:1px solid var(--line);border-radius:50%;background:var(--card);color:var(--sub);font:400 15px/1 sans-serif;cursor:pointer;display:grid;place-items:center;padding:0;touch-action:manipulation;transition:transform 180ms cubic-bezier(.34,1.56,.64,1)}
  .close:active{transform:scale(.94);transition-duration:90ms}
  .p-body{padding:8px 16px 16px;display:grid;gap:14px}
  .sec{display:grid;gap:6px}
  .sec + .sec{border-top:1px solid var(--line);padding-top:12px}
  .sec-h{font-size:11.5px;font-weight:700;letter-spacing:.06em;color:var(--sub);margin:0}
  .hero{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
  .hero-mult{font-size:34px;font-weight:700;line-height:1.1;font-variant-numeric:tabular-nums}
  .hero-mult .x{color:var(--brass)}
  .hero-label{font-size:12px;color:var(--sub)}
  .today-line{font-size:13px;font-variant-numeric:tabular-nums}
  .today-line b{font-size:15px}
  .muted{color:var(--sub);font-size:12px;line-height:1.5}
  .warn{border:1px solid var(--line);border-radius:12px;padding:7px 10px;font-size:11.5px;line-height:1.5;color:var(--sub)}
  .err{border:1px solid var(--line);border-radius:12px;padding:7px 10px;font-size:12px;line-height:1.5}
  .okmsg{border:1px solid var(--line);border-radius:12px;padding:7px 10px;font-size:12px;line-height:1.5;color:var(--leaf)}
  .heavy{background:var(--card);border-radius:12px;padding:7px 10px;font-size:12px;font-weight:700;display:flex;justify-content:space-between;align-items:center;font-variant-numeric:tabular-nums}
  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .card{background:var(--card);border-radius:14px;padding:10px 12px;animation:gm-card 160ms ease-out both}
  .grid2 .card:nth-child(2){animation-delay:40ms}.grid2 .card:nth-child(3){animation-delay:80ms}.grid2 .card:nth-child(4){animation-delay:120ms}
  @keyframes gm-card{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
  .k{display:flex;align-items:center;gap:5px;font-size:11px;color:var(--sub)}
  .k svg{width:14px;height:14px;stroke:var(--sub);fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
  .v{display:block;font-size:16px;font-weight:700;line-height:1.35;font-variant-numeric:tabular-nums;margin-top:2px}
  .resource{font-size:11.5px;color:var(--leaf);line-height:1.5;margin:0}
  .resource .src{color:var(--sub);font-size:10.5px}
  .week-bars{display:flex;align-items:flex-end;gap:6px;height:44px;padding-top:4px}
  .wb{flex:1;display:grid;gap:3px;justify-items:center}
  .wb i{display:block;width:100%;max-width:22px;border-radius:4px 4px 2px 2px;background:var(--card);min-height:3px}
  .wb i.max{background:var(--brass)}
  .wb span{font-size:9.5px;color:var(--sub)}
  .kv{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
  .kv strong{font-size:14px;font-variant-numeric:tabular-nums}
  .tier-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .tier{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:700;background:var(--card);color:var(--sub)}
  .tier[data-t="S"],.tier[data-t="A"]{color:var(--ink)}
  .tier[data-t="S"]{box-shadow:inset 0 0 0 1px var(--brass)}
  .bar{height:6px;background:var(--card);border-radius:3px;overflow:hidden}
  .bar i{display:block;height:100%;background:var(--brass);border-radius:3px;width:0;transition:width 400ms cubic-bezier(.22,1,.36,1)}
  .join-box,.consent-box,.setup-box,.acct-box{background:var(--card);border-radius:14px;padding:12px;font-size:12px;line-height:1.6;display:grid;gap:8px}
  .setup-title{font-size:13px;font-weight:700;margin:0}
  .consent-actions,.actions{display:flex;gap:8px;flex-wrap:wrap}
  .btn{appearance:none;-webkit-appearance:none;min-height:36px;padding:6px 14px;border:1px solid var(--line);border-radius:999px;background:var(--glass);color:var(--ink);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;touch-action:manipulation;transition:transform 180ms cubic-bezier(.34,1.56,.64,1)}
  .btn:active{transform:scale(.98);transition-duration:100ms;transition-timing-function:ease-out}
  .btn.pri{background:var(--ink);color:var(--glass);border-color:var(--ink)}
  .btn.sm{min-height:32px;padding:4px 12px;font-size:12px}
  .btn:disabled{opacity:.5;cursor:default}
  .link-form{display:grid;gap:8px}
  .inp{width:100%;min-height:40px;padding:8px 12px;border:1px solid var(--line);border-radius:12px;background:var(--glass);color:var(--ink);font:16px/1.3 inherit}
  .inp:focus{outline:2px solid var(--brass);outline-offset:1px}
  .opt-link{appearance:none;-webkit-appearance:none;background:none;border:none;padding:4px 0;color:var(--sub);font:inherit;font-size:12px;font-weight:700;text-decoration:underline;text-underline-offset:3px;cursor:pointer;text-align:left}
  .note{border-top:1px solid var(--line);padding-top:10px;font-size:11px;line-height:1.55;color:var(--sub);margin:0}
  @media(prefers-reduced-motion:reduce){
    .badge,.guide,.close,.btn,.bar i{transition:none}
    .panel.opening,.panel.closing,.card{animation:gm-fade 120ms ease-out}
    @keyframes gm-fade{from{opacity:0}to{opacity:1}}
  }
</style>
<div class="wrap">
  <button type="button" class="badge glass" aria-expanded="false" aria-controls="gm-panel" aria-label="電力メーター">
    <span class="b-top"><span class="dot" data-t="-"></span><span class="b-mult">×—</span><span class="b-cnt"></span><span class="chev" aria-hidden="true">▾</span></span>
  </button>
  <div class="guide-row" hidden>
    <button type="button" class="guide glass" data-f="guideBtn">軽いモードに戻す ›</button>
    <button type="button" class="guide-x" data-f="guideX" aria-label="この提案を閉じる">×</button>
  </div>
  <section id="gm-panel" class="panel glass" aria-label="Gemini電力メーター詳細" hidden>
    <div class="p-head">
      <h2 class="p-title">電力メーター</h2>
      <button type="button" class="close" aria-label="閉じる">×</button>
    </div>
    <div class="p-body">
      <div class="consent-box" data-f="consentBox" hidden>
        <div>新しい版では、推定の精度を上げるために、質問と回答の<strong>文字数</strong>を数えます。数えるのは文字の数（日本語とそれ以外）だけで、文章そのものは保存も送信もしません。サーバーに送るのは、1日ごとの回数と推定Whの合計、読み取れなかった項目の件数です。</div>
        <div>ランキングは自分で記録した値にもとづくもので、成績や賞品には結び付けません。いつでも設定から元に戻せます。元に戻すと、今まで通り回数だけで数えます。</div>
        <div class="consent-actions">
          <button type="button" class="btn pri" data-f="btnOptIn">くわしい推定を使う</button>
          <button type="button" class="btn" data-f="btnKeepV1">今まで通りにする</button>
        </div>
      </div>
      <div class="sec">
        <div class="hero"><span class="hero-mult" data-f="heroMult">×—</span><span class="hero-label" data-f="heroLabel">標準の質問 = ×1.0</span></div>
        <div class="today-line">今日 <b data-f="tWh">0</b> Wh（推定）<span class="muted" data-f="tCnt"></span></div>
        <span class="muted" data-f="tRange" hidden></span>
        <div class="heavy" data-f="tHeavy" hidden><span>画像・動画（別枠）</span><span data-f="tHeavyVal"></span></div>
        <div class="warn" data-f="modelWarn" hidden>モデルを読み取れていません。推定の幅が広がっています</div>
        <span class="muted" data-f="modelUnkNote" hidden></span>
        <span class="muted" data-f="guideNote" hidden></span>
        <div class="grid2">
          <div class="card"><span class="k"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 7.5 12 12l3.5-4.5M12 12v5M9 14.5h6"/></svg>電気代</span><span class="v" data-f="hy"></span></div>
          <div class="card"><span class="k"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h9a3 3 0 1 0-3-3M3 12h13a3 3 0 1 1-3 3M3 16h6a2.5 2.5 0 1 1-2.5 2.5"/></svg>エアコン</span><span class="v" data-f="ha"></span></div>
          <div class="card"><span class="k"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M10.5 18h3"/></svg>スマホ充電</span><span class="v" data-f="hp"></span></div>
          <div class="card"><span class="k"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 1 3.5 10.9c-.7.5-1 1.2-1 2.1h-5c0-.9-.3-1.6-1-2.1A6 6 0 0 1 12 3z"/></svg>照明（LED）</span><span class="v" data-f="hl"></span></div>
        </div>
        <p class="resource" data-f="resource"></p>
      </div>
      <div class="sec">
        <p class="sec-h" data-f="weekTitle">今週の自分（直近7日）</p>
        <div class="week-bars" data-f="weekBars" aria-hidden="true"></div>
        <div class="kv" data-f="myWeekRow"><span class="muted">回数・消費電力</span><strong data-f="myWeek"></strong></div>
        <div class="kv"><span class="muted" data-f="myPaceLabel">先週比の目安</span><strong data-f="myPace"></strong></div>
        <span class="muted" data-f="myPaceNote"></span>
        <div class="tier-row">
          <span class="muted">効率ティア</span>
          <span class="tier" data-f="tier" data-t="-">計測中</span>
          <span class="muted" data-f="tierNote"></span>
        </div>
      </div>
      <div class="sec" data-f="teamGoalSec" hidden>
        <div class="kv"><p class="sec-h" data-f="teamGoalTitle">チーム目標 −10%</p><strong data-f="teamGoalNow"></strong></div>
        <div class="bar"><i data-f="teamGoalBar"></i></div>
        <span class="muted" data-f="teamGoalNote"></span>
      </div>
      <div class="sec" data-f="teamSec" hidden>
        <p class="sec-h">みんなの今週合計（直近7日）</p>
        <div class="kv"><strong data-f="teamWh"></strong><span class="muted" data-f="teamSub"></span></div>
        <span class="muted" data-f="teamHome"></span>
      </div>
      <div class="sec" data-f="joinSec" hidden>
        <p class="sec-h">みんなの記録を見るには</p>
        <div class="join-box">ツールバーの拡張機能アイコンからニックネームを登録すると、チーム目標や自分の基準との比較が見られます。</div>
      </div>
      <button type="button" class="opt-link" data-f="optInLink" hidden>くわしい推定を使う</button>
      <p class="note" data-f="note">PC Web版のみの推定値です。質問の中身は読み取りません。</p>
    </div>
  </section>
</div>`;

  const badge = root.querySelector('.badge');
  const dot = root.querySelector('.dot');
  const bMult = root.querySelector('.b-mult');
  const bCnt = root.querySelector('.b-cnt');
  const chev = root.querySelector('.chev');
  const guideRow = root.querySelector('.guide-row');
  const panel = root.querySelector('#gm-panel');
  const closeBtn = root.querySelector('.close');
  const f = k => root.querySelector(`[data-f="${k}"]`);

  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let o = {}, open = false, stale = false, showConsent = false;
  let lastMode = { model: 'unk', think: 'unk' };
  let shownMult = 0, shownWh = 0, multAnim = 0;

  // 倍率カウントアップ（600ms）。reduced-motion / rAF 不在時は即時表示
  const countMult = (el, to, label) => {
    const from = shownMult;
    shownMult = to;
    const render = v => { el.textContent = fmtMult(v); };
    if (label) f('heroLabel').textContent = label;
    if (reduced() || typeof requestAnimationFrame !== 'function' || Math.abs(to - from) < 0.05) { render(to); return; }
    cancelAnimationFrame(multAnim);
    const t0 = performance.now(), dur = 600;
    const step = t => {
      const p = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - p, 4); // cubic-bezier(.16,1,.3,1) 近似
      render(from + (to - from) * e);
      if (p < 1) multAnim = requestAnimationFrame(step);
    };
    multAnim = requestAnimationFrame(step);
  };

  const setOpen = next => {
    const was = open;
    open = !!next && !stale;
    if (!open) showConsent = false;
    badge.setAttribute('aria-expanded', String(open));
    chev.textContent = open ? '▴' : '▾';
    if (open) {
      panel.hidden = false;
      panel.classList.remove('closing');
      panel.classList.add('opening');
      setTimeout(() => panel.classList.remove('opening'), 300);
      if (alive()) chrome.runtime.sendMessage({ k: 'panelOpen' }).catch(() => {});
    } else if (was && !panel.hidden) {
      panel.classList.add('closing');
      setTimeout(() => { panel.hidden = true; panel.classList.remove('closing'); }, reduced() ? 0 : 200);
    } else {
      panel.hidden = true;
    }
  };

  badge.addEventListener('click', () => { if (!stale) setOpen(!open); });
  closeBtn.addEventListener('click', () => { setOpen(false); badge.focus(); });

  /* 導線ピル: 重いモードの瞬間にだけ、軽いモードへの戻り口を見せる。
     閾値 ×5 の根拠: 標準質問（Flash・思考なし）=×1 に対し、思考なしの
     上位モデルや通常の思考モードは ×3 前後まで。×5 を超えるのは深い思考・
     Deep Research・上位モデル×思考の組み合わせで、「桁が変わる瞬間」に
     絞れる。既存の data-hi 判定（×5）とも一致させた。
     頻度: 1セッション（ページ読み込み単位）最大3回、閉じたら再表示なし。 */
  const GUIDE_MULT = 5, GUIDE_MAX = 3;
  let guideShown = 0, guideDismissed = false, guideActive = false, guideNote = '';
  const updateGuide = mult => {
    const heavy = mult >= GUIDE_MULT;
    if (heavy && !guideActive && !guideDismissed && guideShown < GUIDE_MAX) guideShown++;
    guideActive = heavy;
    guideRow.hidden = !(heavy && !guideDismissed && guideShown <= GUIDE_MAX && guideShown > 0);
  };
  f('guideBtn').addEventListener('click', () => {
    // Gemini のモード切替UI（モデル名を含む上部ボタン）を開く試み。
    // 自動切替はしない。見つからなければパネルで補足を見せる。
    let target = null;
    for (const el of document.querySelectorAll('button, [role="button"]')) {
      if (el.closest && el.closest('#gemini-power-meter')) continue;
      const t = el.textContent && el.textContent.trim();
      if (!t || t.length > 30) continue;
      const r = el.getBoundingClientRect && el.getBoundingClientRect();
      if (r && (r.top < 0 || r.top > 240)) continue;
      if (typeof GM_DETECT !== 'undefined' && GM_DETECT.parseModelAndThink(t, '').model !== 'unk') { target = el; break; }
    }
    if (target) { target.click(); guideDismissed = true; guideRow.hidden = true; }
    else {
      guideNote = '画面上部のモデル名をタップすると、軽いモードに切り替えられます。';
      setOpen(true);
      draw();
    }
  });
  f('guideX').addEventListener('click', () => { guideDismissed = true; guideRow.hidden = true; });

  f('btnOptIn').addEventListener('click', () => {
    if (!alive()) return;
    showConsent = false;
    chrome.runtime.sendMessage({ k: 'setConsent', on: true }).catch(() => {});
  });
  f('btnKeepV1').addEventListener('click', () => {
    if (!alive()) return;
    showConsent = false;
    chrome.runtime.sendMessage({ k: 'dismissConsent' }).catch(() => {});
    draw();
  });
  f('optInLink').addEventListener('click', () => {
    showConsent = true;
    draw();
    panel.scrollTop = 0;
    f('btnOptIn').focus();
  });

  const onDocPointer = e => {
    if (open && !e.composedPath().includes(host)) setOpen(false);
  };
  const onDocKey = e => {
    if (open && e.key === 'Escape') {
      const inMeter = document.activeElement === host || !!root.activeElement;
      setOpen(false);
      if (inMeter) badge.focus();
    }
  };
  document.addEventListener('pointerdown', onDocPointer, true);
  document.addEventListener('keydown', onDocKey, true);

  const fmtPctDiff = r => r > 0 ? `−${r}%` : r === 0 ? '±0%' : `+${-r}%`;
  const BASE_MWH = 241; // 標準質問の e1 代表値（0.24Wh 基準）
  const fmtMult = m => !(m > 0) ? '×—' : m >= 9.95 ? '×' + Math.round(m) : '×' + m.toFixed(1);
  const modeLabel = mt => {
    const mNames = { lite: 'Lite', flash: 'Flash', pro: 'Pro' };
    const tNames = { off: '高速', std: '思考', high: '深い思考', research: 'Deep Research' };
    return [mNames[mt.model], tNames[mt.think]].filter(Boolean).join('・');
  };
  const currentMult = () => {
    if (typeof GM_DETECT === 'undefined' || typeof GE === 'undefined') return { mult: 0, known: false };
    lastMode = GM_DETECT.readModelAndThink();
    const known = lastMode.model !== 'unk' || lastMode.think !== 'unk';
    if (!known) return { mult: 0, known: false };
    return { mult: GE.estimate({ model: lastMode.model, think: lastMode.think }).w / BASE_MWH, known: true };
  };

  // 今週の自分バー（ローカル日別集計の範囲で。最大値だけ真鍮）
  const drawWeekBars = values => {
    const wrap = f('weekBars');
    if (!wrap || typeof wrap.replaceChildren !== 'function') return;
    const max = Math.max(...values, 0);
    const days = ['日', '月', '火', '水', '木', '金', '土'];
    const nodes = values.map((v, i) => {
      const d = new Date(); d.setDate(d.getDate() - (6 - i));
      const col = document.createElement('div'); col.className = 'wb';
      const bar = document.createElement('i');
      bar.style.height = (max > 0 ? Math.max(3, Math.round(v / max * 30)) : 3) + 'px';
      if (v === max && max > 0) bar.className = 'max';
      const lab = document.createElement('span'); lab.textContent = days[d.getDay()];
      col.append(bar, lab);
      return col;
    });
    wrap.replaceChildren(...nodes);
  };
  const weekValuesE1 = () => {
    const ed = o.ed || {};
    return Array.from({ length: 7 }, (_, i) => (ed[GM.jstDay(6 - i)]?.w || 0) / 1000);
  };
  const weekValuesV1 = () => {
    const days = o.days || {};
    return Array.from({ length: 7 }, (_, i) => (days[GM.day(6 - i)] || 0) * GM.wh);
  };

  const drawResource = tWh => {
    if (typeof f('resource').append !== 'function') return;
    const water = GM.waterFromWh(tWh), co2 = GM.co2FromWh(tWh);
    f('resource').innerHTML = '';
    const span = document.createElement('span');
    span.textContent = `冷却水 約${water < 1 ? water.toFixed(2) : water.toFixed(1)} mL ・ CO2 約${co2 < 1 ? co2.toFixed(2) : co2.toFixed(1)} g `;
    const src = document.createElement('span');
    src.className = 'src';
    src.textContent = '（0.24Whあたり水0.26mL・CO2 0.03g、Elsworth et al. 2025）';
    f('resource').append(span, src);
  };

  const drawE1 = () => {
    const td = GM.todayE1(o);
    const wk = GM.weekE1(o);
    const tWh = td.w / 1000;
    const h = homeOf(tWh, o.rate);
    const s2 = o.me && o.state2 && o.state2.srv === 'v2' ? o.state2 : null;
    const me2 = s2?.me || null;
    const tierInfo = me2 && me2.status === 'ready' && me2.r != null ? GM.tierFromR(me2.r) : { tier: '-', label: '計測中' };
    const cur = currentMult();
    const avgMult = td.c > 0 ? (td.w / td.c) / BASE_MWH : 0;
    const heroMult = cur.known ? cur.mult : avgMult;

    dot.dataset.t = tierInfo.tier;
    bMult.textContent = fmtMult(heroMult);
    bCnt.textContent = `今日 ${td.c}回`;
    updateGuide(cur.known ? cur.mult : 0);
    countMult(f('heroMult'), heroMult,
      cur.known ? `今のモード（${modeLabel(lastMode)}）の標準比` : avgMult > 0 ? '今日の1回あたり平均（標準比）' : '標準の質問 = ×1.0');
    f('guideNote').hidden = !guideNote;
    f('guideNote').textContent = guideNote;

    showConsent = false;
    f('consentBox').hidden = true;
    f('optInLink').hidden = true;
    f('tWh').textContent = td.w > 0 ? '約' + GE.sig2(td.w) : '0';
    f('tCnt').textContent = '今日 ' + td.c + '回';
    f('tRange').hidden = td.c === 0;
    f('tRange').textContent = td.c > 0 ? `推定の幅 ${GE.sig2(td.lo)}〜${GE.sig2(td.hi)} Wh` : '';
    f('tHeavy').hidden = !(td.h > 0);
    f('tHeavyVal').textContent = td.h > 0 ? `約${GE.sig2(td.h)} Wh` : '';
    f('modelWarn').hidden = !(wk.c > 0 && wk.modelUnkRate >= 0.5);
    f('modelUnkNote').hidden = !(wk.modelUnk > 0);
    f('modelUnkNote').textContent = wk.modelUnk > 0 ? `この7日間でモデルを読み取れなかった回: ${wk.modelUnk}回` : '';

    f('hy').textContent = h.yen;
    f('ha').textContent = h.aircon;
    f('hp').textContent = h.phone;
    f('hl').textContent = h.led;
    drawResource(tWh);
    drawWeekBars(weekValuesE1());

    f('weekTitle').textContent = '今週の自分（基準との比較）';
    f('myWeekRow').hidden = false;
    f('myWeek').textContent = `${wk.c}回（${wk.w > 0 ? '約' + GE.sig2(wk.w) : '0'} Wh・推定）`;
    f('myPaceLabel').textContent = '基準との比較';

    const tierEl = f('tier');
    tierEl.dataset.t = tierInfo.tier;
    if (me2) {
      if (me2.status === 'ready' && me2.r != null) {
        const label = me2.r > 0 ? '基準より少なめ' : me2.r === 0 ? '基準とほぼ同じ' : '基準より多め';
        f('myPace').textContent = `${fmtPctDiff(me2.r)} ${label}`;
        f('myPaceNote').textContent = me2.r >= 5
          ? 'いい使い方が続いています'
          : me2.r >= -10
            ? 'この使い方を続けられています'
            : '調べ物が多い週だったかもしれません';
        tierEl.textContent = `ティア ${tierInfo.tier}（${tierInfo.label}）`;
        f('tierNote').textContent = '自分の基準比';
      } else if (me2.status === 'rest') {
        f('myPace').textContent = 'お休み';
        f('myPaceNote').textContent = '今週は記録が少ないので、順位はお休みです';
        tierEl.textContent = '計測中';
        f('tierNote').textContent = '直近7日の利用日3日以上で算出';
      } else if (me2.status === 'short') {
        const left = me2.base?.left ?? 14;
        f('myPace').textContent = `基準づくり中（あと${left}日）`;
        f('myPaceNote').textContent = `もう一度基準をつくります（あと${left}日）。いつも通り使ってください`;
        tierEl.textContent = '基準づくり中';
        f('tierNote').textContent = '';
      } else {
        const left = me2.base?.left ?? 14;
        f('myPace').textContent = `基準づくり中（あと${left}日）`;
        f('myPaceNote').textContent = `いまは基準をつくっている期間です（あと${left}日）。いつも通り使ってください`;
        tierEl.textContent = '基準づくり中';
        f('tierNote').textContent = '';
      }
    } else {
      f('myPace').textContent = '未参加';
      f('myPaceNote').textContent = '参加すると14日間の基準をつくって比較できます';
      tierEl.textContent = '計測中';
      f('tierNote').textContent = '';
    }

    f('teamSec').hidden = true;
    const team = s2?.team;
    if (team) {
      f('teamGoalSec').hidden = false;
      f('teamGoalTitle').textContent = `チーム目標 −${team.goal}%`;
      f('teamGoalNow').textContent = `いま ${fmtPctDiff(team.pct)}`;
      const barPct = Math.max(0, Math.min(100, Math.round((team.pct / team.goal) * 100)));
      f('teamGoalBar').style.width = barPct + '%';
      f('teamGoalNote').textContent = team.pct >= team.goal
        ? `チームで基準比−${team.goal}%を達成しました`
        : `チームはいま基準比${fmtPctDiff(team.pct)}です`;
    } else {
      f('teamGoalSec').hidden = true;
    }

    f('joinSec').hidden = !!o.me;
    f('note').textContent = '※推定値です。Web版だけを数えます。文字数だけを数え、本文は保存も送信もしません。';
  };

  const drawV1 = () => {
    const n = GM.today(o);
    const tWh = n * GM.wh;
    const h = homeOf(tWh, o.rate);
    const tm = GM.team(o);
    const local = GM.localCounts(o);
    const myW = tm && tm.me ? tm.me.w : local.w;
    const myM = tm && tm.me ? tm.me.m : local.m;
    const pace = GM.pace(myW, myM, GM.obsDays(o));
    const consented = GM.optedIn(o);

    dot.dataset.t = pace.tier;
    bMult.textContent = consented || o.cvPrompted ? '×1.0' : '×—';
    bCnt.textContent = !o.cvPrompted && !consented ? 'タップして開始' : `今日 ${n}回`;
    updateGuide(0);
    countMult(f('heroMult'), 1, '回数のみで推定中（1回 = 標準 ×1.0）');
    f('guideNote').hidden = true;

    const showConsentPrompt = !consented && (!o.cvPrompted || showConsent);
    f('consentBox').hidden = !showConsentPrompt;
    f('optInLink').hidden = consented || showConsentPrompt;
    f('tRange').hidden = true;
    f('tHeavy').hidden = true;
    f('modelWarn').hidden = true;
    f('modelUnkNote').hidden = true;
    f('teamGoalSec').hidden = true;

    f('tWh').textContent = GM.fmt(tWh);
    f('tCnt').textContent = '今日 ' + n + '回';
    f('hy').textContent = h.yen;
    f('ha').textContent = h.aircon;
    f('hp').textContent = h.phone;
    f('hl').textContent = h.led;
    drawResource(tWh);
    drawWeekBars(weekValuesV1());

    f('weekTitle').textContent = '今週の自分（直近7日）';
    f('myWeekRow').hidden = false;
    f('myWeek').textContent = `${myW}回（${GM.fmt(myW * GM.wh)} Wh）`;
    f('myPaceLabel').textContent = '先週比の目安';
    f('myPace').textContent = GM.paceText(pace);
    if (pace.ready) {
      f('myPaceNote').textContent = `前の23日平均：週 ${GM.fmt(pace.base, 1)}回との比較`;
    } else if (pace.reason === 'week') {
      f('myPaceNote').textContent = `週${GM.MIN_WEEK}回以上で先週比とティアが表示されます（現在 ${myW}回）`;
    } else {
      f('myPaceNote').textContent = '前の23日間の記録がもう少し貯まると表示されます';
    }

    const tierEl = f('tier');
    tierEl.dataset.t = pace.tier;
    tierEl.textContent = pace.ready ? `ティア ${pace.tier}（${pace.label}）` : '計測中';
    f('tierNote').textContent = pace.ready ? '自分の過去ペース比' : `週${GM.MIN_WEEK}回未満または記録蓄積中`;

    if (tm && tm.count > 1) {
      f('teamSec').hidden = false;
      f('joinSec').hidden = true;
      const sumWh = tm.weekTotal * GM.wh;
      const th = homeOf(sumWh, o.rate);
      f('teamWh').textContent = GM.fmt(sumWh) + ' Wh';
      f('teamSub').textContent = `${tm.count}人・合計 ${tm.weekTotal}回`;
      f('teamHome').textContent = tm.weekTotal ? `電気代 ${th.yen}・スマホ充電 ${th.phone}・エアコン ${th.aircon}` : 'まだ今週の記録はありません';
    } else {
      f('teamSec').hidden = true;
      f('joinSec').hidden = !!o.me;
    }

    f('note').textContent = 'PC Web版のみの推定値です。質問の中身は読み取りません。';
  };

  const draw = () => {
    if (stale) return;
    const visible = o.show !== false;
    host.style.display = visible ? '' : 'none';
    if (!visible && open) setOpen(false);
    if (GM.e1Enabled(o) && !o.v1Fallback && typeof GE !== 'undefined') {
      drawE1();
    } else {
      drawV1();
    }
  };

  const pulse = () => {
    badge.classList.add('up');
    setTimeout(() => badge.classList.remove('up'), 240);
  };

  const handleStale = () => {
    stale = true;
    setOpen(false);
    dot.dataset.t = '-';
    bMult.textContent = '更新されました';
    bCnt.textContent = '再読み込みしてください';
    guideRow.hidden = true;
    document.removeEventListener('pointerdown', onDocPointer, true);
    document.removeEventListener('keydown', onDocKey, true);
    clearInterval(timer);
    clearInterval(modeTimer);
    stop();
  };

  const timer = setInterval(() => { if (alive()) draw(); }, 60000);
  // モード切替を倍率表示へ即時反映（検知ロジックには触れず表示のみ）
  let lastMultKey = '';
  const modeTimer = setInterval(() => {
    if (!alive() || stale || !(GM.e1Enabled(o) && !o.v1Fallback)) return;
    const cur = currentMult();
    const key = cur.known ? lastMode.model + '/' + lastMode.think : 'unk';
    if (key !== lastMultKey) { lastMultKey = key; draw(); }
  }, 800);
  const stop = watchGemini(
    how => {
      if (!alive()) { handleStale(); return; }
      chrome.runtime.sendMessage({ k: 'ask', how }).catch(() => {});
      pulse();
    },
    {
      isOptedIn: () => GM.e1Enabled(o) && !o.v1Fallback,
      onAsk2: (eid, how, feat) => {
        if (!alive()) { handleStale(); return; }
        chrome.runtime.sendMessage({ k: 'ask2', eid, how, f: feat }).catch(() => {});
        pulse();
      },
      onDone2: (eid, feat) => {
        if (!alive()) return;
        chrome.runtime.sendMessage({ k: 'done2', eid, f: feat }).catch(() => {});
      }
    }
  );

  chrome.storage.local.get(null).then(x => { o = x; draw(); document.documentElement.append(host); });
  chrome.storage.onChanged.addListener(c => {
    for (const k in c) o[k] = c[k].newValue;
    if (!(GM.e1Enabled(o) && !o.v1Fallback)) stop.stopOutputWatchers?.();
    draw();
  });
})();
