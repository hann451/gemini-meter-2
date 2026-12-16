(() => {
  if (window.__gemMeter) return;
  window.__gemMeter = true;
  document.getElementById('gemini-power-meter')?.remove();
  const host = document.createElement('div');
  host.id = 'gemini-power-meter';
  host.style.cssText = 'position:fixed;right:16px;top:72px;z-index:2147483000;pointer-events:none';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
<style>
  :host{all:initial}
  *{box-sizing:border-box}
  [hidden]{display:none!important}
  .wrap{display:flex;flex-direction:column;align-items:flex-end;gap:8px;font:13px/1.45 "Hiragino Sans","Yu Gothic UI",Meiryo,sans-serif;color:#191710}
  .badge{pointer-events:auto;appearance:none;background:#ffd41f;color:#191710;border:2px solid #191710;border-radius:12px;padding:6px 12px;font:inherit;text-align:right;cursor:pointer;transition:transform .2s,background-color .15s;box-shadow:0 2px 8px rgba(25,23,16,.14)}
  .badge:hover{background:#ffdd47}
  .badge:focus-visible,.close:focus-visible,.btn:focus-visible{outline:3px solid #191710;outline-offset:2px}
  .badge.up{transform:scale(1.1)}
  .b-top{display:flex;align-items:center;justify-content:flex-end;gap:6px}
  .dot{width:9px;height:9px;border-radius:50%;flex-shrink:0;border:1.5px solid #191710;background:#8c8570}
  .dot[data-t="S"]{background:#146c43}
  .dot[data-t="A"]{background:#0b6b7a}
  .dot[data-t="B"]{background:#c98a00}
  .dot[data-t="C"]{background:#b85a24}
  .b-wh{font-size:17px;font-weight:700;line-height:1.2;font-variant-numeric:tabular-nums}
  .chev{font-size:11px;line-height:1;opacity:.8}
  .b-sub{display:block;font-size:12px;color:#3d371c}
  .b-home{display:block;font-style:normal;font-weight:700;font-size:12px;max-width:236px;margin-top:1px}
  .b-home:empty{display:none}
  .panel{pointer-events:auto;width:320px;max-width:calc(100vw - 32px);max-height:calc(100vh - 148px);overflow-y:auto;background:#fff;color:#191710;border:2px solid #191710;border-radius:12px;box-shadow:0 8px 24px rgba(25,23,16,.2)}
  .p-head{display:flex;align-items:center;justify-content:space-between;background:#ffd41f;padding:9px 12px;border-bottom:1.5px solid #191710}
  .p-title{font-size:14px;font-weight:700;margin:0}
  .close{appearance:none;width:28px;height:28px;border:1.5px solid #191710;border-radius:7px;background:#fff;color:#191710;font:700 16px/1 sans-serif;cursor:pointer;display:grid;place-items:center;padding:0}
  .close:hover{background:#f6f3e8}
  .p-body{padding:12px;display:grid;gap:12px}
  .sec{display:grid;gap:6px}
  .sec + .sec{border-top:1px solid #e6e1d0;padding-top:10px}
  .sec-h{font-size:12px;font-weight:700;color:#4a4638;margin:0}
  .today-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
  .big{font-size:24px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums}
  .big small{font-size:13px;margin-left:3px;font-weight:700}
  .muted{color:#5c5848;font-size:12px}
  .warn{background:#fff3cd;color:#664200;border-radius:7px;padding:6px 8px;font-size:11.5px;line-height:1.45}
  .heavy{background:#f6f3e8;border-radius:7px;padding:6px 9px;font-size:12px;font-weight:700;display:flex;justify-content:space-between;align-items:center}
  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:6px}
  .card{background:#f6f3e8;border-radius:8px;padding:7px 9px}
  .card.dark{background:#191710;color:#fff}
  .card.dark .k{color:#ded9c8}
  .k{display:block;font-size:11px;color:#5c5848}
  .v{display:block;font-size:15px;font-weight:700;line-height:1.3;font-variant-numeric:tabular-nums}
  .kv{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
  .kv strong{font-size:14px;font-variant-numeric:tabular-nums}
  .tier-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .tier{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:700;background:#ede9dc;color:#4a4638}
  .tier[data-t="S"]{background:#dff5ea;color:#0f5132}
  .tier[data-t="A"]{background:#dff2f5;color:#084c57}
  .tier[data-t="B"]{background:#fff3cd;color:#664200}
  .tier[data-t="C"]{background:#fce9dc;color:#7a3914}
  .bar{height:8px;background:#e6e1d0;border-radius:4px;overflow:hidden}
  .bar i{display:block;height:100%;background:#146c43;border-radius:4px;width:0}
  .join-box,.consent-box{background:#f6f3e8;border-radius:8px;padding:9px 10px;font-size:12px;line-height:1.5;color:#333026;display:grid;gap:6px}
  .consent-actions{display:flex;gap:6px;flex-wrap:wrap}
  .btn{appearance:none;min-height:30px;padding:4px 10px;border:1.5px solid #191710;border-radius:7px;background:#fff;color:#191710;font:inherit;font-size:12px;font-weight:700;cursor:pointer}
  .btn.pri{background:#191710;color:#fff}
  .btn:hover{opacity:.88}
  .opt-link{appearance:none;background:none;border:none;padding:2px 0;color:#0b6b7a;font:inherit;font-size:12px;font-weight:700;text-decoration:underline;cursor:pointer;text-align:left}
  .note{border-top:1px solid #e6e1d0;padding-top:8px;font-size:11px;line-height:1.45;color:#5c5848;margin:0}
  @media(prefers-reduced-motion:reduce){.badge{transition:none}}
</style>
<div class="wrap">
  <button type="button" class="badge" aria-expanded="false" aria-controls="gm-panel">
    <span class="b-top"><span class="dot" data-t="-"></span><span class="b-wh">0.00 Wh</span><span class="chev" aria-hidden="true">▾</span></span>
    <span class="b-sub"></span>
    <em class="b-home"></em>
  </button>
  <section id="gm-panel" class="panel" aria-label="Gemini電力メーター詳細" hidden>
    <div class="p-head">
      <h2 class="p-title">Gemini電力メーター</h2>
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
        <p class="sec-h">今日の消費電力（推定）</p>
        <div class="today-row">
          <span class="big"><span data-f="tWh">0.00</span><small>Wh</small></span>
          <span class="muted" data-f="tCnt"></span>
        </div>
        <span class="muted" data-f="tRange" hidden></span>
        <div class="heavy" data-f="tHeavy" hidden><span>画像・動画（別枠）</span><span data-f="tHeavyVal"></span></div>
        <div class="warn" data-f="modelWarn" hidden>モデルを読み取れていません。推定の幅が広がっています</div>
        <span class="muted" data-f="modelUnkNote" hidden></span>
        <div class="grid2">
          <div class="card dark"><span class="k">電気代</span><span class="v" data-f="hy"></span></div>
          <div class="card"><span class="k">エアコン</span><span class="v" data-f="ha"></span></div>
          <div class="card"><span class="k">スマホ充電</span><span class="v" data-f="hp"></span></div>
          <div class="card"><span class="k">照明（LED）</span><span class="v" data-f="hl"></span></div>
        </div>
      </div>
      <div class="sec">
        <p class="sec-h" data-f="weekTitle">今週の自分（直近7日）</p>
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
        <div class="kv"><strong class="big" style="font-size:20px" data-f="teamWh"></strong><span class="muted" data-f="teamSub"></span></div>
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
  const bWh = root.querySelector('.b-wh');
  const chev = root.querySelector('.chev');
  const bSub = root.querySelector('.b-sub');
  const bHome = root.querySelector('.b-home');
  const panel = root.querySelector('#gm-panel');
  const closeBtn = root.querySelector('.close');
  const f = k => root.querySelector(`[data-f="${k}"]`);

  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  let o = {}, open = false, stale = false, showConsent = false;

  const setOpen = next => {
    open = !!next && !stale;
    if (!open) showConsent = false;
    panel.hidden = !open;
    badge.setAttribute('aria-expanded', String(open));
    chev.textContent = open ? '▴' : '▾';
    if (open && alive()) {
      chrome.runtime.sendMessage({ k: 'panelOpen' }).catch(() => {});
    }
  };

  badge.addEventListener('click', () => { if (!stale) setOpen(!open); });
  closeBtn.addEventListener('click', () => { setOpen(false); badge.focus(); });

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

  const drawE1 = () => {
    const td = GM.todayE1(o);
    const wk = GM.weekE1(o);
    const tWh = td.w / 1000;
    const h = homeOf(tWh, o.rate);
    const s2 = o.me && o.state2 && o.state2.srv === 'v2' ? o.state2 : null;
    const me2 = s2?.me || null;
    const tierInfo = me2 && me2.status === 'ready' && me2.r != null ? GM.tierFromR(me2.r) : { tier: '-', label: '計測中' };

    dot.dataset.t = tierInfo.tier;
    bWh.textContent = (td.w > 0 ? '約' + GE.sig2(td.w) : '0') + ' Wh（推定）';
    bSub.textContent = '今日 ' + td.c + '回';
    bHome.textContent = td.c ? '電気代 ' + h.yen + '・' + ['エアコン ' + h.aircon, 'スマホ充電 ' + h.phone, '照明 ' + h.led][td.c % 3] : '';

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

    // e1 では Phase 1 の「みんなの今週合計（Wh・回数）」は出さない（仕様 5.2 / K5）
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
    const pace = tm && tm.me ? tm.me.pace : GM.pace(myW, myM, GM.obsDays(o));

    dot.dataset.t = pace.tier;
    bWh.textContent = GM.fmt(tWh) + ' Wh';
    bSub.textContent = '今日 ' + n + '回（推定）';
    bHome.textContent = n ? '電気代 ' + h.yen + '・' + ['エアコン ' + h.aircon, 'スマホ充電 ' + h.phone, '照明 ' + h.led][n % 3] : '';

    const showConsentPrompt = !GM.optedIn(o) && (!o.cvPrompted || showConsent);
    f('consentBox').hidden = !showConsentPrompt;
    f('optInLink').hidden = GM.optedIn(o) || showConsentPrompt;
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
    setTimeout(() => badge.classList.remove('up'), 250);
  };

  const handleStale = () => {
    stale = true;
    setOpen(false);
    dot.dataset.t = '-';
    bWh.textContent = '更新されました';
    bHome.textContent = '';
    bSub.textContent = 'このページを再読み込みしてください';
    document.removeEventListener('pointerdown', onDocPointer, true);
    document.removeEventListener('keydown', onDocKey, true);
    clearInterval(timer);
    stop();
  };

  const timer = setInterval(() => { if (alive()) draw(); }, 60000);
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
