// ==UserScript==
// @name         Gemini電力メーター
// @namespace    https://gemini.google.com/
// @version      2.4.0.1
// @description  Geminiに質問するたびに消費電力の推定値を自動で記録します。質問の本文は保存も送信もしません。
// @match        https://gemini.google.com/*
// @run-at       document-idle
// @inject-into  content
// @noframes
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.xmlHttpRequest
// ==/UserScript==

(function (US) {
  'use strict';

  const CLIENT_VERSION = '2.4.0.1-ios';
  const STORAGE_KEY = 'gemini_power_meter_v2';
  const BASE_MWH = 241; // Flash・思考なし・入力60字・出力500字の e1 代表値（0.24Wh 基準）

  /* ========================================================================
   * 1. estimator (extension/estimator.js と同一ロジック・純粋関数)
   * ======================================================================== */
  const GE = (function () {
    const FV = 'e1';
    const MODELS = ['lite', 'flash', 'pro'];
    const THINKS = ['off', 'std', 'high', 'research'];
    const S = {
      rep: {
        c0: 40, aOut: 0.40, ratio: 25,
        k: { lite: 0.5, flash: 1, pro: 3, unk: 0.8 },
        think: { off: 0, std: 1000, high: 4000, research: 20000, unk: 0 },
        jaTok: 1.0, cpt: 4, inDef: 60, outDef: 500, fileTok: 1000, img: 2900, vid: 940000
      },
      lo: {
        c0: 20, aOut: 0.20, ratio: 25,
        k: { lite: 0.3, flash: 1, pro: 2, unk: 0.3 },
        think: { off: 0, std: 300, high: 1000, research: 5000, unk: 0 },
        jaTok: 0.7, cpt: 5, inDef: 20, outDef: 100, fileTok: 258, img: 1000, vid: 94000
      },
      hi: {
        c0: 60, aOut: 0.80, ratio: 25,
        k: { lite: 0.8, flash: 1, pro: 6, unk: 6 },
        think: { off: 0, std: 3000, high: 16000, research: 100000, unk: 4000 },
        jaTok: 1.5, cpt: 3, inDef: 500, outDef: 2000, fileTok: 5000, img: 6000, vid: 940000
      }
    };
    const W_MIN = 20;
    const W_MAX = 20000;
    const MANUAL = 240;
    const Q = { MODEL: 1, THINK: 2, IN: 4, OUT: 8, MANUAL: 16 };

    const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
    const int = (x, max) => (Number.isInteger(x) && x >= 0 ? Math.min(x, max) : 0);
    const chars = x => (
      x && Number.isInteger(x.ja) && Number.isInteger(x.other) &&
      x.ja >= 0 && x.other >= 0 && x.ja + x.other <= 2e6
    ) ? x : null;
    const tok = (c, s) => Math.ceil(c.ja * s.jaTok + c.other / s.cpt);

    function text(f, s) {
      const m = MODELS.includes(f.model) ? f.model : 'unk';
      const t = THINKS.includes(f.think) ? f.think : 'unk';
      const ic = chars(f.inChars);
      const oc = chars(f.outChars);
      const inTok = (ic ? tok(ic, s) : s.inDef) + int(f.files, 10) * s.fileTok;
      const outTok = oc ? tok(oc, s) : s.outDef;
      const raw = s.c0 + s.k[m] * ((s.aOut / s.ratio) * inTok + s.aOut * (outTok + s.think[t]));
      return clamp(Math.round(raw), W_MIN, W_MAX);
    }

    function qmask(f) {
      if (f.manual) return Q.MANUAL | Q.MODEL | Q.THINK | Q.IN | Q.OUT;
      return (MODELS.includes(f.model) ? 0 : Q.MODEL) |
             (THINKS.includes(f.think) ? 0 : Q.THINK) |
             (chars(f.inChars) ? 0 : Q.IN) |
             (chars(f.outChars) ? 0 : Q.OUT);
    }

    function estimate(f) {
      f = f || {};
      if (f.manual) {
        return {
          fv: FV,
          w: MANUAL,
          lo: text({}, S.lo),
          hi: text({}, S.hi),
          h: 0,
          hLo: 0,
          hHi: 0,
          qm: qmask(f)
        };
      }
      const im = int(f.images, 8);
      const vd = int(f.videos, 2);
      return {
        fv: FV,
        w: text(f, S.rep),
        lo: text(f, S.lo),
        hi: text(f, S.hi),
        h: im * S.rep.img + vd * S.rep.vid,
        hLo: im * S.lo.img + vd * S.lo.vid,
        hHi: im * S.hi.img + vd * S.hi.vid,
        qm: qmask(f)
      };
    }

    function sumDay(evs) {
      const r = { c: 0, w: 0, lo: 0, hi: 0, h: 0, man: 0, qm: [0, 0, 0, 0] };
      for (const e of evs || []) {
        r.c++;
        r.w += e.w;
        r.lo += e.lo;
        r.hi += e.hi;
        r.h += e.h;
        if (e.qm & Q.MANUAL) r.man++;
        [Q.MODEL, Q.THINK, Q.IN, Q.OUT].forEach((b, i) => {
          if (e.qm & b) r.qm[i]++;
        });
      }
      return r;
    }

    function sig2(mWh) {
      const wh = mWh / 1000;
      if (!(wh > 0)) return '0';
      return Number(wh.toPrecision(2)).toLocaleString('ja-JP', { maximumFractionDigits: 6 });
    }

    function countChars(str) {
      let ja = 0;
      let other = 0;
      for (const ch of String(str || '')) {
        if (/\s/.test(ch)) continue;
        if (/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch)) ja++;
        else other++;
      }
      return { ja, other };
    }

    return { FV, S, Q, W_MIN, W_MAX, MANUAL, estimate, sumDay, sig2, countChars };
  })();

  /* ========================================================================
   * 2. common & home (extension/common.js, extension/home.js から移植)
   * ======================================================================== */
  const GM = {
    wh: 0.24, co2: 0.03, water: 0.26,
    CV: 1,
    api: 'https://script.google.com/macros/s/AKfycbyOkJlWK38_y4-VEzndgFDyyqXlStvHOI5yqixAD5JZ5Vmdc2dKjvI5aW6cAWfCr-4/exec',
    day(n = 0) {
      const d = new Date();
      d.setHours(12, 0, 0, 0);
      d.setDate(d.getDate() - n);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    },
    jstDay(n = 0) {
      const d = new Date(Date.now() + 9 * 36e5 - n * 864e5);
      return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    },
    fmt(v, d = 2) { return v.toLocaleString('ja-JP', { minimumFractionDigits: d, maximumFractionDigits: d }); },
    sig2Val(v) {
      if (!(v > 0)) return '0';
      return Number(v.toPrecision(2)).toLocaleString('ja-JP', { maximumFractionDigits: 6 });
    },
    co2FromWh(wh) { return wh * (GM.co2 / GM.wh); },
    waterFromWh(wh) { return wh * (GM.water / GM.wh); },
    optedIn(o) { return !!(o && Number(o.cv) >= 1); },
    e1Enabled(o) { return GM.optedIn(o) && o?.state2?.cfg?.e1 !== false; },
    todayE1(o) {
      const t = GM.jstDay(0);
      const local = (o && o.ed && o.ed[t]) || { c: 0, w: 0, lo: 0, hi: 0, h: 0, man: 0, qm: [0, 0, 0, 0] };
      const sDays = o?.state2?.me?.days;
      const srv = Array.isArray(sDays) ? sDays.find(d => d.d === t) : null;
      if (!srv) {
        return {
          c: local.c || 0,
          w: local.w || 0,
          lo: local.lo || 0,
          hi: local.hi || 0,
          h: local.h || 0,
          man: local.man || 0,
          qm: Array.isArray(local.qm) ? local.qm : [0, 0, 0, 0]
        };
      }
      const accToday = o?.acc?.[t];
      const outToday = o?.out?.days?.find(d => d.d === t);
      const unsentC = (accToday?.c || 0) + (outToday?.c || 0);
      const unsentW = (accToday?.w || 0) + (outToday?.w || 0);
      const unsentH = (accToday?.h || 0) + (outToday?.h || 0);
      const c = Math.max(local.c || 0, (srv.c || 0) + unsentC);
      const w = Math.max(local.w || 0, (srv.w || 0) + unsentW);
      const h = Math.max(local.h || 0, (srv.h || 0) + unsentH);
      return {
        c,
        w,
        lo: local.lo || 0,
        hi: local.hi || 0,
        h,
        man: local.man || 0,
        qm: Array.isArray(local.qm) ? local.qm : [0, 0, 0, 0]
      };
    },
    weekE1(o) {
      const ed = (o && o.ed) || {};
      const sDays = o?.state2?.me?.days;
      const srvMap = {};
      if (Array.isArray(sDays)) {
        for (const d of sDays) if (d && d.d) srvMap[d.d] = d;
      }
      let c = 0, w = 0, lo = 0, hi = 0, h = 0, modelUnk = 0;
      for (let i = 0; i < 7; i++) {
        const dayKey = GM.jstDay(i);
        const d = ed[dayKey];
        const srv = srvMap[dayKey];
        const accD = o?.acc?.[dayKey];
        const outD = o?.out?.days?.find(x => x.d === dayKey);
        const unsentC = (accD?.c || 0) + (outD?.c || 0);
        const unsentW = (accD?.w || 0) + (outD?.w || 0);
        const unsentH = (accD?.h || 0) + (outD?.h || 0);
        c += Math.max(d?.c || 0, (srv?.c || 0) + unsentC);
        w += Math.max(d?.w || 0, (srv?.w || 0) + unsentW);
        h += Math.max(d?.h || 0, (srv?.h || 0) + unsentH);
        if (d) {
          lo += d.lo || 0;
          hi += d.hi || 0;
          modelUnk += (Array.isArray(d.qm) ? (d.qm[0] || 0) : 0);
        }
      }
      return { c, w, lo, hi, h, modelUnk, modelUnkRate: c > 0 ? modelUnk / c : 0 };
    },
    pendingCount(o) {
      if (!o) return 0;
      let total = o.pending || 0;
      if (o.acc && typeof o.acc === 'object') {
        for (const k in o.acc) total += (o.acc[k]?.c || 0);
      }
      if (o.out && Array.isArray(o.out.days)) {
        for (const d of o.out.days) total += (d?.c || 0);
      }
      return total;
    },
    tierFromR(r) {
      if (typeof r !== 'number' || !Number.isFinite(r)) return { tier: '-', label: '計測中' };
      if (r >= 20) return { tier: 'S', label: 'とてもスリム' };
      if (r >= 5) return { tier: 'A', label: 'スリム' };
      if (r >= -10) return { tier: 'B', label: '安定ペース' };
      return { tier: 'C', label: '基準より多め' };
    },
    today(o) {
      if (GM.e1Enabled(o) && !o?.v1Fallback) return GM.todayE1(o).c;
      const s = o?.me && o?.state, t = GM.day();
      if (!s) return (o?.days || {})[t] || 0;
      const x = Array.isArray(s.days) ? s.days.find(d => d.d === t) : null;
      return Math.max((o?.days || {})[t] || 0, (x ? x.c : 0) + (o?.pending || 0));
    },
    MIN_WEEK: 5,
    MIN_PREV: 5,
    MIN_DAYS: 30,
    MAX_RATIO: 2.5,
    localCounts(o) {
      const days = (o && o.days) || {};
      let w = 0, m = 0;
      for (let i = 0; i < 30; i++) {
        const c = days[GM.day(i)] || 0;
        if (i < 7) w += c;
        m += c;
      }
      return { w, m };
    },
    obsDays(o) {
      const days = o && o.days;
      if (!days || typeof days !== 'object') return null;
      const toDay = s => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : NaN;
      };
      let min = Infinity;
      for (const k in days) {
        if (!(days[k] > 0)) continue;
        const v = toDay(k);
        if (v < min) min = v;
      }
      if (!Number.isFinite(min)) return null;
      return toDay(GM.day(0)) - min + 1;
    },
    pace(w, m, obsDays) {
      const prev23 = Math.max(0, m - w);
      const base = prev23 / 23 * 7;
      const pending = reason => ({ ready: false, reason, w, m, prev23, base, improve: null, delta: null, improvePct: null, tier: '-', label: '計測中' });
      if (w < GM.MIN_WEEK) return pending('week');
      if (obsDays != null && obsDays < GM.MIN_DAYS) return pending('days');
      if (prev23 < GM.MIN_PREV || base < 1) return pending('base');
      if (w / base > GM.MAX_RATIO) return pending('ratio');
      const delta = (w - base) / base;
      const improve = (base - w) / base;
      const pct = Math.round(Math.abs(improve) * 100);
      const improvePct = pct === 0 ? 0 : (improve > 0 ? pct : -pct);
      let tier = 'C', label = '活用おおめ';
      if (improvePct >= 20) { tier = 'S'; label = 'とてもスリム'; }
      else if (improvePct >= 5) { tier = 'A'; label = 'スリム'; }
      else if (improvePct >= -10) { tier = 'B'; label = '安定ペース'; }
      return { ready: true, reason: '', w, m, prev23, base, improve, delta, improvePct, tier, label };
    },
    paceText(p) {
      if (!p.ready) return '計測中';
      const pct = p.improvePct ?? (Math.round(Math.abs(p.improve) * 100) * (p.improve < 0 ? -1 : 1));
      if (pct === 0) return '前のペース並み（±0%）';
      if (pct > 0) return `前より ${pct}% スリム`;
      return `前より +${-pct}% 多め`;
    }
  };

  const HOME = { led: 8, aircon: 500, phone: 15, yen: 31 };
  function homeOf(wh, rate) {
    const n = v => v >= 100 ? Math.round(v).toLocaleString('ja-JP') : v >= 10 ? String(Math.round(v)) : String(+v.toFixed(1));
    const time = s => s < 60 ? n(s) + '秒' : s < 3600 ? n(s / 60) + '分' : n(s / 3600) + '時間';
    const yen = wh / 1000 * (rate > 0 ? rate : HOME.yen);
    const c = wh / HOME.phone;
    return {
      yen: (yen <= 0 ? '0' : yen < 1 ? String(+yen.toPrecision(2)) : yen < 100 ? yen.toFixed(1) : Math.round(yen).toLocaleString('ja-JP')) + '円',
      led: time(wh / HOME.led * 3600),
      aircon: time(wh / HOME.aircon * 3600),
      phone: c < 1 ? n(c * 100) + '%' : n(c) + '回分'
    };
  }

  function multFromMwh(mWh) {
    return mWh > 0 ? mWh / BASE_MWH : 0;
  }

  function fmtMult(m) {
    if (!(m > 0)) return '—';
    return m >= 9.95 ? '×' + Math.round(m) : '×' + m.toFixed(1);
  }

  function modeLabel(mt) {
    if (!mt) return '';
    const mNames = { lite: 'Lite', flash: 'Flash', pro: 'Pro' };
    const tNames = { off: '高速', std: '思考', high: 'Deep Think', research: 'Deep Research' };
    const parts = [];
    if (mNames[mt.model]) parts.push(mNames[mt.model]);
    if (tNames[mt.think]) parts.push(tNames[mt.think]);
    return parts.join('・');
  }

  /* ========================================================================
   * 3. detect (extension/detect.js から移植)
   * ======================================================================== */
  const GM_DETECT = {
    // 現行モデル名の写像（e1係数: lite=軽量, flash=Hydrogen相当, pro=Neon/Carbon相当）
    MODEL_RULES: [
      ['lite', /lite|ライト|軽量/i],
      ['pro', /\bpro\b|プロ|neon|ネオン|carbon|カーボン|argon/i],
      ['flash', /flash|fast|高速|hydrogen|ハイドロゲン/i]
    ],
    // 周辺テキスト（extra）で使ってよいのはツール名だけ。一般ボタンの「思考」等に引っ張られない
    THINK_RULES: [
      ['research', /deep\s*research|リサーチ/i],
      ['high', /deep\s*think/i]
    ],
    // ラベル内だけの思考キーワード
    LABEL_THINK_RULES: [
      ['high', /じっくり/],
      ['std', /thinking|思考|標準/i]
    ],
    // 思考レベル表記。ラベル内のみ。「Neon高」「Neon（高）」も読むが、
    // 直後が日本語文字なら単独トークンでない（「高速」の高・「中文」の中）とみなす。
    // 「低 / Low」は思考なし(off)ではなく unk（代表0・上限に思考分を含む。監査20261219 指摘3）
    LEVEL_RULES: [
      ['high', /(^|[^\u3040-\u9fff])高($|[^\u3040-\u9fff])|extra\s*high|xhigh|\bhigh\b/i],
      ['std', /(^|[^\u3040-\u9fff])中($|[^\u3040-\u9fff])|\bmedium\b/i],
      ['unk', /(^|[^\u3040-\u9fff])低($|[^\u3040-\u9fff])|\blow\b/i]
    ],
    MODEL_SELECTORS: [
      '[data-test-id="bard-mode-menu-button"]',
      'bard-mode-switcher button',
      '.logo-pill-btn',
      '[data-test-id="model-selector"]',
      '.model-picker-button',
      'button[aria-label*="モデル"]',
      'button[aria-label*="Model"]'
    ],
    TOOL_SELECTORS: [
      '[data-test-id="toolbox-drawer-button"][aria-pressed="true"]',
      '.selected-tool-chip',
      '.tool-chip[aria-pressed="true"]',
    ],
    STOP_SELECTORS: [
      'button[aria-label*="停止"]',
      'button[aria-label*="Stop"]',
      '[data-test-id="stop-button"]',
      '.stop-icon',
      'mat-icon[data-mat-icon-name="stop"]'
    ],
    THOUGHT_SELECTORS: [
      'model-thoughts',
      '.model-thoughts',
      '[data-test-id*="thought"]',
      '[aria-label*="思考"]',
      '[aria-label*="Thinking"]'
    ],
    RESPONSE_TEXT_SELECTORS: [
      'message-content',
      '.model-response-text',
      '.markdown'
    ],
    FILE_SELECTORS: 'uploader-file-preview, .file-preview-container, [data-test-id="file-preview"], .attachment-preview',
    IMAGE_SELECTORS: 'generated-image img, .generated-image img, [data-test-id*="generated-image"] img',
    VIDEO_SELECTORS: 'generated-video video, .generated-video video, [data-test-id*="generated-video"] video',

    parseModelAndThink(labelText, extraText) {
      const label = String(labelText || '');
      const extra = String(extraText || '');
      let model = 'unk';
      for (const [m, re] of GM_DETECT.MODEL_RULES) {
        if (re.test(label)) { model = m; break; }
      }
      // 1) ツール名（Deep Research / Deep Think）は周辺テキストからも拾う
      let think = 'unk';
      for (const [t, re] of GM_DETECT.THINK_RULES) {
        if (re.test(label + ' ' + extra)) { think = t; break; }
      }
      // 2) ラベルのレベル表記（高・中・低 / High・Medium・Low）を周辺テキストより優先
      let explicitLevel = false;
      if (think === 'unk') {
        for (const [t, re] of GM_DETECT.LEVEL_RULES) {
          if (re.test(label)) { think = t; explicitLevel = true; break; }
        }
      }
      // 3) ラベル内の思考キーワード
      if (think === 'unk' && !explicitLevel) {
        for (const [t, re] of GM_DETECT.LABEL_THINK_RULES) {
          if (re.test(label)) { think = t; break; }
        }
      }
      // 明示レベル（低/Low=unk）にはフォールバックを適用しない
      if (!explicitLevel && think === 'unk') {
        if (model === 'flash') think = 'off';
        else if (model === 'pro') think = 'std';
      }
      return { model, think };
    },

    readModelAndThink(doc) {
      const d = doc || (typeof document !== 'undefined' ? document : null);
      if (!d) return { model: 'unk', think: 'unk' };
      let label = '';
      for (const sel of GM_DETECT.MODEL_SELECTORS) {
        const el = d.querySelector(sel);
        if (el && el.textContent && el.textContent.trim()) {
          label = el.textContent.trim().slice(0, 80);
          break;
        }
      }
      // スマホ画面フォールバック: 既知セレクタで拾えない場合、画面上部の
      // 短いボタン表示（例:「Neon 高」）からモデル名を含むものを探す
      if (GM_DETECT.parseModelAndThink(label, '').model === 'unk') {
        for (const el of d.querySelectorAll('button, [role="button"]')) {
          if (el.closest && el.closest('#gemini-power-meter')) continue;
          const t = el.textContent && el.textContent.trim();
          if (!t || t.length > 30) continue;
          const r = el.getBoundingClientRect && el.getBoundingClientRect();
          if (r && (r.top < 0 || r.top > 240)) continue;
          if (GM_DETECT.parseModelAndThink(t, '').model !== 'unk') { label = t; break; }
        }
      }
      let extra = '';
      for (const sel of GM_DETECT.TOOL_SELECTORS) {
        for (const el of d.querySelectorAll(sel)) {
          if (el.closest && el.closest('#gemini-power-meter')) continue;
          const t = el.textContent && el.textContent.trim();
          if (t && t.length <= 40) extra += ' ' + t;
        }
      }
      return GM_DETECT.parseModelAndThink(label, extra);
    },

    inspectResponse(respEl, ge) {
      const est = ge || GE;
      if (!respEl || !est) return { outChars: null, images: 0, imageDims: [], videos: 0, videoSec: null, hasThought: false };
      const hasThought = GM_DETECT.THOUGHT_SELECTORS.some(sel => !!respEl.querySelector(sel));

      let ja = 0, other = 0, foundContent = false;
      const thoughtEls = new Set(respEl.querySelectorAll(GM_DETECT.THOUGHT_SELECTORS.join(',')));
      for (const sel of GM_DETECT.RESPONSE_TEXT_SELECTORS) {
        const nodes = respEl.querySelectorAll(sel);
        if (nodes.length > 0) {
          foundContent = true;
          for (const node of nodes) {
            let insideThought = false;
            for (const th of thoughtEls) { if (th.contains && th.contains(node)) { insideThought = true; break; } }
            if (insideThought) continue;
            const c = est.countChars(node.textContent || '');
            ja += c.ja;
            other += c.other;
          }
          break;
        }
      }
      if (!foundContent) {
        const c = est.countChars(respEl.textContent || '');
        ja = c.ja;
        other = c.other;
      }

      const imgSet = new Set();
      for (const img of respEl.querySelectorAll(GM_DETECT.IMAGE_SELECTORS)) {
        if (img.closest && img.closest('button, .avatar, [class*="icon"]')) continue;
        imgSet.add(img);
      }
      const imageDims = [];
      for (const img of imgSet) {
        imageDims.push({ w: img.naturalWidth || img.clientWidth || 0, h: img.naturalHeight || img.clientHeight || 0 });
      }

      const vidSet = new Set(respEl.querySelectorAll(GM_DETECT.VIDEO_SELECTORS));
      let totalSec = 0, hasSec = false;
      for (const v of vidSet) {
        if (typeof v.duration === 'number' && Number.isFinite(v.duration) && v.duration > 0) {
          totalSec += v.duration;
          hasSec = true;
        }
      }

      return {
        outChars: (ja + other > 0 || imgSet.size > 0 || vidSet.size > 0) ? { ja, other } : null,
        images: imgSet.size,
        imageDims,
        videos: vidSet.size,
        videoSec: hasSec ? Math.round(totalSec * 10) / 10 : null,
        hasThought
      };
    }
  };

  /* ========================================================================
   * 4. バッチ生成・UUID ヘルパー（Code.gs validateBatch_ 準拠）
   * ======================================================================== */
  const BACKOFF_MINS = [1, 2, 4, 8, 16, 30];
  const EV_EXPIRE_MS = 12 * 60 * 1000; // research打ち切り(600秒)より長くし done2 確定を先に受け取る（監査20261219 指摘6）
  const ACC_AGE_MS = 60 * 1000;        // モバイルではタブ寿命が短いため1分で封印可能
  const DONE_FLUSH_DELAY_MS = 10000;   // 回答完了後10秒で同期（連続送信をまとめつつ離脱前に送る）
  const ACC_COUNT_FLUSH = 20;
  const MAX_BATCH_DAYS = 3;
  const MAX_DAY_C = 100;
  const MAX_DAY_H = 2000000;

  function makeUuid() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().toLowerCase();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  function emptyEd() { return { c: 0, w: 0, lo: 0, hi: 0, h: 0, man: 0, qm: [0, 0, 0, 0] }; }
  function emptyAcc(now) { return { c: 0, w: 0, h: 0, man: 0, qm: [0, 0, 0, 0], firstAt: now }; }

  function addEstToBucket(b, est) {
    b.c += 1;
    b.w += est.w;
    if ('lo' in b) { b.lo += est.lo; b.hi += est.hi; }
    b.h += est.h;
    if (est.qm & GE.Q.MANUAL) b.man += 1;
    if (!Array.isArray(b.qm) || b.qm.length !== 4) b.qm = [0, 0, 0, 0];
    [GE.Q.MODEL, GE.Q.THINK, GE.Q.IN, GE.Q.OUT].forEach((bit, i) => {
      if (est.qm & bit) b.qm[i] += 1;
    });
  }

  function applyDeltaToBucket(b, oldEst, newEst) {
    b.w = Math.max(0, (b.w || 0) + (newEst.w - oldEst.w));
    if ('lo' in b) {
      b.lo = Math.max(0, (b.lo || 0) + (newEst.lo - oldEst.lo));
      b.hi = Math.max(0, (b.hi || 0) + (newEst.hi - oldEst.hi));
    }
    b.h = Math.max(0, (b.h || 0) + (newEst.h - oldEst.h));
    if (!Array.isArray(b.qm) || b.qm.length !== 4) b.qm = [0, 0, 0, 0];
    [GE.Q.MODEL, GE.Q.THINK, GE.Q.IN, GE.Q.OUT].forEach((bit, i) => {
      const dBit = ((newEst.qm & bit) ? 1 : 0) - ((oldEst.qm & bit) ? 1 : 0);
      b.qm[i] = Math.max(0, b.qm[i] + dBit);
    });
  }

  function backupEst() {
    const base = GE.estimate({});
    return { ...base, w: GE.MANUAL, qm: GE.Q.MODEL | GE.Q.THINK | GE.Q.IN | GE.Q.OUT };
  }

  function accReadyToSeal(acc, ev, now, force) {
    const openDays = new Set();
    for (const eid in (ev || {})) {
      if (ev[eid]?.d) openDays.add(ev[eid].d);
    }
    let count = 0;
    let oldest = Infinity;
    let sealableDays = 0;
    for (const d in (acc || {})) {
      if (openDays.has(d)) continue;
      const x = acc[d];
      if (!x || !(x.c > 0 || x.h > 0)) continue;
      sealableDays++;
      count += x.c;
      if ((x.firstAt || 0) < oldest) oldest = x.firstAt || 0;
    }
    if (sealableDays === 0) return false;
    if (force) return true;
    if (count >= ACC_COUNT_FLUSH) return true;
    if (now - oldest >= ACC_AGE_MS) return true;
    return false;
  }

  function buildSealedBatch(accIn, ev, cv, now, force) {
    const acc = {};
    for (const k in (accIn || {})) {
      if (accIn[k]) acc[k] = { ...accIn[k], qm: Array.isArray(accIn[k].qm) ? [...accIn[k].qm] : [0, 0, 0, 0] };
    }
    if (!accReadyToSeal(acc, ev, now, force)) return null;

    const openDays = new Set();
    for (const eid in (ev || {})) if (ev[eid]?.d) openDays.add(ev[eid].d);

    const dates = Object.keys(acc).sort();
    const batchDays = [];
    for (const d of dates) {
      if (batchDays.length >= MAX_BATCH_DAYS) break;
      if (openDays.has(d)) continue;
      const cur = acc[d];
      if (!cur || !(cur.c > 0 || cur.h > 0)) { delete acc[d]; continue; }
      const takeC = Math.min(MAX_DAY_C, Math.floor(cur.c));
      const takeW = Math.min(takeC * GE.W_MAX, Math.max(0, Math.round(cur.w || 0)));
      const takeH = Math.min(MAX_DAY_H, Math.max(0, Math.round(cur.h || 0)));
      const takeMan = Math.min(takeC, Math.max(0, Math.floor(cur.man || 0)));
      const qArr = Array.isArray(cur.qm) ? cur.qm : [0, 0, 0, 0];
      const takeQm = [0, 1, 2, 3].map(i => Math.min(takeC, Math.max(0, Math.floor(qArr[i] || 0))));

      batchDays.push({ d, c: takeC, w: takeW, h: takeH, man: takeMan, qm: takeQm });

      const remC = cur.c - takeC;
      const remH = Math.max(0, (cur.h || 0) - takeH);
      if (remC <= 0 && remH <= 0) {
        delete acc[d];
      } else {
        acc[d] = {
          c: Math.max(0, remC),
          w: remC > 0 ? Math.max(0, (cur.w || 0) - takeW) : 0, // c=0 の繰り越しは h のみ（w は c 上限に収まらない）
          h: Math.max(0, (cur.h || 0) - takeH),
          man: Math.max(0, (cur.man || 0) - takeMan),
          qm: [0, 1, 2, 3].map(i => Math.max(0, (qArr[i] || 0) - takeQm[i])),
          firstAt: cur.firstAt || now
        };
      }
    }
    if (batchDays.length === 0) return null;

    const out = {
      bid: makeUuid(),
      fv: GE.FV,
      cv: Number.isInteger(cv) && cv >= 1 ? cv : GM.CV,
      client: CLIENT_VERSION,
      days: batchDays
    };
    return { out, acc };
  }

  // 同意ゲート: 同意（cv>=1）か明示的な辞退（cvPrompted>=1）の判断までは
  // 検知・文字数カウント・記録・送信を行わない（バッジと同意画面の表示のみ可）。
  function consentDecided(o) {
    return !!(o && (Number(o.cv) >= 1 || Number(o.cvPrompted) >= 1));
  }

  // 送信手段の選択: GM.xmlHttpRequest が使える環境ではそれを第一選択とし、
  // 使えない場合のみ fetch にフォールバックする（失敗時の再送はしない）。
  function pickTransport(us) {
    return (us && typeof us.xmlHttpRequest === 'function') ? 'gm-xhr' : 'fetch';
  }

  // Node テスト環境用エクスポート（DOMがない場合はここで終了）
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    globalThis.__GM_USERSCRIPT__ = {
      GE, GM, HOME, homeOf, GM_DETECT,
      BASE_MWH, multFromMwh, fmtMult, modeLabel,
      makeUuid, addEstToBucket, applyDeltaToBucket, backupEst,
      accReadyToSeal, buildSealedBatch, consentDecided, pickTransport
    };
    return;
  }

  /* ========================================================================
   * 5. ブラウザ実行部（重複起動防止）
   * ======================================================================== */
  if (window.__gemMeter) return;
  window.__gemMeter = true;

  /* ---- 永続化層 ----
   * 認証情報（me）と同意（cv / cvPrompted）は Userscripts の GM 保存領域
   * （ページのスクリプトから読めず、ITP の7日削除も受けにくい）に置く。
   * 作業データ（集計・キュー等）のみ localStorage に置く。
   * GM API が使えない環境では localStorage にフォールバックして動作を止めない。
   * GM API は非同期のため、起動時に secureCache へ読み込んでから同期的に使う。 */
  const SECURE_KEYS = ['me', 'cv', 'cvPrompted'];
  const gmStore = (US && typeof US.getValue === 'function' && typeof US.setValue === 'function') ? US : null;
  let secureCache = {};
  let secureLoaded = !gmStore; // GM がなければ最初から LS フォールバックで確定
  let memStore = {};
  const listeners = new Set();

  function readLS() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...memStore };
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        memStore = parsed;
        return { ...parsed };
      }
      return {};
    } catch {
      return { ...memStore };
    }
  }

  function readAll() {
    const ls = readLS();
    if (gmStore) {
      // GM モードでは認証情報・同意は secureCache が正本。LS 側の残骸は無視する
      for (const k of SECURE_KEYS) delete ls[k];
      return { ...ls, ...secureCache };
    }
    return ls;
  }

  function writeLS(next) {
    const lsPart = { ...next };
    if (gmStore) for (const k of SECURE_KEYS) delete lsPart[k];
    memStore = lsPart;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lsPart));
    } catch {
      // プライベートブラウズや容量上限時はメモリ上で継続
    }
  }

  function persistSecure(key, value) {
    if (!gmStore) return;
    try {
      const r = value === undefined
        ? (typeof US.deleteValue === 'function' ? US.deleteValue(key) : US.setValue(key, null))
        : US.setValue(key, value);
      if (r && typeof r.catch === 'function') r.catch(e => console.error('[Gemini電力メーター] GM保存失敗', e));
    } catch (e) {
      console.error('[Gemini電力メーター] GM保存失敗', e);
    }
  }

  function writeAll(next) {
    if (gmStore) {
      for (const k of SECURE_KEYS) {
        if (k in next && JSON.stringify(next[k] ?? null) !== JSON.stringify(secureCache[k] ?? null)) {
          if (next[k] === undefined || next[k] === null) delete secureCache[k];
          else secureCache[k] = next[k];
          persistSecure(k, secureCache[k]);
        }
      }
    }
    writeLS(next);
    const merged = readAll();
    for (const fn of listeners) {
      try { fn(merged); } catch {}
    }
  }

  const db = {
    get(keys) {
      const all = readAll();
      if (keys == null) return all;
      if (typeof keys === 'string') return { [keys]: all[keys] };
      const res = {};
      for (const k of keys) res[k] = all[k];
      return res;
    },
    set(patch) {
      const all = readAll();
      const next = { ...all, ...patch };
      writeAll(next);
      return next;
    },
    remove(keys) {
      const all = readAll();
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) delete all[k];
      if (gmStore) {
        for (const k of list) {
          if (SECURE_KEYS.includes(k)) {
            delete secureCache[k];
            persistSecure(k, undefined);
          }
        }
      }
      writeAll(all);
      return all;
    }
  };

  // 起動時: GM から認証情報・同意を読み込み、旧版が localStorage に残した
  // me / cv / cvPrompted があれば GM へ移行して LS 側を消す。
  async function loadSecure() {
    if (!gmStore) return;
    try {
      const ls = readLS();
      let lsDirty = false;
      for (const k of SECURE_KEYS) {
        let v;
        try { v = await US.getValue(k, undefined); } catch { v = undefined; }
        if (v !== undefined && v !== null) {
          secureCache[k] = v;
        } else if (ls[k] !== undefined && ls[k] !== null) {
          secureCache[k] = ls[k];
          persistSecure(k, ls[k]);
        }
        if (k in ls) { delete ls[k]; lsDirty = true; }
      }
      if (lsDirty) writeLS(ls);
    } catch (e) {
      console.error('[Gemini電力メーター] GM読み込み失敗', e);
    } finally {
      secureLoaded = true;
    }
  }

  let qChain = Promise.resolve();
  const lock = fn => {
    const r = qChain.then(fn);
    qChain = r.catch(e => console.error('[Gemini電力メーター]', e));
    return r;
  };

  /* ---- GAS サーバー通信 ----
   * 第一選択は GM.xmlHttpRequest（ページの CSP / CORS を受けない）。
   * 使えない環境でのみ fetch にフォールバックする。no-cors は使わない
   * （応答が読めず冪等確認ができないため）。失敗時に別手段で再送はしない
   * （v1 record は冪等でないため二重計上を避ける）。
   * Content-Type は text/plain でプリフライトを回避する。 */
  function gmXhrPost(body) {
    return new Promise((resolve, reject) => {
      try {
        US.xmlHttpRequest({
          method: 'POST',
          url: GM.api,
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          data: body,
          timeout: 30000,
          onload: r => {
            try { resolve(JSON.parse(r.responseText)); }
            catch { reject(Error('サーバーにつながりませんでした。通信を確認してください。')); }
          },
          onerror: () => reject(Error('サーバーにつながりませんでした。通信を確認してください。')),
          ontimeout: () => reject(Error('サーバーにつながりませんでした。通信を確認してください。'))
        });
      } catch {
        reject(Error('サーバーにつながりませんでした。通信を確認してください。'));
      }
    });
  }

  async function api(f, ...a) {
    const body = JSON.stringify({ f, a });
    let j;
    if (pickTransport(US) === 'gm-xhr') {
      j = await gmXhrPost(body);
    } else {
      const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tid = ac ? setTimeout(() => ac.abort(), 30000) : 0;
      try {
        const r = await fetch(GM.api, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body,
          credentials: 'omit',
          signal: ac ? ac.signal : undefined
        });
        j = await r.json();
      } catch {
        throw Error('サーバーにつながりませんでした。通信を確認してください。');
      } finally {
        if (tid) clearTimeout(tid);
      }
    }
    if (j.error) throw Error(String(j.error).replace(/^Error:\s*/, ''));
    return j.ok;
  }

  /* ---- v1 記録・送信 ---- */
  const addV1 = (n, how) => lock(() => {
    const { days = {}, pending = 0, me } = db.get(['days', 'pending', 'me']);
    const t = GM.day();
    const old = GM.day(40);
    days[t] = (days[t] || 0) + n;
    for (const k in days) if (k < old) delete days[k];
    db.set({ days, pending: me ? pending + n : 0, last: Date.now(), how });
  });

  let sendingV1 = false;
  async function flushV1() {
    if (!consentDecided(db.get(['cv', 'cvPrompted']))) return; // 同意判断前は送信しない
    if (sendingV1) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    sendingV1 = true;
    try {
      for (;;) {
        const { me, pending = 0 } = db.get(['me', 'pending']);
        if (!me || pending < 1) break;
        const state = await api('record', me.id, me.token);
        await lock(() => {
          const x = db.get(['me', 'pending']);
          if (x.me?.id === me.id) {
            db.set({ state, pending: Math.max(0, (x.pending || 0) - 1), error: '', synced: Date.now() });
          }
        });
      }
    } catch (e) {
      await handleFail(e);
    } finally {
      sendingV1 = false;
    }
  }

  async function handleFail(e) {
    const m = e.message;
    if (m === 'AUTH') {
      await lock(() => {
        db.remove(['me', 'state', 'state2', 'pending', 'acc', 'out', 'badOut', 'backoff']);
        db.set({ error: '連携コードが無効になりました。PC拡張から引き継ぎコードを再入力してください。' });
      });
    } else if (/上限/.test(m)) {
      await lock(() => db.set({ pending: 0, error: m }));
    } else {
      await lock(() => db.set({ error: m }));
    }
  }

  /* ---- v2 (e1) 記録・冪等バッチ送信・v1フォールバック ---- */
  let doneFlushTimer = 0;
  function schedulePromptFlush(delayMs = DONE_FLUSH_DELAY_MS) {
    clearTimeout(doneFlushTimer);
    doneFlushTimer = setTimeout(() => {
      doneFlushTimer = 0;
      const o = db.get(['me', 'cv', 'state2', 'v1Fallback', 'ev']);
      if (!o.me || !GM.e1Enabled(o) || o.v1Fallback) return;
      if (o.ev && Object.keys(o.ev).length > 0) return;
      flush2(true);
    }, delayMs);
  }

  async function handleAsk2(m) {
    let shouldTrigger = false;
    let scheduleQuick = false;
    let fallbackV1 = false;
    await lock(() => {
      const o = db.get(['cv', 'state2', 'me', 'ev', 'ed', 'acc', 'v1Fallback']);
      if (!GM.e1Enabled(o) || o.v1Fallback) {
        fallbackV1 = true;
        return;
      }
      const now = Date.now();
      const d = GM.jstDay(0);
      const old = GM.jstDay(40);
      const ev = o.ev || {};
      const ed = o.ed || {};
      const acc = o.acc || {};
      const f = m.f || {};
      const isManual = !!(f.manual || m.how === 'manual');
      const isBackup = !!(f.backup || m.how === 'backup');

      let est;
      if (isManual) {
        est = GE.estimate({ manual: true });
      } else if (isBackup) {
        est = backupEst();
      } else {
        const provF = {
          model: f.model,
          think: f.think,
          inChars: f.inChars ?? null,
          outChars: null,
          files: f.files || 0,
          images: 0,
          videos: 0
        };
        est = GE.estimate(provF);
        const eid = m.eid || makeUuid();
        ev[eid] = { d, f: provF, est, t: now };
      }

      if (!ed[d]) ed[d] = emptyEd();
      addEstToBucket(ed[d], est);
      for (const k in ed) if (k < old) delete ed[k];

      if (o.me) {
        if (!acc[d]) acc[d] = emptyAcc(now);
        addEstToBucket(acc[d], est);
        let accCount = 0;
        for (const k in acc) accCount += (acc[k]?.c || 0);
        if (accCount >= ACC_COUNT_FLUSH || isManual) shouldTrigger = true;
        else if (isBackup) scheduleQuick = true;
      }

      db.set({ ev, ed, acc, last: now, how: m.how || (isManual ? 'manual' : 'send') });
    });

    if (fallbackV1) {
      await addV1(1, m.how || 'send');
      await flushV1();
      return;
    }
    if (shouldTrigger) flush2(true);
    else if (scheduleQuick) schedulePromptFlush(5000);
  }

  async function handleDone2(m) {
    let shouldSchedule = false;
    await lock(() => {
      const o = db.get(['cv', 'state2', 'v1Fallback', 'ev', 'ed', 'acc', 'me']);
      if (!GM.e1Enabled(o) || o.v1Fallback) return;
      const ev = o.ev || {};
      const entry = m.eid && ev[m.eid];
      if (!entry) return;

      const ed = o.ed || {};
      const acc = o.acc || {};
      const fin = m.f || {};
      const finalF = {
        ...entry.f,
        think: (fin.think && (entry.f.think === 'unk' || entry.f.think === 'off')) ? fin.think : entry.f.think,
        outChars: fin.outChars ?? null,
        images: fin.images || 0,
        videos: fin.videos || 0
      };
      const finalEst = GE.estimate(finalF);
      if (fin.partial) finalEst.qm |= GE.Q.OUT;

      if (!ed[entry.d]) ed[entry.d] = emptyEd();
      applyDeltaToBucket(ed[entry.d], entry.est, finalEst);
      if (o.me && acc[entry.d] && acc[entry.d].c > 0) {
        applyDeltaToBucket(acc[entry.d], entry.est, finalEst);
      }

      delete ev[m.eid];
      db.set({ ev, ed, acc, last: Date.now() });
      if (o.me && Object.keys(ev).length === 0) shouldSchedule = true;
    });
    if (shouldSchedule) schedulePromptFlush(DONE_FLUSH_DELAY_MS);
  }

  async function expireEv(now = Date.now()) {
    await lock(() => {
      const { ev } = db.get('ev');
      if (!ev || typeof ev !== 'object') return;
      let changed = false;
      for (const eid in ev) {
        if (now - (ev[eid]?.t || 0) >= EV_EXPIRE_MS) {
          delete ev[eid];
          changed = true;
        }
      }
      if (changed) db.set({ ev });
    });
  }

  async function seal(force = false, now = Date.now()) {
    let sealed = false;
    await lock(() => {
      const o = db.get(['me', 'cv', 'state2', 'ev', 'acc', 'out', 'v1Fallback']);
      if (!o.me || !GM.e1Enabled(o) || o.v1Fallback) return;
      if (o.out) { sealed = true; return; }
      const res = buildSealedBatch(o.acc || {}, o.ev || {}, o.cv || GM.CV, now, force);
      if (!res) return;
      db.set({ out: res.out, acc: res.acc });
      sealed = true;
    });
    return sealed;
  }

  // v1 へ戻す前に out を同じ bid で1回だけ再送して確認する（監査20261219 指摘7）。
  // 成功/dup なら記録済みとして消す。確認できない場合は二重計上を避け badOut に隔離し v1 に回さない。
  async function reconcileOut() {
    const snap = db.get(['me', 'out']);
    if (!snap.me || !snap.out) return;
    const batch = snap.out;
    try {
      const state2 = await api('record2', snap.me.id, snap.me.token, batch);
      await lock(() => {
        const x = db.get(['me', 'out']);
        if (x.me?.id === snap.me.id && x.out?.bid === batch.bid) {
          db.set({ state2, out: null, synced: Date.now() });
        }
      });
    } catch (e) {
      await lock(() => {
        const x = db.get(['me', 'out']);
        if (x.me?.id === snap.me.id && x.out?.bid === batch.bid) {
          db.set({
            out: null,
            badOut: { at: Date.now(), error: 'v1移行前に記録済みか確認できず隔離: ' + e.message, batch }
          });
        }
      });
    }
  }

  async function moveE1ToPending(extra = {}, opts = {}) {
    if (!opts.outUnrecorded) await reconcileOut();
    await lock(() => {
      const o = db.get(['pending', 'acc', 'out', 'state2']);
      let moved = 0;
      if (opts.outUnrecorded && o.out && Array.isArray(o.out.days)) {
        for (const d of o.out.days) moved += Math.max(0, Math.floor(d.c || 0));
      }
      if (o.acc && typeof o.acc === 'object') {
        for (const k in o.acc) moved += Math.max(0, Math.floor(o.acc[k]?.c || 0));
      }
      const patch = typeof extra === 'function' ? extra(o, moved) : extra;
      db.set({
        pending: (o.pending || 0) + moved,
        ev: {},
        acc: {},
        out: null,
        backoff: { tries: 0, nextAt: 0 },
        ...patch
      });
    });
  }

  async function fallbackToV1Server() {
    const { state2 } = db.get('state2');
    await moveE1ToPending({ v1Fallback: true, error: '' }, { outUnrecorded: state2?.srv !== 'v2' });
    await flushV1();
  }

  let sending2 = false;
  async function flush2(force = false) {
    if (!consentDecided(db.get(['cv', 'cvPrompted']))) return; // 同意判断前は送信しない
    if (sending2) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    sending2 = true;
    try {
      await expireEv();
      const o0 = db.get(['me', 'cv', 'state2', 'pending', 'out', 'acc', 'backoff', 'v1Fallback']);
      if (!o0.me) return;
      if (!GM.e1Enabled(o0) || o0.v1Fallback) {
        await flushV1();
        return;
      }
      if (o0.pending > 0) {
        await flushV1();
      }

      for (let rounds = 0; rounds < 5; rounds++) {
        const cur = db.get(['me', 'cv', 'state2', 'out', 'acc', 'backoff', 'v1Fallback']);
        if (!cur.me || !GM.e1Enabled(cur) || cur.v1Fallback) break;
        if (cur.out && !force && (cur.backoff?.nextAt || 0) > Date.now()) break;
        if (!cur.out) {
          const didSeal = await seal(force);
          if (!didSeal) break;
        }
        const snap = db.get(['me', 'out']);
        if (!snap.me || !snap.out) break;
        const batch = snap.out;

        try {
          const state2 = await api('record2', snap.me.id, snap.me.token, batch);
          await lock(() => {
            const x = db.get(['me', 'out']);
            if (x.me?.id === snap.me.id && x.out?.bid === batch.bid) {
              db.set({
                state2,
                out: null,
                backoff: { tries: 0, nextAt: 0 },
                v1Fallback: false,
                error: state2?.late > 0 ? `日付が範囲外のため ${state2.late} 件分は記録されませんでした。端末の時計を確認してください。` : '',
                synced: Date.now()
              });
            }
          });
          if (state2?.cfg?.e1 === false) {
            await moveE1ToPending({ v1Fallback: true, error: '' });
            await flushV1();
            break;
          }
          if (!force) break;
        } catch (e) {
          const msg = e.message;
          if (msg === 'AUTH') {
            await handleFail(e);
            break;
          }
          if (msg === 'E1_OFF') {
            let st2 = null;
            try { st2 = await api('getState2', snap.me.id, snap.me.token); } catch {}
            await moveE1ToPending(o => ({
              state2: (st2 && st2.cfg && st2.cfg.e1 === false)
                ? st2
                : { ...(st2 || o.state2 || { srv: 'v2' }), cfg: { ...(st2?.cfg || o.state2?.cfg || {}), e1: false } },
              v1Fallback: true,
              error: ''
            }));
            await flushV1();
            break;
          }
          if (/不正なリクエスト/.test(msg)) {
            let probe = 'unknown';
            let st2 = null;
            try {
              st2 = await api('getState2', snap.me.id, snap.me.token);
              probe = 'v2';
            } catch (e2) {
              if (e2.message === 'AUTH') {
                await handleFail(e2);
                break;
              }
              if (/不正なリクエスト/.test(e2.message)) probe = 'v1';
            }
            if (probe === 'v1') {
              await fallbackToV1Server();
              break;
            }
            if (probe === 'v2') {
              if (st2?.cfg?.e1 === false) {
                await moveE1ToPending({ state2: st2, v1Fallback: true, error: '' });
                await flushV1();
                break;
              }
              await lock(() => {
                const x = db.get(['me', 'out']);
                if (x.me?.id === snap.me.id && x.out?.bid === batch.bid) {
                  db.set({
                    ...(st2 ? { state2: st2 } : {}),
                    out: null,
                    badOut: { at: Date.now(), error: msg, batch },
                    backoff: { tries: 0, nextAt: 0 },
                    error: msg
                  });
                }
              });
              break;
            }
          }
          // 通信エラー等: out（同じ bid）を保持したまま指数バックオフ
          await lock(() => {
            const x = db.get('backoff');
            const tries = x.backoff?.tries || 0;
            const mins = BACKOFF_MINS[Math.min(tries, BACKOFF_MINS.length - 1)];
            db.set({
              backoff: { tries: tries + 1, nextAt: Date.now() + mins * 60000 },
              error: msg
            });
          });
          break;
        }
      }
    } finally {
      sending2 = false;
    }
  }

  async function refresh(manual = false) {
    if (!consentDecided(db.get(['cv', 'cvPrompted']))) return; // 同意判断前は送信しない
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const o = db.get(['me', 'pending', 'cv', 'state2', 'acc', 'out', 'v1Fallback']);
    if (!o.me) return;
    if (GM.optedIn(o)) {
      await expireEv();
      if (o.pending > 0) await flushV1();
      if (o.state2?.cfg?.e1 !== false && !o.v1Fallback && (o.out || Object.keys(o.acc || {}).length > 0)) {
        await flush2(true);
        const after = db.get(['out', 'state2']);
        if (after.state2 && !after.out && after.state2?.cfg?.e1 !== false) return;
      }
      if (!o.v1Fallback || manual) {
        try {
          const state2 = await api('getState2', o.me.id, o.me.token);
          await lock(() => {
            const x = db.get('me');
            if (x.me?.id === o.me.id) {
              db.set({ state2, v1Fallback: false, error: '', synced: Date.now() });
            }
          });
          if (state2?.cfg?.e1 !== false) return;
          await moveE1ToPending({ v1Fallback: true, error: '' });
        } catch (e) {
          if (e.message === 'AUTH') { await handleFail(e); return; }
          if (/不正なリクエスト/.test(e.message)) {
            await fallbackToV1Server();
          } else {
            await handleFail(e);
            return;
          }
        }
      }
    }
    const o1 = db.get(['me', 'pending']);
    if (!o1.me) return;
    if (o1.pending) return flushV1();
    try {
      const state = await api('getState', o1.me.id, o1.me.token);
      await lock(() => {
        const x = db.get(['me', 'pending']);
        if (x.me?.id === o1.me.id && !x.pending) db.set({ state, error: '', synced: Date.now() });
      });
    } catch (e) {
      await handleFail(e);
    }
  }

  async function linkAccount(rawCode) {
    const trimmed = String(rawCode || '').trim();
    const dotIdx = trimmed.indexOf('.');
    if (dotIdx <= 0 || dotIdx === trimmed.length - 1) {
      throw Error('引き継ぎコードは「id.token」形式で入力してください。');
    }
    const id = trimmed.slice(0, dotIdx).trim();
    const token = trimmed.slice(dotIdx + 1).trim();
    if (!/^[\w-]{36}$/.test(id) || !token) {
      throw Error('引き継ぎコードの形式が正しくありません。');
    }

    const o = db.get('cv');
    if (GM.optedIn(o)) {
      let state2 = null, state = null, isV1 = false;
      try {
        state2 = await api('getState2', id, token);
      } catch (e) {
        if (e.message === 'AUTH') throw Error('引き継ぎコードが正しくありません。');
        if (/不正なリクエスト/.test(e.message)) {
          isV1 = true;
          try { state = await api('getState', id, token); }
          catch (e2) { throw Error(e2.message === 'AUTH' ? '引き継ぎコードが正しくありません。' : e2.message); }
        } else {
          throw e;
        }
      }
      await lock(() => db.set({
        me: { id, token },
        state: state || null,
        state2: state2 || null,
        v1Fallback: isV1,
        error: '',
        synced: Date.now(),
        pending: 0,
        acc: {},
        out: null,
        backoff: { tries: 0, nextAt: 0 }
      }));
      return;
    }

    let state;
    try {
      state = await api('getState', id, token);
    } catch (e) {
      throw Error(e.message === 'AUTH' ? '引き継ぎコードが正しくありません。' : e.message);
    }
    await lock(() => db.set({
      me: { id, token },
      state,
      state2: null,
      v1Fallback: false,
      error: '',
      synced: Date.now(),
      pending: 0
    }));
  }

  async function unlinkLocalAccount() {
    await lock(() => {
      db.remove(['me', 'state', 'state2', 'pending', 'synced', 'acc', 'out', 'badOut', 'backoff', 'v1Fallback']);
      db.set({ error: '' });
    });
  }

  async function setConsent(on) {
    const enable = !!on;
    if (enable) {
      const { me, pending = 0 } = db.get(['me', 'pending']);
      if (me && pending > 0) await flushV1();
      await lock(() => db.set({ cv: GM.CV, cvPrompted: GM.CV, v1Fallback: false, error: '' }));
      await refresh(true);
    } else {
      await moveE1ToPending({ cv: 0, cvPrompted: GM.CV });
      await refresh(false);
    }
  }

  async function dismissConsent() {
    await lock(() => db.set({ cvPrompted: GM.CV }));
  }

  /* ========================================================================
   * 6. watchGemini (extension/detect.js の DOM 検知ロジックを移植)
   * ======================================================================== */
  function watchGemini(onAsk, opts) {
    opts = opts || {};
    const isOptedIn = typeof opts.isOptedIn === 'function' ? opts.isOptedIn : () => false;
    const onAsk2 = typeof opts.onAsk2 === 'function' ? opts.onAsk2 : null;
    const onDone2 = typeof opts.onDone2 === 'function' ? opts.onDone2 : null;
    const onDomChange = typeof opts.onDomChange === 'function' ? opts.onDomChange : null;

    const count = s => document.querySelectorAll(s).length;
    const now = () => ({ u: count('user-query'), m: count('model-response'), path: location.pathname });
    const editor = () => document.querySelector('rich-textarea .ql-editor[contenteditable="true"], .ql-editor[contenteditable="true"]');
    const filled = () => { const e = editor(); return !!e && e.textContent.trim() !== ''; };
    const makeEid = () => makeUuid();

    function readFiles() {
      const els = [...document.querySelectorAll(GM_DETECT.FILE_SELECTORS)];
      return Math.min(10, els.filter(el => !els.some(other => other !== el && other.contains && other.contains(el))).length);
    }

    function isStopVisible() {
      for (const sel of GM_DETECT.STOP_SELECTORS) {
        for (const el of document.querySelectorAll(sel)) {
          if (el.closest && el.closest('#gemini-power-meter')) continue;
          if (el.offsetParent !== null) return true;
        }
      }
      return false;
    }

    const activeWatchers = new Set();
    const stopOutputWatchers = () => {
      for (const stopW of activeWatchers) stopW();
      activeWatchers.clear();
    };

    function startOutputWatch(eid, preM, basePath, initThink) {
      if (!onDone2 || !isOptedIn()) return;
      const startMs = Date.now();
      const maxMs = initThink === 'research' ? 600000 : 180000;
      const baseConvMatch = /\/(app|gem\/[^/]+)\/(\w+)/.exec(basePath);
      const baseConvId = baseConvMatch ? baseConvMatch[2] : null;
      let lastSig = '';
      let stableSec = 0;
      let lastInfo = null;
      let sawResponse = false;

      const finish = partial => {
        clearInterval(iv);
        activeWatchers.delete(stopWatch);
        if (!isOptedIn()) return;
        const genMs = Math.max(0, Date.now() - startMs);
        const info = lastInfo || { outChars: null, images: 0, imageDims: [], videos: 0, videoSec: null, hasThought: false };
        const payload = {
          outChars: info.outChars,
          images: info.images,
          imageDims: info.imageDims,
          videos: info.videos,
          videoSec: info.videoSec,
          genMs,
          partial: !!partial
        };
        if (info.hasThought && (initThink === 'unk' || initThink === 'off')) {
          payload.think = 'std';
        }
        onDone2(eid, payload);
      };

      const stopWatch = () => { clearInterval(iv); };
      activeWatchers.add(stopWatch);

      const iv = setInterval(() => {
        if (!isOptedIn()) {
          clearInterval(iv);
          activeWatchers.delete(stopWatch);
          return;
        }
        const curMatch = /\/(app|gem\/[^/]+)\/(\w+)/.exec(location.pathname);
        if (baseConvId && curMatch && curMatch[2] !== baseConvId) {
          finish(true);
          return;
        }

        const resps = document.querySelectorAll('model-response');
        const stopping = isStopVisible();
        let target = null;
        if (resps.length > preM) {
          target = resps[resps.length - 1];
          sawResponse = true;
        } else if (resps.length > 0 && (stopping || sawResponse)) {
          target = resps[resps.length - 1];
          sawResponse = true;
        }

        if (target) {
          const info = GM_DETECT.inspectResponse(target, GE);
          lastInfo = info;
          const sig = `${info.outChars ? info.outChars.ja : -1}:${info.outChars ? info.outChars.other : -1}:${info.images}:${info.videos}`;
          if (sig === lastSig && (info.outChars !== null || info.images > 0 || info.videos > 0)) {
            if (!stopping) stableSec++;
            else stableSec = 0;
          } else {
            lastSig = sig;
            stableSec = 0;
          }
          if (stableSec >= 3 && !stopping) {
            finish(false);
            return;
          }
        }

        if (Date.now() - startMs >= maxMs) {
          finish(true);
        }
      }, 1000);
    }

    let g = null, weak = 0;

    const arm = (strong, captureInput) => {
      if (!strong && g && g.strong && Date.now() - g.t < 5000) return;
      clearTimeout(weak); weak = 0;
      const had = filled();
      let feat = null;
      // 文字数カウントは同意後（isOptedIn()）のみ実行。本文は保存・送信しない
      if (isOptedIn()) {
        const mt = GM_DETECT.readModelAndThink(document);
        const files = readFiles();
        let inChars = null;
        if (captureInput) {
          const e = editor();
          if (e && had) {
            inChars = GE.countChars(e.textContent || '');
          } else if (files > 0) {
            inChars = { ja: 0, other: 0 };
          }
        }
        feat = { model: mt.model, think: mt.think, inChars, files };
      }
      const me = g = { ...now(), strong, t: Date.now(), had, feat };
      if (strong) {
        setTimeout(() => {
          if (g === me && me.had && !filled() && !count('user-query')) hit('backup');
        }, 5000);
      }
      check();
    };

    const hit = how => {
      const snap = g;
      g = null; clearTimeout(weak); weak = 0;
      if (isOptedIn() && onAsk2) {
        const eid = makeEid();
        const isBackup = how === 'backup';
        const f = isBackup
          ? { model: 'unk', think: 'unk', inChars: null, files: 0, backup: true }
          : (snap && snap.feat ? snap.feat : { ...GM_DETECT.readModelAndThink(document), inChars: null, files: readFiles() });
        onAsk2(eid, how, f);
        if (!isBackup) {
          startOutputWatch(eid, snap ? snap.m : count('model-response'), snap ? snap.path : location.pathname, f.think);
        }
        return;
      }
      onAsk(how);
    };

    const waiting = n => n.u - n.m > g.u - g.m;
    function check() {
      if (onDomChange) onDomChange();
      if (!g) return;
      if (Date.now() - g.t > 8000) { g = null; clearTimeout(weak); weak = 0; return; }
      const n = now();
      if (g.strong) { if (n.u > g.u || waiting(n)) hit('send'); return; }
      const home = /\/(app|gem\/[^/]+)\/?$/.test(g.path);
      if (n.u === g.u + 1 && (n.path === g.path && g.u > 0 || home && g.u === 0)) { hit('button'); return; }
      const ok = waiting(n) && (n.path === g.path || !/\/(app|gem\/[^/]+)\/\w+/.test(g.path) && n.u <= 1);
      if (!ok) { clearTimeout(weak); weak = 0; }
      else if (!weak) weak = setTimeout(() => { weak = 0; if (g && !g.strong && waiting(now())) hit('button'); }, 800);
    }

    const key = e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && e.target.closest?.('.ql-editor') && filled()) {
        arm(true, true);
      }
    };
    const click = e => {
      if (e.composedPath?.().some(el => el?.id === 'gemini-power-meter')) return;
      const t = e.target; if (!t || !t.closest) return;
      if (t.closest('.send-button, [data-test-id="send-button-container"], button[aria-label*="送信"], button[aria-label*="Send"]')) {
        if (filled() || count(GM_DETECT.FILE_SELECTORS)) arm(true, true);
        return;
      }
      if (t.closest('[data-test-id="regenerate-option"]')) { arm(true, false); return; }
      if (t.closest('a[href], nav, [data-test-id="conversation"], bard-sidenav, side-navigation-v2, .ql-editor')) {
        if (g && !g.strong) g = null;
        return;
      }
      if (t.closest('.follow-up-button, follow-up')) { arm(true, false); return; }
      arm(false, false);
    };

    addEventListener('keydown', key, true);
    addEventListener('click', click, true);
    const mo = new MutationObserver(check);
    mo.observe(document.documentElement, { childList: true, subtree: true });
    const stopAll = () => {
      removeEventListener('keydown', key, true);
      removeEventListener('click', click, true);
      mo.disconnect();
      stopOutputWatchers();
    };
    stopAll.stopOutputWatchers = stopOutputWatchers;
    return stopAll;
  }

  /* ========================================================================
   * 7. 右上ピルバッジ & 展開パネル（初回セットアップ・PC連携UI付き）
   * ======================================================================== */
  document.getElementById('gemini-power-meter')?.remove();
  const host = document.createElement('div');
  host.id = 'gemini-power-meter';
  host.style.cssText = 'position:fixed;right:max(12px,env(safe-area-inset-right));top:calc(56px + env(safe-area-inset-top));z-index:2147483000;pointer-events:none';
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

  .badge{min-height:44px;padding:8px 16px}
  .panel{width:min(340px,calc(100vw - 24px));max-height:calc(100dvh - 124px)}
  .p-head{position:sticky;top:0;z-index:1}
