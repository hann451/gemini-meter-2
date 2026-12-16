'use strict';
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

function createHarness() {
  let store = {};
  let badgeText = '';
  const alarms = new Map();
  let fetchHandler = async () => ({ ok: {} });

  const storageLocal = {
    async get(keys) {
      if (keys == null) return structuredClone(store);
      if (typeof keys === 'string') return { [keys]: structuredClone(store[keys]) };
      if (Array.isArray(keys)) {
        const res = {};
        for (const k of keys) if (k in store) res[k] = structuredClone(store[k]);
        return res;
      }
      return structuredClone(store);
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) store[k] = structuredClone(v);
    },
    async remove(keys) {
      for (const k of (Array.isArray(keys) ? keys : [keys])) delete store[k];
    }
  };

  globalThis.chrome = {
    storage: { local: storageLocal },
    action: {
      async setBadgeBackgroundColor() {},
      async setBadgeText({ text }) { badgeText = text; }
    },
    alarms: {
      async get(name) { return alarms.get(name) || null; },
      async create(name, info) { alarms.set(name, info); },
      onAlarm: { addListener() {} }
    },
    runtime: {
      getManifest() { return { version: '2.4.0' }; },
      getURL(p) { return 'chrome-extension://testid/' + (p || ''); },
      onMessage: { addListener() {} },
      onStartup: { addListener() {} },
      onInstalled: { addListener() {} }
    },
    tabs: { async query() { return []; } },
    scripting: { async executeScript() {} }
  };

  globalThis.GM = require('../extension/common.js');
  globalThis.GE = require('../extension/estimator.js');
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    const resp = await fetchHandler(body.f, body.a);
    return { async json() { return resp; } };
  };

  const bgPath = path.resolve(__dirname, '../extension/background.js');
  delete require.cache[bgPath];
  const bg = require(bgPath);

  return {
    bg,
    getStore: () => structuredClone(store),
    setStore: async obj => { store = structuredClone(obj); },
    getBadge: () => badgeText,
    setFetch: fn => { fetchHandler = fn; }
  };
}

