(() => {
  if (window.__gemMeter) return;
  window.__gemMeter = true;
  document.getElementById('gemini-power-meter')?.remove();
  const host = document.createElement('div');
  host.id = 'gemini-power-meter';
  host.style.cssText = 'position:fixed;right:max(16px,env(safe-area-inset-right));top:calc(72px + env(safe-area-inset-top));z-index:2147483000;pointer-events:none';
  const root = host.attachShadow({ mode: 'open' });
  const LOGO = '<svg class="logo" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21c-4.5-1.2-7-4.6-7-9.5C5 6 8.5 3.2 13 3c3.4-.2 6 1.4 6 1.4S18.6 8 17 11.5C15.3 15.2 13.5 18 12 21z"/><path d="M13.2 6.5 9.8 12h2.6l-1.6 5.5 4.4-6.2h-2.7l1.7-4.8z"/></svg>';
  root.innerHTML = `
<style>
  /* 陽だまりの計器（design-uiux-v2 §2） */
  :host{all:initial;--sun:#FFD43B;--sun-edge:#E0B400;--sun-ink:#1F1A08;--paper:rgba(255,251,234,.92);--ink:#22201A;--sub:#6B6450;--line:rgba(34,32,26,.12);--leaf:#2F7D4F;--leaf-soft:#E3F1E6;--amber:#B7791F;--gauge:linear-gradient(90deg,#2F7D4F 0%,#5FAF7A 38%,#CDEBD6 72%,#FFFFFF 100%);--glass:var(--paper);--brass:var(--amber);--card:rgba(34,32,26,.05);--shadow:0 4px 20px rgba(120,90,0,.14),0 1px 3px rgba(120,90,0,.08)}
  @media(prefers-color-scheme:dark){:host{--sun:#2B2612;--sun-edge:#F5C518;--sun-ink:#FFE58A;--paper:rgba(27,26,21,.92);--ink:#F1ECDD;--sub:#B3AB93;--line:rgba(241,236,221,.14);--leaf:#7CCB93;--leaf-soft:rgba(124,203,147,.12);--amber:#F0B35A;--gauge:linear-gradient(90deg,#3FA463 0%,#7CCB93 38%,#D9F2E0 72%,#FFFFFF 100%);--card:rgba(241,236,221,.06);--shadow:0 4px 20px rgba(0,0,0,.35),0 1px 3px rgba(0,0,0,.25)}}
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  [hidden]{display:none!important}
  .wrap{display:flex;flex-direction:column;align-items:flex-end;gap:8px;font:13px/1.5 "Hiragino Sans","Yu Gothic UI",Meiryo,-apple-system,sans-serif;color:var(--ink)}
  .glass{background:var(--paper);-webkit-backdrop-filter:blur(16px) saturate(150%);backdrop-filter:blur(16px) saturate(150%);border:1px solid var(--line);box-shadow:var(--shadow)}
  /* バッジ2行: 上段「軽い質問の 23 倍」下段「今日 約7.3 Wh・2回」 */
  .badge{pointer-events:auto;appearance:none;-webkit-appearance:none;display:flex;align-items:center;gap:8px;background:var(--sun);color:var(--sun-ink);border:1.5px solid var(--sun-edge);border-radius:999px;min-height:44px;padding:5px 14px 5px 10px;box-shadow:0 2px 10px rgba(120,90,0,.18);font:inherit;cursor:pointer;touch-action:manipulation;transition:transform 180ms cubic-bezier(.34,1.56,.64,1),box-shadow 180ms ease-out}
  .badge:active{transform:scale(.97) translateY(1px);transition-duration:90ms;transition-timing-function:ease-out}
  .badge.pop{animation:gm-pop 550ms cubic-bezier(.22,1,.36,1)}
  @keyframes gm-pop{0%{background:#FFFFFF;color:#17301F;transform:scale(1.24);box-shadow:0 0 22px rgba(255,255,255,.95),0 0 34px rgba(124,203,147,.55)}55%{transform:scale(.92)}100%{transform:scale(1)}}
  .badge:focus-visible,.close:focus-visible,.btn:focus-visible,.guide:focus-visible,.guide-x:focus-visible,summary:focus-visible{outline:2px solid var(--amber);outline-offset:2px}
  .logo{width:18px;height:18px;flex-shrink:0;fill:none;stroke:var(--sun-ink);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
  .logo.leaf{stroke:var(--leaf)}
  .badge.gen .logo{animation:gm-blink 1600ms ease-in-out infinite}
  @keyframes gm-blink{0%,100%{opacity:1}50%{opacity:.55}}
  .b-text{display:flex;flex-direction:column;align-items:flex-start;line-height:1.25}
  .b-mult{font-size:12px;white-space:nowrap}
  .b-mult .num{font-size:17px;font-weight:700;font-variant-numeric:tabular-nums}
  .b-sub{font-size:11px;color:var(--sub);font-variant-numeric:tabular-nums;white-space:nowrap;transition:opacity 160ms ease-out}
  .b-sub .gen-num{display:inline-block;min-width:4.5ch;text-align:right;font-variant-numeric:tabular-nums}
  .chev{font-size:10px;line-height:1;color:var(--sub)}
  /* 増分チップ: 押せない（pointer-events:none） */
  .chip{pointer-events:none;background:var(--leaf-soft);color:var(--leaf);border:1px solid rgba(47,125,79,.35);border-radius:999px;padding:4px 12px;font-size:12.5px;font-weight:700;font-variant-numeric:tabular-nums;opacity:0;box-shadow:0 4px 14px rgba(47,125,79,.22)}
  .chip.show{animation:gm-float-up 2400ms cubic-bezier(.22,1,.36,1) forwards}
  @keyframes gm-float-up{0%{opacity:0;transform:translateY(6px) scale(.9)}12%{opacity:1;transform:translateY(-10px) scale(1.12)}30%{opacity:1;transform:translateY(-22px) scale(1)}75%{opacity:1;transform:translateY(-34px) scale(1)}100%{opacity:0;transform:translateY(-48px) scale(1)}}
  .chip.partial{color:var(--sub)}
  .live{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
  .guide-row{pointer-events:auto;display:flex;align-items:center;gap:2px}
  .guide{appearance:none;-webkit-appearance:none;color:var(--ink);border-radius:999px;min-height:32px;padding:5px 12px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;touch-action:manipulation;transition:transform 180ms cubic-bezier(.34,1.56,.64,1)}
  .guide:active{transform:scale(.97) translateY(1px);transition-duration:90ms}
  .guide-x{appearance:none;-webkit-appearance:none;background:none;border:none;color:var(--sub);width:28px;height:28px;font-size:14px;cursor:pointer;padding:0;touch-action:manipulation}
  .panel{pointer-events:auto;width:320px;max-width:calc(100vw - 32px);max-height:calc(100dvh - 148px);overflow-y:auto;border-radius:20px;transform-origin:top right}
  .panel.opening{animation:gm-in 280ms cubic-bezier(.22,1,.36,1)}
  .panel.closing{animation:gm-out 200ms ease-in forwards}
  @keyframes gm-in{from{opacity:0;transform:scale(.96) translateY(-6px)}to{opacity:1;transform:none}}
  @keyframes gm-out{to{opacity:0;transform:scale(.97) translateY(-4px)}}
  .p-head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px 0}
  .p-title{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:700;letter-spacing:.08em;color:var(--sub);margin:0}
  .p-title .logo{width:18px;height:18px;stroke:var(--leaf)}
  .close{appearance:none;-webkit-appearance:none;width:28px;height:28px;border:1px solid var(--line);border-radius:50%;background:var(--card);color:var(--sub);font:400 15px/1 sans-serif;cursor:pointer;display:grid;place-items:center;padding:0;touch-action:manipulation;transition:transform 180ms cubic-bezier(.34,1.56,.64,1)}
  .close:active{transform:scale(.94);transition-duration:90ms}
  .p-body{padding:8px 16px 16px;display:grid;gap:14px}
  .sec{display:grid;gap:6px}
  .sec + .sec{border-top:1px solid var(--line);padding-top:12px}
  .sec-h{font-size:11.5px;font-weight:700;letter-spacing:.06em;color:var(--sub);margin:0}
  .today-line{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
  .today-wh{font-size:28px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums}
  .hero-head{font-size:16px;font-weight:700;line-height:1.4;margin:0}
  .hero-head .num{font-size:22px;font-variant-numeric:tabular-nums}
  .muted{color:var(--sub);font-size:12px;line-height:1.5}
  .warn{border:1px solid var(--line);border-radius:12px;padding:7px 10px;font-size:11.5px;line-height:1.5;color:var(--sub)}
  .heavy{background:var(--card);border-radius:12px;padding:7px 10px;font-size:12px;font-weight:700;display:flex;justify-content:space-between;align-items:center;font-variant-numeric:tabular-nums}
  /* 対数ゲージ（×1左端・×10中央・×100右端）と推定幅バー */
  .gauge{position:relative;height:6px;border-radius:3px;background:var(--gauge);margin-top:6px;box-shadow:inset 0 0 0 1px rgba(34,32,26,.18)}
  .gauge::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:linear-gradient(110deg,transparent 25%,rgba(255,255,255,.55) 50%,transparent 75%);background-size:200% 100%;animation:gm-sheen 2.4s linear infinite}
  @keyframes gm-sheen{from{background-position:120% 0}to{background-position:-80% 0}}
  .gauge-dot{position:absolute;z-index:2;top:50%;width:12px;height:12px;border-radius:50%;background:#1F5C38;border:2px solid #FFFFFF;box-shadow:0 0 0 1.5px var(--ink),0 1px 4px rgba(0,0,0,.3);transform:translate(-50%,-50%);transition:left 400ms cubic-bezier(.22,1,.36,1)}
  .gauge-scale{display:flex;justify-content:space-between;font-size:10px;color:var(--sub)}
  .widthbar{position:relative;height:6px;border-radius:3px;background:var(--card)}
  .widthbar .seg{position:absolute;top:0;height:100%;border-radius:3px;background:var(--gauge);opacity:.75}
  .widthbar .dot2{position:absolute;top:50%;width:12px;height:12px;border-radius:50%;background:#1F5C38;border:2px solid #FFFFFF;box-shadow:0 0 0 1.5px var(--ink),0 1px 4px rgba(0,0,0,.3);transform:translate(-50%,-50%)}
  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .card{background:var(--card);border-radius:14px;padding:10px 12px;animation:gm-card 160ms ease-out both}
  .grid2 .card:nth-child(2){animation-delay:40ms}
  @keyframes gm-card{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
  .k{display:flex;align-items:center;gap:5px;font-size:11px;color:var(--sub)}
  .k svg{width:14px;height:14px;stroke:var(--sub);fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
  .v{display:block;font-size:16px;font-weight:700;line-height:1.35;margin-top:2px}
  .v-sub{display:block;font-size:11px;color:var(--sub);line-height:1.45;margin-top:2px}
  .conv-note{font-size:10.5px;color:var(--sub);line-height:1.5;margin:0}
  .eco{background:var(--leaf-soft);color:var(--leaf);border-radius:14px;padding:10px 12px;display:flex;gap:8px;align-items:flex-start}
  .eco svg{width:14px;height:14px;stroke:var(--leaf);fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0;margin-top:2px}
  .resource{font-size:11.5px;line-height:1.5;margin:0}
  .resource .src{color:var(--sub);font-size:10.5px}
  .week-bars{display:flex;align-items:flex-end;gap:6px;height:44px;padding-top:4px}
  .wb{flex:1;display:grid;gap:3px;justify-items:center}
  .wb i{display:block;width:100%;max-width:22px;border-radius:4px 4px 2px 2px;background:var(--card);min-height:3px}
  .wb i.max{background:var(--amber)}
  .wb span{font-size:9.5px;color:var(--sub)}
  .kv{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
  .kv strong{font-size:14px;font-variant-numeric:tabular-nums}
  .tier-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .tier{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:700;background:var(--card);color:var(--sub)}
  .tier[data-t="S"],.tier[data-t="A"]{color:var(--ink)}
  .tier[data-t="S"]{box-shadow:inset 0 0 0 1px var(--amber)}
  .bar{height:6px;background:var(--card);border-radius:3px;overflow:hidden}
  .bar i{display:block;height:100%;background:var(--amber);border-radius:3px;width:0;transition:width 400ms cubic-bezier(.22,1,.36,1)}
  details{border-top:1px solid var(--line);padding-top:4px}
  summary{font-size:12.5px;font-weight:700;cursor:pointer;padding:6px 0}
  .details-body{display:grid;gap:6px;padding:4px 0 2px}
  .join-box,.consent-box{background:var(--card);border-radius:14px;padding:12px;font-size:12px;line-height:1.6;display:grid;gap:8px}
  .consent-actions{display:flex;gap:8px;flex-wrap:wrap}
  .btn{appearance:none;-webkit-appearance:none;min-height:36px;padding:6px 14px;border:1px solid var(--line);border-radius:999px;background:var(--paper);color:var(--ink);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;touch-action:manipulation;transition:transform 180ms cubic-bezier(.34,1.56,.64,1)}
  .btn:active{transform:scale(.98);transition-duration:100ms;transition-timing-function:ease-out}
  .btn.pri{background:var(--ink);color:var(--paper);border-color:var(--ink)}
  .opt-link{appearance:none;-webkit-appearance:none;background:none;border:none;padding:4px 0;color:var(--sub);font:inherit;font-size:12px;font-weight:700;text-decoration:underline;text-underline-offset:3px;cursor:pointer;text-align:left}
  .note{border-top:1px solid var(--line);padding-top:10px;font-size:11px;line-height:1.55;color:var(--sub);margin:0}
  @media(prefers-reduced-motion:reduce){
    .badge,.guide,.close,.btn,.bar i,.gauge-dot,.b-sub{transition:none}
    .badge.gen .logo{animation:none}
    .badge.pop{animation:gm-fade 120ms ease-out}
    .chip{transition:opacity 120ms ease-out;transform:none}
    .chip.show{animation:none;opacity:1;transform:none}
    .gauge::after{animation:none}
    .panel.opening,.panel.closing,.card{animation:gm-fade 120ms ease-out}
    @keyframes gm-fade{from{opacity:0}to{opacity:1}}
  }
</style>
<div class="wrap">
  <button type="button" class="badge" aria-expanded="false" aria-controls="gm-panel" aria-label="電力メーター" aria-busy="false">
    ${LOGO}
    <span class="b-text"><span class="b-mult">—</span><span class="b-sub"></span></span>
    <span class="chev" aria-hidden="true">▾</span>
  </button>
  <div class="chip" aria-hidden="true" hidden></div>
  <span class="live" aria-live="polite"></span>
  <div class="guide-row" hidden>
    <button type="button" class="guide glass" data-f="guideBtn">軽いモードに戻す ›</button>
    <button type="button" class="guide-x" data-f="guideX" aria-label="この提案を閉じる">×</button>
  </div>
  <section id="gm-panel" class="panel glass" aria-label="Gemini電力メーター詳細" hidden>
    <div class="p-head">
      <h2 class="p-title">${LOGO}電力メーター</h2>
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
        <p class="sec-h">今日</p>
        <div class="today-line"><span class="muted">今日の推定</span><span class="today-wh" data-f="tWh">0 Wh</span><span class="muted" data-f="tCnt"></span></div>
        <div class="widthbar" data-f="widthBar" hidden><span class="seg" data-f="widthSeg"></span><span class="dot2" data-f="widthDot"></span></div>
        <span class="muted" data-f="tRange" hidden></span>
        <div class="heavy" data-f="tHeavy" hidden><span>画像・動画（別枠）</span><span data-f="tHeavyVal"></span></div>
      </div>
      <div class="sec">
        <p class="sec-h">今のモード</p>
        <p class="hero-head" data-f="heroHead">—</p>
        <span class="muted">軽い質問 = Flash・思考なし・短い質問1回 ≒ 0.24 Wh</span>
        <div class="gauge" aria-hidden="true"><span class="gauge-dot" data-f="gaugeDot"></span></div>
        <div class="gauge-scale" aria-hidden="true"><span>軽い</span><span>×10</span><span>×100</span></div>
        <div class="warn" data-f="modelWarn" hidden></div>
        <span class="muted" data-f="guideNote" hidden></span>
      </div>
      <div class="sec">
        <p class="sec-h">身近な換算（今日の分）</p>
        <div class="grid2">
          <div class="card"><span class="k"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M10.5 18h3"/></svg>スマホの充電</span><span class="v" data-f="hp"></span><span class="v-sub" data-f="hpSub"></span></div>
          <div class="card"><span class="k"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 7.5 12 12l3.5-4.5M12 12v5M9 14.5h6"/></svg>電気代</span><span class="v" data-f="hy"></span><span class="v-sub" data-f="hySub"></span></div>
        </div>
        <p class="conv-note">スマホ1回分 = 15 Wh（一般的なスマホ電池の容量。充電ロスは含めない）。データセンター側の推定で、端末の電池は減りません。</p>
        <div class="eco"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c2.8 3.6 5 6.6 5 9.6a5 5 0 1 1-10 0c0-3 2.2-6 5-9.6z"/></svg><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19C5 10 11 4.5 20 4c.5 9-5 15-14 15M5 19c3-6 7-9.5 11-11.5"/></svg><p class="resource" data-f="resource"></p></div>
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
      <details>
        <summary>くわしく</summary>
        <div class="details-body">
          <span class="muted">推定のしくみ: モデルと思考レベル、質問・回答の文字数から1回ごとの消費電力を推定し、軽い質問（0.24 Wh）との倍率で表示しています。幅は推定の不確かさです。</span>
          <span class="muted" data-f="avgMult"></span>
          <span class="muted" data-f="ha"></span>
          <span class="muted" data-f="hl"></span>
          <span class="muted" data-f="modelUnkNote" hidden></span>
        </div>
      </details>
      <button type="button" class="opt-link" data-f="optInLink" hidden>くわしい推定を使う</button>
      <p class="note" data-f="note">PC Web版のみの推定値です。質問の中身は読み取りません。</p>
    </div>
  </section>
</div>`;

  const badge = root.querySelector('.badge');
  const logo = root.querySelector('.logo');
  const bMult = root.querySelector('.b-mult');
  const bSub = root.querySelector('.b-sub');
  const chip = root.querySelector('.chip');
  const live = root.querySelector('.live');
  const chev = root.querySelector('.chev');
  const guideRow = root.querySelector('.guide-row');
  const panel = root.querySelector('#gm-panel');
  const closeBtn = root.querySelector('.close');
  const f = k => root.querySelector(`[data-f="${k}"]`);

  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let o = {}, open = false, stale = false, showConsent = false;
  let lastMode = { model: 'unk', think: 'unk', label: '', via: 'default' };
  let shownWh = 0, shownCnt = 0;

  const BASE_MWH = 241; // 軽い質問の e1 代表値（0.24Wh 基準）
  // 倍率の言葉表示（design-uiux-v2 §1）。unknownAvg=true は「今日の平均」として出す
  const multWords = (m, unknownAvg) => {
    if (!(m > 0)) return unknownAvg ? '今日の平均 —' : '—';
    if (unknownAvg) return '今日の平均 ' + (m < 10 ? m.toFixed(1) : String(Math.round(m))) + '倍';
    if (m < 1.5) return '軽い質問なみ';
    if (m < 10) return '軽い質問の' + m.toFixed(1) + '倍';
    return '軽い質問の' + Math.round(m) + '倍';
  };
  // 表示名優先。Deep Think はツール選択（via='tool'）のときだけ出す
  const modeLabel = mt => {
    if (!mt) return '';
    const label = mt.label || '';
    if (mt.via === 'tool') {
      const tool = mt.think === 'research' ? 'Deep Research' : 'Deep Think';
      if (!label) return tool;
      return label.includes(tool) ? label : label + '・' + tool;
    }
    if (label) return label;
    if (mt.via === 'level') {
      return '思考レベル ' + (mt.think === 'high' ? '高' : mt.think === 'std' ? '中' : '低');
    }
    const mNames = { lite: 'Lite', flash: 'Flash', pro: 'Pro' };
    const tNames = { off: '高速', std: '思考', high: '思考レベル 高', research: 'Deep Research' };
    return [mNames[mt.model], tNames[mt.think]].filter(Boolean).join('・');
  };
  window.__gemMeter = { multWords, modeLabel };

  // 数字だけ大きく出す（DOMが使えない環境ではテキストに落とす）
  const renderRich = (el, text) => {
    if (!el || typeof el.replaceChildren !== 'function' || typeof el.append !== 'function') {
      if (el) el.textContent = text;
      return;
    }
    const parts = String(text).split(/(\d+(?:\.\d+)?)/).filter(p => p !== '');
    const lastNum = parts.map((p, i) => (/^\d/.test(p) ? i : -1)).filter(i => i >= 0).pop();
    const nodes = parts.map((p, i) => {
      if (i === lastNum) {
        const s = document.createElement('span');
        s.className = 'num';
        s.textContent = p;
        return s;
      }
      return document.createTextNode(p);
    });
    el.replaceChildren(...nodes);
  };
  const pw = ratio => (typeof phoneWords === 'function' ? phoneWords(ratio) : homeOf(ratio * 15, o.rate).phone);
  const phoneMain = wh => {
    const w = pw(wh / 15);
    return w.startsWith('約') ? w : 'およそ' + w;
  };
  const fmtTodayWh = (w, lo, hi) => {
    if (!(w > 0)) return '0';
    // 幅が10倍を超えたら有効数字1桁、それ以外は2桁
    if (lo > 0 && hi / lo >= 10) return String(Number((w / 1000).toPrecision(1)));
    return GE.sig2(w);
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

  /* 導線ピル: 重いモード（×5以上）の瞬間にだけ軽いモードへの戻り口を見せる。
     1セッション最大3回、閉じたら再表示なし。入力・生成中は出さない。 */
  const GUIDE_MULT = 5, GUIDE_MAX = 3;
  let guideShown = 0, guideDismissed = false, guideActive = false, guideNote = '';
  const gen = { eids: new Set(), timer: 0, startT: 0, lo: 0, hi: 0, cur: 0, mode: null, center: 0, pendingEnd: false, pendingTimer: 0 };
  const updateGuide = mult => {
    const heavy = mult >= GUIDE_MULT && gen.eids.size === 0;
    if (heavy && !guideActive && !guideDismissed && guideShown < GUIDE_MAX) guideShown++;
    guideActive = heavy;
    guideRow.hidden = !(heavy && !guideDismissed && guideShown <= GUIDE_MAX && guideShown > 0);
  };
  f('guideBtn').addEventListener('click', () => {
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
  const currentMult = () => {
    if (typeof GM_DETECT === 'undefined' || typeof GE === 'undefined') return { mult: 0, known: false };
    lastMode = GM_DETECT.readModelAndThink(document);
    const known = lastMode.model !== 'unk' || lastMode.think !== 'unk';
    if (!known) return { mult: 0, known: false };
    return { mult: GE.estimate({ model: lastMode.model, think: lastMode.think }).w / BASE_MWH, known: true };
  };
  const gaugePct = m => Math.max(0, Math.min(100, (m > 0 ? Math.log10(m) / 2 : 0) * 100));

  let subLocked = false; // 生成中・カウントアップ中は draw() で下段を上書きしない
  const renderBadge = (mult, unknownAvg, tWh, cnt, unconsented) => {
    renderRich(bMult, unconsented ? 'タップして計測を開始' : multWords(mult, unknownAvg));
    if (mult > 0 && mult < 3) logo.classList.add('leaf'); else logo.classList.remove('leaf');
    if (!subLocked) {
      bSub.setAttribute('aria-hidden', 'false');
      bSub.textContent = `今日 約${tWh > 0 ? (typeof GE !== 'undefined' ? GE.sig2(tWh * 1000) : tWh.toFixed(2)) : '0'} Wh・${cnt}回`;
      shownWh = tWh; shownCnt = cnt;
    }
  };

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

  // 換算はスマホ＋電気代の2つ。幅で換算し言葉で丸める（§3）
  const drawConv = (tWh, loWh, hiWh) => {
    const h = homeOf(tWh, o.rate);
    f('hp').textContent = phoneMain(tWh);
    let hpSub = '';
    if (typeof homeRange === 'function' && hiWh > loWh) {
      const r = homeRange(loWh, hiWh);
      if (r.phoneLo !== r.phoneHi) hpSub = '（' + r.phone + '）';
      if (r.wide) hpSub = '幅が大きい推定です' + (hpSub ? ' ' + hpSub : '');
    }
    f('hpSub').textContent = hpSub;
    f('hpSub').hidden = !hpSub;
    f('hy').textContent = '約' + h.yen;
    let hySub = '';
    if (hiWh > loWh) {
      const loY = homeOf(loWh, o.rate).yen.replace(/円$/, '');
      const hiY = homeOf(hiWh, o.rate).yen;
      hySub = `（${loY}〜${hiY}）`;
    }
    f('hySub').textContent = hySub;
    f('hySub').hidden = !hySub;
    f('ha').textContent = `エアコン（500W）: ${h.aircon}`;
    f('hl').textContent = `照明（LED 8W）: ${h.led}`;
  };

  const drawWidthBar = (w, lo, hi) => {
    const show = w > 0 && lo > 0 && hi > lo;
    f('widthBar').hidden = !show;
    if (!show) return;
    const pos = v => Math.max(0, Math.min(100, (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)) * 100));
    f('widthSeg').style.left = '0%';
    f('widthSeg').style.width = '100%';
    f('widthDot').style.left = pos(w) + '%';
  };

  const drawE1 = () => {
    const td = GM.todayE1(o);
    const wk = GM.weekE1(o);
    const tWh = td.w / 1000;
    const s2 = o.me && o.state2 && o.state2.srv === 'v2' ? o.state2 : null;
    const me2 = s2?.me || null;
    const tierInfo = me2 && me2.status === 'ready' && me2.r != null ? GM.tierFromR(me2.r) : { tier: '-', label: '計測中' };
    const cur = currentMult();
    const avgMult = td.c > 0 ? (td.w / td.c) / BASE_MWH : 0;
    const heroMult = cur.known ? cur.mult : avgMult;

    renderBadge(heroMult, !cur.known, tWh, td.c, false);
    updateGuide(cur.known ? cur.mult : 0);
    if (cur.known) {
      const head = heroMult < 1.5
        ? `${modeLabel(lastMode)} は 軽い質問なみ`
        : `${modeLabel(lastMode)} は 軽い質問の約${heroMult < 10 ? heroMult.toFixed(1) : Math.round(heroMult)}倍`;
      renderRich(f('heroHead'), head);
    } else {
      renderRich(f('heroHead'), avgMult > 0 ? `今日の平均は ${multWords(avgMult)}` : '今のモードは不明です');
    }
    f('gaugeDot').style.left = gaugePct(heroMult) + '%';
    f('guideNote').hidden = !guideNote;
    f('guideNote').textContent = guideNote;

    showConsent = false;
    f('consentBox').hidden = true;
    f('optInLink').hidden = true;
    f('tWh').textContent = '約' + fmtTodayWh(td.w, td.lo, td.hi) + ' Wh';
    f('tCnt').textContent = td.c + '回';
    drawWidthBar(td.w, td.lo, td.hi);
    f('tRange').hidden = td.c === 0;
    f('tRange').textContent = td.c > 0 ? `推定の幅 ${GE.sig2(td.lo)}〜${GE.sig2(td.hi)} Wh` : '';
    f('tHeavy').hidden = !(td.h > 0);
    f('tHeavyVal').textContent = td.h > 0 ? `約${GE.sig2(td.h)} Wh` : '';
    // 警告は「今のモードが不明」のときだけ。過去7日の件数は「くわしく」へ
    f('modelWarn').hidden = cur.known;
    f('modelWarn').textContent = cur.known ? '' : (avgMult > 0
      ? `今のモードを読み取れていません。今日の平均（${multWords(avgMult)}）を表示しています`
      : '今のモードを読み取れていません');
    f('modelUnkNote').hidden = !(wk.modelUnk > 0);
    f('modelUnkNote').textContent = wk.modelUnk > 0
      ? `この7日間のうち ${wk.modelUnk}回はモデルが分からず、幅を広めに計算しました` : '';
    f('avgMult').textContent = avgMult > 0
      ? `今日の平均倍率: ${multWords(avgMult)}（1回あたり約${GE.sig2(td.w / td.c)} Wh）`
      : '今日の平均倍率: まだ記録がありません';

    drawConv(tWh, td.lo / 1000, td.hi / 1000);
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
    const tm = GM.team(o);
    const local = GM.localCounts(o);
    const myW = tm && tm.me ? tm.me.w : local.w;
    const myM = tm && tm.me ? tm.me.m : local.m;
    const pace = GM.pace(myW, myM, GM.obsDays(o));
    const consented = GM.optedIn(o);
    const unconsented = !consented && !o.cvPrompted;

    renderBadge(1, false, tWh, n, unconsented);
    updateGuide(0);
    renderRich(f('heroHead'), '1回は 軽い質問なみ');
    f('gaugeDot').style.left = gaugePct(1) + '%';
    f('guideNote').hidden = true;

    const showConsentPrompt = !consented && (!o.cvPrompted || showConsent);
    f('consentBox').hidden = !showConsentPrompt;
    f('optInLink').hidden = consented || showConsentPrompt;
    f('widthBar').hidden = true;
    f('tRange').hidden = true;
    f('tHeavy').hidden = true;
    f('modelWarn').hidden = true;
    f('modelUnkNote').hidden = true;
    f('avgMult').textContent = '今日の平均倍率: 軽い質問なみ（回数のみで推定中）';
    f('teamGoalSec').hidden = true;

    f('tWh').textContent = '約' + GM.fmt(tWh) + ' Wh';
    f('tCnt').textContent = n + '回';
    drawConv(tWh, tWh, tWh);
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
      f('teamHome').textContent = tm.weekTotal ? `電気代 約${th.yen}・スマホの充電 ${pw(sumWh / 15)}・エアコン ${th.aircon}` : 'まだ今週の記録はありません';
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

  /* 生成中アニメーション（§4＋スウォーム案）:
     完全ランダムではなく、[lo,hi] の中を単調増加でカウントアップし、
     下位桁だけ小さくジッターさせる（減る動きは禁止）。「~」で推定途中と示す。 */
  const renderGenSub = () => {
    subLocked = true;
    bSub.setAttribute('aria-hidden', 'true');
    if (reduced()) { bSub.textContent = 'この質問 計測中…'; return; }
    bSub.textContent = `この質問 ~${GE.sig2(gen.cur)} Wh`;
  };
  const genTick = () => {
    if (stale || gen.eids.size === 0) return;
    const elapsed = Date.now() - gen.startT;
    if (!document.hidden) {
      let cand;
      if (gen.center > 0) {
        // 途中推定を中心に ±40% → ±15% へ狭める
        const spread = Math.max(0.15, 0.4 - elapsed / 20000 * 0.25);
        cand = gen.center * (1 + (Math.random() * 2 - 1) * spread);
        cand = Math.min(cand, Math.max(gen.hi, gen.center * 1.15));
      } else {
        const frac = 1 - Math.exp(-elapsed / 8000);
        cand = Math.exp(Math.log(Math.max(gen.lo, 1)) + (Math.log(Math.max(gen.hi, gen.lo + 1)) - Math.log(Math.max(gen.lo, 1))) * frac);
        cand *= 1 + (Math.random() - 0.5) * 0.04; // 下位桁ジッター ±2%
        cand = Math.min(cand, gen.hi);
      }
      gen.cur = Math.max(gen.cur, cand); // 単調増加（減らさない）
      renderGenSub();
    }
    gen.timer = setTimeout(genTick, document.hidden ? 200 : elapsed > 20000 ? 200 : 70);
  };
  const onGenStart = (eid, mode) => {
    if (stale || !eid || mode?.backup || typeof GE === 'undefined') return;
    clearTimeout(gen.pendingTimer);
    gen.pendingEnd = false;
    if (gen.eids.size === 0) {
      gen.startT = Date.now();
      gen.lo = 0; gen.hi = 0; gen.cur = 0; gen.center = 0;
    }
    gen.eids.add(eid);
    gen.mode = mode;
    const est = GE.estimate({ model: mode?.model, think: mode?.think });
    gen.lo = gen.lo > 0 ? Math.min(gen.lo, est.lo) : est.lo;
    gen.hi = Math.max(gen.hi, est.hi);
    gen.cur = Math.max(gen.cur, gen.lo);
    badge.setAttribute('aria-busy', 'true');
    badge.classList.add('gen');
    guideRow.hidden = true;
    renderGenSub();
    if (!reduced() && !gen.timer) gen.timer = setTimeout(genTick, 70);
  };
  const onGenTick = (eid, outChars) => {
    if (!gen.eids.has(eid) || !outChars || typeof GE === 'undefined') return;
    gen.center = GE.estimate({ model: gen.mode?.model, think: gen.mode?.think, outChars }).w;
  };
  const onGenEnd = (eid, info) => {
    if (!gen.eids.has(eid)) return;
    gen.eids.delete(eid);
    if (gen.eids.size > 0) return;
    clearTimeout(gen.timer);
    gen.timer = 0;
    badge.setAttribute('aria-busy', 'false');
    badge.classList.remove('gen');
    // lastDone（確定値）が storage 経由で来るまで下段を保持し、来なければ戻す
    gen.pendingEnd = true;
    gen.pendingTimer = setTimeout(() => {
      gen.pendingEnd = false;
      subLocked = false;
      draw();
    }, 1500);
  };

  /* 確定ポップ＋増分チップ（合計2400ms）＋今日合計カウントアップ400ms */
  const chipState = { sum: 0, count: 0, partial: false, visible: false, t1: 0, t2: 0 };
  const countUpSub = (fromWh, toWh, cnt) => {
    subLocked = true;
    bSub.setAttribute('aria-hidden', 'false');
    const render = v => { bSub.textContent = `今日 約${GE.sig2(v * 1000)} Wh・${cnt}回`; };
    if (reduced() || typeof requestAnimationFrame !== 'function') {
      render(toWh);
      shownWh = toWh; shownCnt = cnt;
      subLocked = gen.eids.size > 0;
      return;
    }
    const t0 = performance.now(), dur = 400;
    const step = t => {
      const p = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - p, 4); // cubic-bezier(.16,1,.3,1) 近似
      render(fromWh + (toWh - fromWh) * e);
      if (p < 1) requestAnimationFrame(step);
      else { shownWh = toWh; shownCnt = cnt; subLocked = gen.eids.size > 0; if (!subLocked) draw(); }
    };
    requestAnimationFrame(step);
  };
  const showDone = (wMwh, partial, prevWh, todayWh, cnt) => {
    if (stale || !(wMwh > 0)) return;
    clearTimeout(gen.pendingTimer);
    gen.pendingEnd = false;
    if (chipState.visible) {
      chipState.sum += wMwh;
      chipState.count++;
      chipState.partial = chipState.partial || !!partial;
    } else {
      chipState.sum = wMwh;
      chipState.count = 1;
      chipState.partial = !!partial;
      chipState.visible = true;
    }
    const wh = GE.sig2(chipState.sum);
    chip.textContent = chipState.partial
      ? `+約${wh} Wh（${chipState.count > 1 ? chipState.count + '件・' : ''}途中まで）`
      : `+${wh} Wh${chipState.count > 1 ? '（' + chipState.count + '件）' : ''}`;
    if (chipState.partial) chip.classList.add('partial'); else chip.classList.remove('partial');
    chip.hidden = false;
    chip.classList.remove('show');
    void chip.offsetWidth; // 合算時も浮き上がりアニメーションを再始動
    chip.classList.add('show');
    if (!partial && !reduced()) {
      badge.classList.remove('pop');
      void badge.offsetWidth;
      badge.classList.add('pop');
      setTimeout(() => badge.classList.remove('pop'), 570);
    }
    live.textContent = `この質問 約${GE.sig2(wMwh)} Wh。今日 約${GE.sig2(todayWh * 1000)} Wh`;
    clearTimeout(chipState.t1);
    clearTimeout(chipState.t2);
    if (reduced()) {
      chipState.t2 = setTimeout(() => {
        chip.classList.remove('show');
        chip.hidden = true;
        chipState.visible = false;
      }, 2200);
    } else {
      // gm-float-up が2400msでフェードアウトまで担う
      chipState.t2 = setTimeout(() => {
        chip.classList.remove('show');
        chip.hidden = true;
        chipState.visible = false;
      }, 2400);
    }
    countUpSub(Math.max(0, prevWh), todayWh, cnt);
  };

  const seenDone = new Set();
  const handleLastDone = ld => {
    if (!ld || !ld.eid || !(ld.w > 0)) return;
    const key = ld.eid + '@' + ld.t;
    if (seenDone.has(key)) return;
    seenDone.add(key);
    if (Date.now() - (ld.t || 0) > 60000) return;
    const td = GM.e1Enabled(o) && !o.v1Fallback ? GM.todayE1(o) : null;
    const todayWh = td ? td.w / 1000 : shownWh + ld.w / 1000;
    const cnt = td ? td.c : shownCnt;
    showDone(ld.w, ld.partial, Math.max(0, todayWh - ld.w / 1000), todayWh, cnt);
  };

  const handleStale = () => {
    stale = true;
    setOpen(false);
    clearTimeout(gen.timer);
    clearTimeout(gen.pendingTimer);
    gen.eids.clear();
    subLocked = false;
    badge.setAttribute('aria-busy', 'false');
    badge.classList.remove('gen');
    renderRich(bMult, '更新されました');
    bSub.textContent = '再読み込みしてください';
    chip.hidden = true;
    guideRow.hidden = true;
    document.removeEventListener('pointerdown', onDocPointer, true);
    document.removeEventListener('keydown', onDocKey, true);
    clearInterval(timer);
    clearInterval(modeTimer);
    stop();
  };

  const timer = setInterval(() => { if (alive()) draw(); }, 60000);
  let lastMultKey = '';
  const modeTimer = setInterval(() => {
    if (!alive() || stale || !(GM.e1Enabled(o) && !o.v1Fallback)) return;
    const cur = currentMult();
    const key = cur.known ? lastMode.model + '/' + lastMode.think + '/' + (lastMode.label || '') + '/' + (lastMode.via || '') : 'unk';
    if (key !== lastMultKey) { lastMultKey = key; draw(); }
  }, 800);
  const stop = watchGemini(
    how => {
      if (!alive()) { handleStale(); return; }
      chrome.runtime.sendMessage({ k: 'ask', how }).catch(() => {});
      // v1: 揺れ表示はせず、送信時点で +0.24Wh を確定表示
      if (typeof GE !== 'undefined') showDone(240, false, shownWh, shownWh + 0.24, shownCnt + 1);
    },
    {
      isOptedIn: () => GM.e1Enabled(o) && !o.v1Fallback,
      onAsk2: (eid, how, feat) => {
        if (!alive()) { handleStale(); return; }
        chrome.runtime.sendMessage({ k: 'ask2', eid, how, f: feat }).catch(() => {});
        if (feat?.backup && typeof GE !== 'undefined') {
          showDone(240, false, shownWh, shownWh + 0.24, shownCnt + 1);
        }
      },
      onDone2: (eid, feat) => {
        if (!alive()) return;
        chrome.runtime.sendMessage({ k: 'done2', eid, f: feat }).catch(() => {});
      },
      onGenStart,
      onGenTick,
      onGenEnd
    }
  );

  chrome.storage.local.get(null).then(x => {
    o = x;
    if (o.lastDone?.eid) seenDone.add(o.lastDone.eid + '@' + o.lastDone.t);
    draw();
    document.documentElement.append(host);
  });
  chrome.storage.onChanged.addListener(c => {
    for (const k in c) o[k] = c[k].newValue;
    if (!(GM.e1Enabled(o) && !o.v1Fallback)) stop.stopOutputWatchers?.();
    draw();
    if (c.lastDone?.newValue) handleLastDone(c.lastDone.newValue);
  });
})();