</style>
<div class="wrap">
  <button type="button" class="badge glass" aria-expanded="false" aria-controls="gm-panel" aria-label="電力メーター">
    <span class="b-top"><span class="dot" data-t="-"></span><span class="b-mult" data-f="bMult">×—</span><span class="b-cnt" data-f="bSub">今日 0回</span><span class="chev" aria-hidden="true">▾</span></span>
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
      <div class="err" data-f="errBox" hidden></div>
      <div class="okmsg" data-f="okBox" hidden></div>

      <div class="setup-box" data-f="consentBox" hidden>
        <p class="setup-title">初回設定：くわしい電力推定への同意</p>
        <div>推定の精度を上げるため、質問と回答の<strong>文字数</strong>（日本語とそれ以外）、モデル・思考モード、生成画像・動画の件数だけを端末内で数えます。</div>
        <div><strong>質問や回答の本文は一切保存も送信もしません。</strong>PC連携時にサーバーへ送るのは、1日ごとの回数・推定Wh合計・不明件数だけです。いつでも元に戻せます。</div>
        <div class="actions">
          <button type="button" class="btn pri" data-f="btnOptIn">同意してくわしい推定を使う</button>
          <button type="button" class="btn" data-f="btnKeepV1">同意せず回数だけで使う</button>
        </div>
      </div>

      <div class="sec">
        <div class="hero"><span class="hero-mult" data-f="heroMult">×—</span><span class="hero-label" data-f="heroLabel">標準の質問 = ×1.0</span></div>
        <div class="today-line">今日 <b data-f="tWh">0</b> Wh（推定）<span class="muted" data-f="tCnt"></span></div>
        <span class="muted" data-f="tRange" hidden></span>
        <span class="muted" data-f="avgMultNote" hidden></span>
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
        <div class="actions">
          <button type="button" class="btn sm" data-f="btnPlus">＋1回 手動で記録</button>
        </div>
      </div>

      <div class="sec">
        <p class="sec-h" data-f="weekTitle">今週の自分（直近7日）</p>
        <div class="week-bars" data-f="weekBars" aria-hidden="true"></div>
        <div class="kv"><span class="muted">回数・消費電力</span><strong data-f="myWeek"></strong></div>
        <div class="kv"><span class="muted" data-f="myPaceLabel">基準との比較</span><strong data-f="myPace"></strong></div>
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

      <div class="sec">
        <p class="sec-h">PC拡張とのアカウント連携（任意）</p>
        <div class="acct-box" data-f="linkOutBox">
          <div class="muted">PC版Chrome拡張のポップアップにある「引き継ぎコードをコピー」から <code>id.token</code> を貼り付けると、スマホ分も同じアカウントに自動合算されます。未設定でもこの端末での計測・表示は動きます。</div>
          <form class="link-form" data-f="linkForm">
            <input class="inp" type="password" data-f="linkInput" placeholder="id.token を貼り付け" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" />
            <div class="actions">
              <button type="submit" class="btn pri sm" data-f="btnLink">連携する</button>
            </div>
          </form>
        </div>
        <div class="acct-box" data-f="linkInBox" hidden>
          <div class="kv"><span class="muted">連携アカウント</span><strong data-f="acctName">連携済み</strong></div>
          <div class="muted">連携コード：••••••••（保存済み・表示しません）</div>
          <div class="muted" data-f="syncStatus"></div>
          <div class="actions">
            <button type="button" class="btn sm" data-f="btnSync">今すぐ同期</button>
            <button type="button" class="btn sm" data-f="btnUnlink">この端末の連携解除</button>
          </div>
        </div>
      </div>

      <div class="sec">
        <button type="button" class="opt-link" data-f="optInLink" hidden>くわしい推定を使う（同意画面を開く）</button>
        <button type="button" class="opt-link" data-f="optOutLink" hidden>同意を取り消して回数だけに戻す</button>
      </div>

      <p class="note" data-f="note">※推定値です。Safariのgemini.google.com上だけを数えます。文字数だけを数え、本文は保存も送信もしません。</p>
    </div>
  </section>