describe('background.js (仕様 3章・X-4)', () => {
  let h;
  beforeEach(() => { h = createHarness(); });

  it('X-4(a): 送信失敗しても out の bid が変わらず、バックオフが伸びる', async () => {
    await h.setStore({
      cv: 1,
      me: { id: '11111111-1111-4111-8111-111111111111', token: 'tok' }
    });
    const calls = [];
    h.setFetch(async (fn, args) => {
      calls.push({ fn, args });
      throw new Error('network down');
    });

    await h.bg.handleAsk2({
      k: 'ask2', eid: 'e1', how: 'send',
      f: { model: 'flash', think: 'off', inChars: { ja: 60, other: 0 }, files: 0 }
    });
    await h.bg.handleDone2({
      k: 'done2', eid: 'e1',
      f: { outChars: { ja: 500, other: 0 }, images: 0, videos: 0, partial: false }
    });

    await h.bg.flush2(true);
    const s1 = h.getStore();
    assert.ok(s1.out, 'out が残っていること');
    const bid1 = s1.out.bid;
    assert.match(bid1, /^[0-9a-f-]{36}$/);
    assert.equal(s1.out.days[0].w, 241);
    assert.equal(s1.backoff.tries, 1);

    await h.bg.flush2(true);
    const s2 = h.getStore();
    assert.equal(s2.out.bid, bid1, '再送でも bid が変わらないこと');
    assert.equal(s2.backoff.tries, 2);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].args[2].bid, calls[1].args[2].bid);
  });

  it('X-4(b): 重複応答 (dup:true) で二重に引かれず out が消える', async () => {
    await h.setStore({
      cv: 1,
      me: { id: '11111111-1111-4111-8111-111111111111', token: 'tok' }
    });
    h.setFetch(async (fn, args) => {
      assert.equal(fn, 'record2');
      return { ok: { srv: 'v2', fv: 'e1', cfg: { e1: true }, ack: args[2].bid, dup: true, me: { name: 'A', days: [], base: { st: 'building', left: 14 }, r: null, status: 'building' }, board: { status: 'few', rows: null }, team: null } };
    });

    await h.bg.handleAsk2({ k: 'ask2', eid: 'e1', how: 'send', f: { model: 'flash', think: 'off', inChars: { ja: 60, other: 0 }, files: 0 } });
    await h.bg.handleDone2({ k: 'done2', eid: 'e1', f: { outChars: { ja: 500, other: 0 }, images: 0, videos: 0 } });
    await h.bg.flush2(true);

    const s = h.getStore();
    assert.equal(s.out, null);
    assert.deepEqual(s.acc, {});
    assert.equal(s.state2.dup, true);
  });

  it('X-4(c): done2 が来なくても10分で F4 (出力不明) として確定し送信できる', async () => {
    await h.setStore({
      cv: 1,
      me: { id: '11111111-1111-4111-8111-111111111111', token: 'tok' }
    });
    await h.bg.handleAsk2({
      k: 'ask2', eid: 'stuck1', how: 'send',
      f: { model: 'flash', think: 'off', inChars: { ja: 60, other: 0 }, files: 0 }
    });
    const before = h.getStore();
    assert.ok(before.ev.stuck1, 'ev に未確定事象が残っている');

    // 10分経過をシミュレート
    await h.bg.expireEv(Date.now() + h.bg.EV_EXPIRE_MS + 1000);
    const after = h.getStore();
    assert.equal(after.ev.stuck1, undefined, 'ev が確定削除されている');

    const dayKey = globalThis.GM.jstDay(0);
    assert.equal(after.ed[dayKey].c, 1);
    assert.equal(after.ed[dayKey].w, 241);
    assert.deepEqual(after.ed[dayKey].qm, [0, 0, 0, 1], 'OUT 不明フラグのみ立つ');

    const sealed = await h.bg.seal(true);
    assert.equal(sealed, true);
  });

  it('done2 の負の差分（短い回答）および partial:true (OUT不明維持) が正しく反映される', async () => {
    await h.setStore({
      cv: 1,
      me: { id: '11111111-1111-4111-8111-111111111111', token: 'tok' }
    });
    await h.bg.handleAsk2({
      k: 'ask2', eid: 'short1', how: 'send',
      f: { model: 'flash', think: 'off', inChars: { ja: 60, other: 0 }, files: 0 }
    });
    // 暫定は outDef=500 → w=241。確定は outChars={ja:10,other:0} → w=45, partial:true → qm[3]=1
    await h.bg.handleDone2({
      k: 'done2', eid: 'short1',
      f: { outChars: { ja: 10, other: 0 }, images: 0, videos: 0, partial: true }
    });
    const d = globalThis.GM.jstDay(0);
    const s = h.getStore();
    assert.equal(s.ed[d].w, 45);
    assert.equal(s.acc[d].w, 45);
    assert.deepEqual(s.ed[d].qm, [0, 0, 0, 1]);
  });

  it('X-4(d): record2 が無い旧サーバー (v1) で acc/out 回数を pending に移し v1 record に戻る', async () => {
    await h.setStore({
      cv: 1,
      me: { id: '11111111-1111-4111-8111-111111111111', token: 'tok' }
    });
    const called = [];
    h.setFetch(async fn => {
      called.push(fn);
      if (fn === 'record2' || fn === 'getState2') return { error: '不正なリクエストです。' };
      if (fn === 'record') return { ok: { today: '2026-12-16', name: 'A', total: 1, days: [], rank: [{ n: 'A', w: 1, m: 1, t: 1, me: true }], limit: 500 } };
      return { ok: {} };
    });

    await h.bg.handleAsk2({ k: 'ask2', eid: 'v1a', how: 'send', f: { model: 'flash', think: 'off', inChars: { ja: 60, other: 0 } } });
    await h.bg.handleDone2({ k: 'done2', eid: 'v1a', f: { outChars: { ja: 500, other: 0 }, images: 0, videos: 0 } });
    await h.bg.handleAsk2({ k: 'ask2', eid: 'v1b', how: 'manual', f: { manual: true } });

    await h.bg.flush2(true);
    const s = h.getStore();
    assert.equal(s.v1Fallback, true);
    assert.equal(s.out, null);
    assert.deepEqual(s.acc, {});
    assert.equal(s.pending, 0, '2回分すべて v1 record で送信完了');
    assert.equal(called.filter(x => x === 'record').length, 2);
  });

  it('B-8: 同意オンで v1 pending を送り切ってから cv=1 に切り替わる', async () => {
    await h.setStore({
      cv: 0,
      pending: 2,
      me: { id: '11111111-1111-4111-8111-111111111111', token: 'tok' }
    });
    const order = [];
    h.setFetch(async fn => {
      order.push(fn);
      if (fn === 'record') return { ok: { today: '2026-12-16', name: 'A', total: 2, days: [], rank: [], limit: 500 } };
      if (fn === 'getState2') return { ok: { srv: 'v2', fv: 'e1', cfg: { e1: true }, me: { name: 'A', days: [], base: { st: 'building', left: 14 }, r: null, status: 'building' }, board: { status: 'few', rows: null }, team: null } };
      return { ok: {} };
    });

    await h.bg.run.setConsent({ on: true });
    const s = h.getStore();
    assert.equal(s.cv, 1);
    assert.equal(s.pending, 0);
    assert.deepEqual(order, ['record', 'record', 'getState2']);
  });

  it('B-5 AUTH エラー時はローカルの ed を残したまま参加解除する', async () => {
    const d = globalThis.GM.jstDay(0);
    await h.setStore({
      cv: 1,
      me: { id: '11111111-1111-4111-8111-111111111111', token: 'bad' },
      ed: { [d]: { c: 1, w: 241, lo: 90, hi: 663, h: 0, man: 0, qm: [0, 0, 0, 0] } },
      acc: { [d]: { c: 1, w: 241, h: 0, man: 0, qm: [0, 0, 0, 0], firstAt: Date.now() - 600000 } }
    });
    h.setFetch(async () => ({ error: 'AUTH' }));
    await h.bg.flush2(true);
    const s = h.getStore();
    assert.equal(s.me, undefined);
    assert.equal(s.ed[d].w, 241, 'ローカルの e1 データ ed は残る');
    assert.match(s.error, /もう一度参加/);
  });

  it('F5 backup 検出は 240mWh 固定・qm=15 になる', async () => {
    await h.setStore({ cv: 1 });
    await h.bg.handleAsk2({ k: 'ask2', eid: 'bk1', how: 'backup', f: { backup: true } });
    const d = globalThis.GM.jstDay(0);
    const s = h.getStore();
    assert.equal(s.ed[d].c, 1);
    assert.equal(s.ed[d].w, 240);
    assert.equal(s.ed[d].man, 0);
    assert.deepEqual(s.ed[d].qm, [1, 1, 1, 1]);
    assert.equal(s.ev.bk1, undefined);
  });

  it('監査1: E1_OFF 緊急停止エラー時に acc/out の回数を pending へ移し v1 record で送信する', async () => {
    const d = globalThis.GM.jstDay(0);
    await h.setStore({
      cv: 1,
      me: { id: '11111111-1111-4111-8111-111111111111', token: 'tok' },
      out: {
        bid: '22222222-2222-4222-8222-222222222222',
        fv: 'e1', cv: 1, client: '2.4.0',
        days: [{ d, c: 2, w: 482, h: 0, man: 0, qm: [0, 0, 0, 0] }]
      },
      acc: { [d]: { c: 3, w: 723, h: 0, man: 0, qm: [0, 0, 0, 0], firstAt: Date.now() } }
    });
    const called = [];
    h.setFetch(async fn => {
      called.push(fn);
      if (fn === 'record2') return { error: 'E1_OFF' };
      if (fn === 'getState2') return { ok: { srv: 'v2', fv: 'e1', cfg: { e1: false }, me: { name: 'A', days: [] } } };
      if (fn === 'record') return { ok: { today: d, name: 'A', total: 5, days: [{ d, c: 5 }], rank: [{ n: 'A', w: 5, m: 5, t: 5, me: true }], limit: 500 } };
      return { ok: {} };
    });

    await h.bg.flush2(true);
    const s = h.getStore();
    assert.equal(s.out, null);
    assert.deepEqual(s.acc, {});
    assert.equal(s.state2.cfg.e1, false);
    assert.equal(s.v1Fallback, true);
    assert.equal(s.pending, 0, 'out(2) + acc(3) = 5回がすべて v1 record で送信される');
    assert.equal(called.filter(x => x === 'record').length, 5);
  });

  it('監査2: 同意取消時に acc/out の回数を pending へ移し欠損させない', async () => {
    const d = globalThis.GM.jstDay(0);
    await h.setStore({
      cv: 1,
      pending: 1,
      me: { id: '11111111-1111-4111-8111-111111111111', token: 'tok' },
      out: {
        bid: '33333333-3333-4333-8333-333333333333',
        fv: 'e1', cv: 1, client: '2.4.0',
        days: [{ d, c: 2, w: 482, h: 0, man: 0, qm: [0, 0, 0, 0] }]
      },
      acc: { [d]: { c: 3, w: 723, h: 0, man: 0, qm: [0, 0, 0, 0], firstAt: Date.now() } },
      ev: { e1: { d, f: {}, est: { w: 241, lo: 90, hi: 663, h: 0, qm: 0 }, t: Date.now() } }
    });
    const called = [];
    h.setFetch(async fn => {
      called.push(fn);
      if (fn === 'record') return { ok: { today: d, name: 'A', total: 6, days: [{ d, c: 6 }], rank: [{ n: 'A', w: 6, m: 6, t: 6, me: true }], limit: 500 } };
      return { ok: {} };
    });

    await h.bg.run.setConsent({ on: false });
    const s = h.getStore();
    assert.equal(s.cv, 0);
    assert.equal(s.out, null);
    assert.deepEqual(s.acc, {});
    assert.deepEqual(s.ev, {});
    assert.equal(s.pending, 0, 'pending(1) + out(2) + acc(3) = 6回が v1 で送信される');
    assert.equal(called.filter(x => x === 'record').length, 6);
  });

  it('監査2(オフライン): 同意取消時に通信できなくても acc/out 回数が pending に残る', async () => {
    const d = globalThis.GM.jstDay(0);
    await h.setStore({
      cv: 1,
      pending: 0,
      me: { id: '11111111-1111-4111-8111-111111111111', token: 'tok' },
      out: {
        bid: '33333333-3333-4333-8333-333333333334',
        fv: 'e1', cv: 1, client: '2.4.0',
        days: [{ d, c: 2, w: 482, h: 0, man: 0, qm: [0, 0, 0, 0] }]
      },
      acc: { [d]: { c: 1, w: 241, h: 0, man: 0, qm: [0, 0, 0, 0], firstAt: Date.now() } }
    });
    h.setFetch(async () => { throw new Error('offline'); });

    await h.bg.run.setConsent({ on: false });
    const s = h.getStore();
    assert.equal(s.cv, 0);
    assert.equal(s.out, null);
    assert.deepEqual(s.acc, {});
    assert.equal(s.pending, 3);
  });

  it('監査3: v2 サーバー確認済みの不正リクエストで out を隔離/破棄し error に残し、後続の送信が止まらない', async () => {
    const d = globalThis.GM.jstDay(0);
    const badBatch = {
      bid: 'bad-bid-format',
      fv: 'e1', cv: 1, client: '2.4.0',
      days: [{ d, c: 1, w: 241, h: 0, man: 0, qm: [0, 0, 0, 0] }]
    };
    await h.setStore({
      cv: 1,
      me: { id: '11111111-1111-4111-8111-111111111111', token: 'tok' },
      out: badBatch,
      acc: { [d]: { c: 2, w: 482, h: 0, man: 0, qm: [0, 0, 0, 0], firstAt: Date.now() - 600000 } }
    });
    h.setFetch(async (fn, args) => {
      if (fn === 'record2') {
        if (args[2].bid === 'bad-bid-format') return { error: '不正なリクエストです。' };
        return { ok: { srv: 'v2', fv: 'e1', cfg: { e1: true }, ack: args[2].bid, dup: false, me: { name: 'A', days: [] } } };
      }
      if (fn === 'getState2') {
        return { ok: { srv: 'v2', fv: 'e1', cfg: { e1: true }, me: { name: 'A', days: [] } } };
      }
      return { ok: {} };
    });

    await h.bg.flush2(true);
    const s1 = h.getStore();
    assert.equal(s1.out, null, '不正な out が破棄されている');
    assert.equal(s1.badOut.batch.bid, 'bad-bid-format', 'badOut に隔離されている');
    assert.match(s1.error, /不正なリクエスト/, 'error に残っている');
    assert.equal(s1.backoff.tries, 0);

    // 次の flush2 で残りの正常な acc が滞りなく送信できる
    await h.bg.flush2(true);
    const s2 = h.getStore();
    assert.equal(s2.out, null);
    assert.deepEqual(s2.acc, {});
    assert.equal(s2.error, '');
    assert.equal(s2.state2.srv, 'v2');
  });

  it('監査3(境界): getState2 確認が通信失敗した場合は v2 確定でないため out を破棄せずバックオフ保持する', async () => {
    const d = globalThis.GM.jstDay(0);
    const batch = {
      bid: '44444444-4444-4444-8444-444444444444',
      fv: 'e1', cv: 1, client: '2.4.0',
      days: [{ d, c: 1, w: 241, h: 0, man: 0, qm: [0, 0, 0, 0] }]
    };
    await h.setStore({
      cv: 1,
      me: { id: '11111111-1111-4111-8111-111111111111', token: 'tok' },
      out: batch
    });
    h.setFetch(async fn => {
      if (fn === 'record2') return { error: '不正なリクエストです。' };
      if (fn === 'getState2') throw new Error('network down');
      return { ok: {} };
    });

    await h.bg.flush2(true);
    const s = h.getStore();
    assert.equal(s.out.bid, batch.bid, 'v2/v1 判定不能時は out を保持する');
    assert.equal(s.badOut, undefined);
    assert.equal(s.backoff.tries, 1);
  });
});
