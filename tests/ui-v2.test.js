'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const GE = require('../extension/estimator.js');
const GM = require('../extension/common.js');
const { GM_DETECT, watchGemini } = require('../extension/detect.js');
const { homeOf, phoneWords, homeRange } = require('../extension/home.js');

describe('UI再設計v2 (design-uiux-v2)', () => {
  it('parseModelAndThink: 表示名labelとviaを残す', () => {
    assert.deepEqual(GM_DETECT.parseModelAndThink('Neon 高', ''),
      { model: 'pro', think: 'high', label: 'Neon 高', via: 'level' });
    assert.deepEqual(GM_DETECT.parseModelAndThink('Pro', 'Deep Think'),
      { model: 'pro', think: 'high', label: 'Pro', via: 'tool' });
    assert.deepEqual(GM_DETECT.parseModelAndThink('  Neon   高  ', '').label, 'Neon 高');
    assert.equal(GM_DETECT.parseModelAndThink('あ'.repeat(30), '').label.length, 20);
    assert.equal(GM_DETECT.parseModelAndThink('Flash 思考モード', '').via, 'keyword');
    assert.equal(GM_DETECT.parseModelAndThink('Carbon', '').via, 'default');
    // GM_DETECT.readModelAndThink(doc) が呼べる（content.js TypeErrorバグ修正）
    const doc = {
      querySelector: sel => (sel.includes('bard-mode') ? { textContent: 'Neon 高' } : null),
      querySelectorAll: () => []
    };
    assert.deepEqual(GM_DETECT.readModelAndThink(doc),
      { model: 'pro', think: 'high', label: 'Neon 高', via: 'level' });
  });

  it('phoneWords境界値とhomeRange', () => {
    assert.equal(phoneWords(0), '1割未満');
    assert.equal(phoneWords(0.099), '1割未満');
    assert.equal(phoneWords(0.1), '4分の1ほど');
    assert.equal(phoneWords(0.349), '4分の1ほど');
    assert.equal(phoneWords(0.35), '半分ほど');
    assert.equal(phoneWords(0.649), '半分ほど');
    assert.equal(phoneWords(0.65), '1回分ほど');
    assert.equal(phoneWords(1.299), '1回分ほど');
    assert.equal(phoneWords(1.3), '約1回分');
    assert.equal(phoneWords(2.7), '約3回分');
    const r = homeRange(0.96, 40);
    assert.equal(r.wide, true);
    assert.equal(r.phoneLo, '1割未満');
    assert.equal(r.phoneHi, '約3回分');
    assert.equal(homeRange(7, 8).wide, false);
    assert.equal(homeRange(7, 8).phone, '半分ほど');
    assert.equal(homeOf(7.3).yen, '0.23円'); // homeOfは残す
  });

  it('weekE1: 手動記録だけの週は modelUnkRate 0', () => {
    const today = GM.jstDay(0);
    const manualOnly = { ed: { [today]: { c: 3, w: 720, lo: 78, hi: 60000, h: 0, man: 3, qm: [3, 3, 3, 3] } } };
    const wk = GM.weekE1(manualOnly);
    assert.equal(wk.modelUnk, 0);
    assert.equal(wk.modelUnkRate, 0);
    const mixed = { ed: { [today]: { c: 3, w: 720, lo: 78, hi: 60000, h: 0, man: 1, qm: [2, 0, 0, 0] } } };
    assert.equal(GM.weekE1(mixed).modelUnk, 1);
  });

  it('featにlabelが入らず、同意取消でonGenEndが必ず呼ばれる', () => {
    const intervals = new Map();
    let nextIv = 1, userQueries = 0, optedIn = true, moCallback = null;
    const fakeEditor = { textContent: '質問です', closest: s => (s === '.ql-editor' ? fakeEditor : null) };
    const orig = {
      document: globalThis.document, location: globalThis.location,
      addEventListener: globalThis.addEventListener, removeEventListener: globalThis.removeEventListener,
      MutationObserver: globalThis.MutationObserver,
      setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval, GE: globalThis.GE
    };
    const listeners = {};
    try {
      globalThis.GE = GE;
      globalThis.location = { pathname: '/app/abc123' };
      globalThis.document = {
        documentElement: {},
        querySelector: sel => sel.includes('.ql-editor') ? fakeEditor
          : sel.includes('bard-mode') ? { textContent: 'Neon 高' } : null,
        querySelectorAll: sel => sel === 'user-query' ? new Array(userQueries) : []
      };
      globalThis.addEventListener = (t, fn) => { listeners[t] = fn; };
      globalThis.removeEventListener = () => {};
      globalThis.MutationObserver = class { constructor(cb) { moCallback = cb; } observe() {} disconnect() {} };
      globalThis.setInterval = fn => { const id = nextIv++; intervals.set(id, fn); return id; };
      globalThis.clearInterval = id => { intervals.delete(id); };

      const asks = [], starts = [], ends = [], dones = [];
      const stop = watchGemini(() => {}, {
        isOptedIn: () => optedIn,
        onAsk2: (eid, how, f) => asks.push({ eid, how, f }),
        onDone2: (eid, f) => dones.push({ eid, f }),
        onGenStart: (eid, mode) => starts.push({ eid, mode }),
        onGenEnd: (eid, info) => ends.push({ eid, info })
      });
      listeners.keydown({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13, target: fakeEditor });
      userQueries = 1;
      moCallback();
      assert.equal(asks.length, 1);
      assert.equal(asks[0].f.model, 'pro');
      assert.equal(asks[0].f.think, 'high');
      assert.equal('label' in asks[0].f, false, 'featにlabelを入れない');
      assert.equal('via' in asks[0].f, false);
      assert.equal(starts.length, 1);
      assert.equal('label' in starts[0].mode, false);

      optedIn = false;
      const [fn] = intervals.values();
      fn();
      assert.equal(dones.length, 0);
      assert.deepEqual(ends, [{ eid: asks[0].eid, info: { partial: true } }]);
      stop();
    } finally {
      Object.assign(globalThis, orig);
    }
  });

  it('content.js: e1でdrawE1が例外なく描画され、文言がv2仕様になる', async () => {
    const contentCode = fs.readFileSync(path.resolve(__dirname, '../extension/content.js'), 'utf8');
    const today = GM.jstDay(0);
    const store = {
      cv: 1, show: true,
      ed: { [today]: { c: 2, w: 7300, lo: 960, hi: 40000, h: 0, man: 0, qm: [0, 0, 0, 0] } }
    };
    const makeEl = name => {
      const listeners = {};
      return {
        name, hidden: false, textContent: '', innerHTML: '', scrollTop: 0,
        style: {}, dataset: {},
        classList: { add() {}, remove() {} },
        setAttribute() {}, focus() {},
        addEventListener(t, fn) { listeners[t] = fn; },
        click() { listeners.click?.(); }
      };
    };
    const nodes = new Map();
    const getNode = sel => {
      if (!nodes.has(sel)) nodes.set(sel, makeEl(sel));
      return nodes.get(sel);
    };
    const shadowRoot = { innerHTML: '', activeElement: null, querySelector: getNode };
    const hostEl = { id: '', style: { cssText: '', display: '' }, attachShadow: () => shadowRoot };
    const stopFn = () => {};
    stopFn.stopOutputWatchers = () => {};
    let watchOpts = null;
    const sandbox = {
      window: {},
      GM, GE, GM_DETECT, homeOf, phoneWords, homeRange,
      watchGemini: (onAsk, opts) => { watchOpts = opts; return stopFn; },
      document: {
        activeElement: null, hidden: false,
        getElementById: () => null,
        createElement: () => hostEl,
        querySelector: sel => (sel.includes('bard-mode') ? { textContent: 'Neon 高' } : null),
        querySelectorAll: () => [],
        documentElement: { append() {} },
        addEventListener() {}, removeEventListener() {}
      },
      chrome: {
        storage: {
          local: { async get() { return structuredClone(store); } },
          onChanged: { addListener() {} }
        },
        runtime: { id: 'test-ext', async sendMessage() { return {}; } }
      },
      setInterval: () => 1, clearInterval: () => {},
      setTimeout: () => 1, clearTimeout: () => {},
      Date, Math, Number, String, Array, Object, Error, Boolean, Promise, Set, Map
    };
    vm.createContext(sandbox);
    vm.runInContext(contentCode, sandbox, { filename: 'content.js' });
    await new Promise(r => setImmediate(r));

    assert.equal(getNode('.b-mult').textContent, '軽い質問の23倍');
    assert.equal(getNode('.b-sub').textContent, '今日 約7.3 Wh・2回');
    assert.equal(getNode('[data-f="heroHead"]').textContent, 'Neon 高 は 軽い質問の約23倍');
    assert.equal(getNode('[data-f="modelWarn"]').hidden, true);
    assert.equal(getNode('[data-f="hp"]').textContent, 'およそ半分ほど');
    assert.match(getNode('[data-f="hpSub"]').textContent, /幅が大きい推定です/);
    assert.match(getNode('[data-f="hpSub"]').textContent, /1割未満/);
    assert.match(getNode('[data-f="hpSub"]').textContent, /約3回分/);
    assert.equal(getNode('[data-f="hy"]').textContent, '約0.23円');
    assert.equal(getNode('[data-f="hySub"]').textContent, '（0.03〜1.2円）');
    assert.match(getNode('[data-f="avgMult"]').textContent, /軽い質問の15倍/);
    assert.match(getNode('[data-f="ha"]').textContent, /エアコン/);

    const { multWords, modeLabel } = sandbox.window.__gemMeter;
    assert.equal(multWords(1.49), '軽い質問なみ');
    assert.equal(multWords(1.5), '軽い質問の1.5倍');
    assert.equal(multWords(3.24), '軽い質問の3.2倍');
    assert.equal(multWords(22.6), '軽い質問の23倍');
    assert.equal(multWords(15.14, true), '今日の平均 15倍');
    assert.equal(multWords(3.24, true), '今日の平均 3.2倍');
    assert.equal(modeLabel(GM_DETECT.parseModelAndThink('Neon 高', '')), 'Neon 高');
    assert.equal(modeLabel({ model: 'pro', think: 'high', label: '', via: 'level' }), '思考レベル 高');
    assert.ok(!modeLabel(GM_DETECT.parseModelAndThink('Neon 高', '')).includes('Deep Think'));
    assert.equal(modeLabel({ model: 'pro', think: 'high', label: 'Pro', via: 'tool' }), 'Pro・Deep Think');
    assert.equal(typeof watchOpts.onGenStart, 'function');
    assert.equal(typeof watchOpts.onGenTick, 'function');
    assert.equal(typeof watchOpts.onGenEnd, 'function');
    // 生成開始→終了で例外が出ない
    watchOpts.onGenStart('e-test', { model: 'pro', think: 'high' });
    watchOpts.onGenTick('e-test', { ja: 100, other: 0 });
    watchOpts.onGenEnd('e-test', { partial: false });
  });

  it('background.js: done2でlastDoneを保存する', async () => {
    let store = { cv: 1 };
    globalThis.chrome = {
      storage: {
        local: {
          async get(keys) {
            if (Array.isArray(keys)) {
              const res = {};
              for (const k of keys) if (k in store) res[k] = structuredClone(store[k]);
              return res;
            }
            return structuredClone(store);
          },
          async set(obj) { for (const [k, v] of Object.entries(obj)) store[k] = structuredClone(v); },
          async remove(keys) { for (const k of (Array.isArray(keys) ? keys : [keys])) delete store[k]; }
        }
      },
      action: { async setBadgeBackgroundColor() {}, async setBadgeText() {} },
      alarms: { async get() { return null; }, async create() {}, onAlarm: { addListener() {} } },
      runtime: {
        getManifest: () => ({ version: '2.4.0' }),
        getURL: p => 'chrome-extension://testid/' + (p || ''),
        onMessage: { addListener() {} }, onStartup: { addListener() {} }, onInstalled: { addListener() {} }
      },
      tabs: { async query() { return []; } },
      scripting: { async executeScript() {} }
    };
    globalThis.GM = GM;
    globalThis.GE = GE;
    const bgPath = path.resolve(__dirname, '../extension/background.js');
    delete require.cache[bgPath];
    const bg = require(bgPath);
    await bg.handleAsk2({
      k: 'ask2', eid: 'e-last', how: 'send',
      f: { model: 'flash', think: 'off', inChars: { ja: 60, other: 0 }, files: 0 }
    });
    await bg.handleDone2({
      k: 'done2', eid: 'e-last',
      f: { outChars: { ja: 500, other: 0 }, images: 0, videos: 0, partial: true }
    });
    assert.equal(store.lastDone.eid, 'e-last');
    assert.equal(store.lastDone.w, 241);
    assert.equal(store.lastDone.partial, true);
    assert.equal(typeof store.lastDone.t, 'number');
  });
});