</div>`;

  const badge = root.querySelector('.badge');
  const dot = root.querySelector('.dot');
  const guideRow = root.querySelector('.guide-row');
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let shownMult = 0, multAnim = 0;
  const countMult = (el, to, label) => {
    const from = shownMult; shownMult = to;
    if (label) f('heroLabel').textContent = label;
    const render = v => { el.textContent = fmtMult(v); };
    if (reduced() || typeof requestAnimationFrame !== 'function' || Math.abs(to - from) < 0.05) { render(to); return; }
    cancelAnimationFrame(multAnim);
    const t0 = performance.now();
    const step = t => {
      const pr = Math.min(1, (t - t0) / 600);
      render(from + (to - from) * (1 - Math.pow(1 - pr, 4)));
      if (pr < 1) multAnim = requestAnimationFrame(step);
    };
    multAnim = requestAnimationFrame(step);
  };
  /* 導線ピル: 閾値 ×5（深い思考・上位モデル×思考で超える水準。content.js と共通）。
     1セッション最大3回、閉じたら再表示なし。自動切替はしない。 */
  const GUIDE_MULT = 5, GUIDE_MAX = 3;
  let guideShown = 0, guideDismissed = false, guideActive = false, guideNote = '';
  const updateGuide = mult => {
    const heavy = mult >= GUIDE_MULT;
    if (heavy && !guideActive && !guideDismissed && guideShown < GUIDE_MAX) guideShown++;
    guideActive = heavy;
    guideRow.hidden = !(heavy && !guideDismissed && guideShown > 0 && guideShown <= GUIDE_MAX);
  };
  const drawWeekBars = values => {
    const wrap = f('weekBars');
    if (!wrap || typeof wrap.replaceChildren !== 'function') return;
    const max = Math.max(...values, 0);
    const days = ['日','月','火','水','木','金','土'];
    wrap.replaceChildren(...values.map((v, i) => {
      const d = new Date(); d.setDate(d.getDate() - (6 - i));
      const col = document.createElement('div'); col.className = 'wb';
      const bar = document.createElement('i');
      bar.style.height = (max > 0 ? Math.max(3, Math.round(v / max * 30)) : 3) + 'px';
      if (v === max && max > 0) bar.className = 'max';
      const lab = document.createElement('span'); lab.textContent = days[d.getDay()];
      col.append(bar, lab);
      return col;
    }));
  };
  const drawResource = tWh => {
    const el = f('resource');
    if (!el || typeof el.append !== 'function') return;
    const water = GM.waterFromWh(tWh), co2 = GM.co2FromWh(tWh);
    el.innerHTML = '';
    const span = document.createElement('span');
    span.textContent = `冷却水 約${water < 1 ? water.toFixed(2) : water.toFixed(1)} mL ・ CO2 約${co2 < 1 ? co2.toFixed(2) : co2.toFixed(1)} g `;
    const src = document.createElement('span');
    src.className = 'src';
    src.textContent = '（0.24Whあたり水0.26mL・CO2 0.03g、Elsworth et al. 2025）';
    el.append(span, src);
  };
  const chev = root.querySelector('.chev');
  const panel = root.querySelector('#gm-panel');
  const closeBtn = root.querySelector('.close');
  const f = k => root.querySelector(`[data-f="${k}"]`);

  let o = readAll();
  let open = false;
  let showConsent = false;
  let okMsg = '';
  let okTimer = 0;
  let unlinkArmAt = 0;
  let lastMode = { model: 'unk', think: 'unk' };

  const flashOk = msg => {
    okMsg = msg;
    clearTimeout(okTimer);
    okTimer = setTimeout(() => { okMsg = ''; draw(); }, 4000);
    draw();
  };

  const setOpen = next => {
    const was = open;
    open = !!next;
    if (!open) showConsent = false;
    badge.setAttribute('aria-expanded', String(open));
    chev.textContent = open ? '▴' : '▾';
    if (open) {
      panel.hidden = false;
      panel.classList.remove('closing');
      panel.classList.add('opening');
      setTimeout(() => panel.classList.remove('opening'), 300);
      if (o.me) refresh(false).catch(() => {});
    } else if (was && !panel.hidden) {
      panel.classList.add('closing');
      setTimeout(() => { panel.hidden = true; panel.classList.remove('closing'); }, reduced() ? 0 : 200);
    } else {
      panel.hidden = true;
    }
  };
  f('guideBtn').addEventListener('click', () => {
    let target = null;
    for (const el of document.querySelectorAll('button, [role="button"]')) {
      if (el.closest && el.closest('#gemini-power-meter')) continue;
      const t = el.textContent && el.textContent.trim();
      if (!t || t.length > 30) continue;
      const r = el.getBoundingClientRect && el.getBoundingClientRect();
      if (r && (r.top < 0 || r.top > 240)) continue;
      if (GM_DETECT.parseModelAndThink(t, '').model !== 'unk') { target = el; break; }
    }
    if (target) { target.click(); guideDismissed = true; guideRow.hidden = true; }
    else {
      guideNote = '画面上部のモデル名をタップすると、軽いモードに切り替えられます。';
      setOpen(true);
      draw();
    }
  });
  f('guideX').addEventListener('click', () => { guideDismissed = true; guideRow.hidden = true; });

  badge.addEventListener('click', () => setOpen(!open));
  closeBtn.addEventListener('click', () => { setOpen(false); badge.focus(); });

  f('btnOptIn').addEventListener('click', async () => {
    showConsent = false;
    try {
      await setConsent(true);
      ensureWatcher();
      flashOk('くわしい推定を有効にしました。');
    } catch (e) {
      await lock(() => db.set({ error: e.message }));
    }
  });

  f('btnKeepV1').addEventListener('click', async () => {
    showConsent = false;
    await dismissConsent();
    ensureWatcher();
    draw();
  });

  f('optInLink').addEventListener('click', () => {
    showConsent = true;
    draw();
    panel.scrollTop = 0;
    f('btnOptIn').focus();
  });

  f('optOutLink').addEventListener('click', async () => {
    await setConsent(false);
    stop?.stopOutputWatchers?.();
    flashOk('回数のみの記録に戻しました。');
  });

  f('btnPlus').addEventListener('click', async () => {
    const cur = db.get(['cv', 'cvPrompted', 'state2', 'v1Fallback']);
    if (!consentDecided(cur)) { setOpen(true); return; }
    if (GM.e1Enabled(cur) && !cur.v1Fallback) {
      await handleAsk2({ how: 'manual', f: { manual: true } });
    } else {
      await addV1(1, 'manual');
      await flushV1();
    }
    pulse();
  });

  f('linkForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = f('btnLink');
    const inp = f('linkInput');
    btn.disabled = true;
    btn.textContent = '確認中…';
    try {
      await linkAccount(inp.value);
      inp.value = '';
      flashOk('PCアカウントと連携しました。');
    } catch (err) {
      await lock(() => db.set({ error: err.message }));
    } finally {
      btn.disabled = false;
      btn.textContent = '連携する';
    }
  });

  f('btnSync').addEventListener('click', async () => {
    const btn = f('btnSync');
    btn.disabled = true;
    btn.textContent = '同期中…';
    try {
      await refresh(true);
      if (!db.get('error').error) flashOk('サーバーと同期しました。');
    } finally {
      btn.disabled = false;
      btn.textContent = '今すぐ同期';
    }
  });

  f('btnUnlink').addEventListener('click', async () => {
    const btn = f('btnUnlink');
    if (Date.now() - unlinkArmAt > 5000) {
      unlinkArmAt = Date.now();
      btn.textContent = 'もう一度押すと解除（PCデータは残ります）';
      return;
    }
    unlinkArmAt = 0;
    btn.textContent = 'この端末の連携解除';
    await unlinkLocalAccount();
    flashOk('この端末の連携を解除しました。');
  });

  document.addEventListener('pointerdown', e => {
    if (open && !e.composedPath().includes(host)) setOpen(false);
  }, true);

  document.addEventListener('keydown', e => {
    if (open && e.key === 'Escape') {
      const inMeter = document.activeElement === host || !!root.activeElement;
      setOpen(false);
      if (inMeter) badge.focus();
    }
  }, true);

  const fmtPctDiff = r => r > 0 ? `−${r}%` : r === 0 ? '±0%' : `+${-r}%`;

  function updateCurrentMode() {
    if (!GM.e1Enabled(o) || o.v1Fallback) return;
    lastMode = GM_DETECT.readModelAndThink(document);
  }

  function drawCommonStatus() {
    f('errBox').hidden = !o.error;
    f('errBox').textContent = o.error || '';
    f('okBox').hidden = !okMsg;
    f('okBox').textContent = okMsg;

    const linked = !!o.me;
    f('linkOutBox').hidden = linked;
    f('linkInBox').hidden = !linked;
    if (linked) {
      const name = o.state2?.me?.name || o.state?.name || '連携済み';
      f('acctName').textContent = name;
      const pend = GM.pendingCount(o);
      const parts = [];
      if (o.v1Fallback) parts.push('サーバーv1互換モード（回数のみ送信）');
      if (pend > 0) parts.push(`未送信 ${pend}回（自動再送待ち）`);
      else if (o.synced) parts.push('最終同期 ' + new Date(o.synced).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }));
      else parts.push('同期待ち');
      f('syncStatus').textContent = parts.join('・');
    }
  }

  function drawE1() {
    updateCurrentMode();
    const td = GM.todayE1(o);
    const wk = GM.weekE1(o);
    const tWh = td.w / 1000;
    const h = homeOf(tWh, o.rate);
    const s2 = o.me && o.state2 && o.state2.srv === 'v2' ? o.state2 : null;
    const me2 = s2?.me || null;
    const tierInfo = me2 && me2.status === 'ready' && me2.r != null ? GM.tierFromR(me2.r) : { tier: '-', label: '計測中' };

    const modeKnown = lastMode.model !== 'unk' || lastMode.think !== 'unk';
    const modeEst = modeKnown ? GE.estimate({ model: lastMode.model, think: lastMode.think }) : null;
    const modeMult = modeEst ? multFromMwh(modeEst.w) : 0;
    const avgMult = td.c > 0 ? multFromMwh(td.w / td.c) : 0;
    const badgeMult = modeKnown ? modeMult : avgMult;

    dot.dataset.t = tierInfo.tier;
    f('bMult').textContent = fmtMult(badgeMult);
    f('bSub').textContent = `今日 ${td.c}回`;
    updateGuide(modeKnown ? modeMult : 0);
    countMult(f('heroMult'), badgeMult,
      modeKnown ? `今のモード（${modeLabel(lastMode)}）の標準比` : avgMult > 0 ? '今日の1回あたり平均（標準比）' : '標準の質問 = ×1.0');
    f('guideNote').hidden = !guideNote;
    f('guideNote').textContent = guideNote;

    showConsent = false;
    f('consentBox').hidden = true;
    f('optInLink').hidden = true;
    f('optOutLink').hidden = false;

    f('tWh').textContent = td.w > 0 ? '約' + GE.sig2(td.w) : '0';
    f('tCnt').textContent = `今日 ${td.c}回`;
    const hasRange = td.c > 0 && (td.lo > 0 || td.hi > 0);
    f('tRange').hidden = !hasRange;
    f('tRange').textContent = hasRange ? `推定の幅 ${GE.sig2(td.lo)}〜${GE.sig2(td.hi)} Wh（この端末計測分）` : '';

    const showAvgSub = modeKnown && avgMult > 0;
    f('avgMultNote').hidden = !showAvgSub;
    f('avgMultNote').textContent = showAvgSub ? `今日の1回あたり平均: 標準の約 ${fmtMult(avgMult)}（基準 0.24 Wh/回）` : '';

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
    drawWeekBars(Array.from({ length: 7 }, (_, i) => ((o.ed || {})[GM.jstDay(6 - i)]?.w || 0) / 1000));

    f('weekTitle').textContent = '今週の自分（直近7日）';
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
      } else {
        const left = me2.base?.left ?? 14;
        f('myPace').textContent = `基準づくり中（あと${left}日）`;
        f('myPaceNote').textContent = `いまは基準をつくっている期間です（あと${left}日）。いつも通り使ってください`;
        tierEl.textContent = '基準づくり中';
        f('tierNote').textContent = '';
      }
    } else {
      f('myPace').textContent = o.me ? '同期中' : 'ローカル計測中';
      f('myPaceNote').textContent = o.me
        ? 'サーバーから基準データを読み込み中です'
        : 'PC拡張の引き継ぎコードを入れると、PC分と合算して基準比を見られます';
      tierEl.textContent = '計測中';
      f('tierNote').textContent = '';
    }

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

    f('note').textContent = '※推定値です。Safariのgemini.google.com上だけを数えます。文字数だけを数え、本文は保存も送信もしません。';
  }

  function drawV1() {
    const n = GM.today(o);
    const tWh = n * GM.wh;
    const h = homeOf(tWh, o.rate);
    const local = GM.localCounts(o);
    const sRank = o.me && o.state && Array.isArray(o.state.rank) ? o.state.rank.find(x => x.me) : null;
    const myW = sRank ? sRank.w + (o.pending || 0) : local.w;
    const myM = sRank ? sRank.m + (o.pending || 0) : local.m;
    const pace = GM.pace(myW, myM, GM.obsDays(o));

    dot.dataset.t = pace.tier;
    f('bMult').textContent = !o.cvPrompted && !GM.optedIn(o) ? '×—' : '×1.0';
    f('bSub').textContent = !o.cvPrompted && !GM.optedIn(o) ? 'タップして開始' : `今日 ${n}回`;
    updateGuide(0);
    countMult(f('heroMult'), 1, '回数のみで推定中（1回 = 標準 ×1.0）');
    f('guideNote').hidden = true;

    const showConsentPrompt = !GM.optedIn(o) && (!o.cvPrompted || showConsent);
    f('consentBox').hidden = !showConsentPrompt;
    f('optInLink').hidden = GM.optedIn(o) || showConsentPrompt;
    f('optOutLink').hidden = true;

    f('tWh').textContent = GM.fmt(tWh);
    f('tCnt').textContent = `今日 ${n}回`;
    f('tRange').hidden = true;
    f('avgMultNote').hidden = true;
    f('tHeavy').hidden = true;
    f('modelWarn').hidden = true;
    f('modelUnkNote').hidden = true;
    f('teamGoalSec').hidden = true;

    f('hy').textContent = h.yen;
    f('ha').textContent = h.aircon;
    f('hp').textContent = h.phone;
    f('hl').textContent = h.led;
    drawResource(tWh);
    drawWeekBars(Array.from({ length: 7 }, (_, i) => ((o.days || {})[GM.day(6 - i)] || 0) * GM.wh));

    f('weekTitle').textContent = '今週の自分（直近7日）';
    f('myWeek').textContent = `${myW}回（${GM.fmt(myW * GM.wh)} Wh・推定）`;
    f('myPaceLabel').textContent = '先週比の目安';
    f('myPace').textContent = GM.paceText(pace);
    f('myPaceNote').textContent = pace.ready
      ? `前の23日平均：週 ${GM.fmt(pace.base, 1)}回との比較`
      : '前の記録がもう少し貯まると表示されます';

    const tierEl = f('tier');
    tierEl.dataset.t = pace.tier;
    tierEl.textContent = pace.ready ? `ティア ${pace.tier}（${pace.label}）` : '計測中';
    f('tierNote').textContent = pace.ready ? '自分の過去ペース比' : `週${GM.MIN_WEEK}回未満または記録蓄積中`;

    f('note').textContent = '※推定値です。Safariのgemini.google.com上だけを数えます。未同意のため文字数は数えず回数のみで推定しています。';
  }

  function draw() {
    drawCommonStatus();
    if (GM.e1Enabled(o) && !o.v1Fallback) {
      drawE1();
    } else {
      drawV1();
    }
  }

  function pulse() {
    badge.classList.add('up');
    setTimeout(() => badge.classList.remove('up'), 240);
  }

  listeners.add(next => {
    o = next;
    if (!(GM.e1Enabled(o) && !o.v1Fallback)) stop?.stopOutputWatchers?.();
    draw();
  });

  // 同一オリジンの他タブとの同期
  window.addEventListener('storage', e => {
    if (e.key === STORAGE_KEY) {
      o = readAll();
      if (!(GM.e1Enabled(o) && !o.v1Fallback)) stop?.stopOutputWatchers?.();
      draw();
    }
  });

  let modeThrottle = 0;
  let stop = null;
  function ensureWatcher() {
    if (stop || !secureLoaded || !consentDecided(o)) return;
    stop = startWatcher();
  }
  function startWatcher() {
    return watchGemini(
    how => {
      addV1(1, how).then(() => flushV1());
      pulse();
    },
    {
      isOptedIn: () => GM.e1Enabled(o) && !o.v1Fallback,
      onAsk2: (eid, how, feat) => {
        handleAsk2({ eid, how, f: feat });
        pulse();
      },
      onDone2: (eid, feat) => {
        handleDone2({ eid, f: feat });
      },
      onDomChange: () => {
        if (!GM.e1Enabled(o) || o.v1Fallback) return;
        const nowMs = Date.now();
        if (nowMs - modeThrottle < 500) return;
        modeThrottle = nowMs;
        const mt = GM_DETECT.readModelAndThink(document);
        if (mt.model !== lastMode.model || mt.think !== lastMode.think) {
          lastMode = mt;
          draw();
        }
      }
    }
    );
  }

  // オンライン復帰・タブ切替・定期再送
  window.addEventListener('online', () => {
    const cur = db.get(['me', 'cv', 'state2', 'v1Fallback']);
    if (!cur.me) return;
    if (GM.e1Enabled(cur) && !cur.v1Fallback) flush2(true);
    else flushV1();
  });

  document.addEventListener('visibilitychange', () => {
    const cur = db.get(['me', 'cv', 'state2', 'v1Fallback', 'synced', 'out', 'acc', 'pending']);
    if (!cur.me) return;
    if (document.visibilityState === 'hidden') {
      if (GM.e1Enabled(cur) && !cur.v1Fallback) {
        if (cur.out || Object.keys(cur.acc || {}).length > 0) flush2(true);
      } else if (cur.pending > 0) {
        flushV1();
      }
    } else if (document.visibilityState === 'visible') {
      if (GM.pendingCount(cur) > 0 || !cur.synced || Date.now() - cur.synced > 60000) {
        refresh(false);
      }
    }
  });

  setInterval(async () => {
    await expireEv();
    draw();
    const cur = db.get(['me', 'cv', 'state2', 'v1Fallback']);
    if (!cur.me) return;
    if (GM.e1Enabled(cur) && !cur.v1Fallback) await flush2(false);
    else await flushV1();
  }, 60000);

  // 初期描画 & 初回セットアップ自動展開 & 起動時同期
  // GM 保存領域の読み込み（と旧 localStorage からの移行）が終わるまでは
  // バッジ表示のみで、検知・記録・送信は開始しない。
  draw();
  document.documentElement.append(host);

  loadSecure().then(() => {
    o = readAll();
    draw();
    ensureWatcher();
    if (!o.cvPrompted && !GM.optedIn(o)) {
      setTimeout(() => {
        if (!consentDecided(db.get(['cv', 'cvPrompted']))) setOpen(true);
      }, 400);
    }
    return expireEv();
  }).then(() => {
    const cur = db.get(['me']);
    if (cur.me) refresh(false);
  });
})(typeof GM !== 'undefined' ? GM : null);
