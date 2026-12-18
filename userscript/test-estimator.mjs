import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

// 1. 既存 extension 側の実装を読み込む
const extGE = require(path.join(rootDir, 'extension/estimator.js'));
const { GM_DETECT: extDetect } = require(path.join(rootDir, 'extension/detect.js'));
const extGM = require(path.join(rootDir, 'extension/common.js'));

// 2. userscript 本体を VM サンドボックス上で読み込み、内部ロジックを取り出す
const usPath = path.join(__dirname, 'gemini-meter.user.js');
const usSource = fs.readFileSync(usPath, 'utf8');
const sandbox = {
  console,
  crypto: globalThis.crypto,
  Date,
  Math,
  Number,
  String,
  Array,
  Object,
  Set,
  Map,
  RegExp,
  JSON,
  Error,
  Promise,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(usSource, sandbox, { filename: usPath });

const us = sandbox.__GM_USERSCRIPT__;
assert.ok(us && us.GE, 'userscript から __GM_USERSCRIPT__.GE を取得できること');
const usGE = us.GE;
const plain = v => structuredClone(v);

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

// 3. 定数・係数テーブルの完全一致確認
check('定数と係数テーブル(S)ハッシュが extension/estimator.js と一致', () => {
  assert.equal(usGE.FV, extGE.FV);
  assert.equal(usGE.W_MIN, extGE.W_MIN);
  assert.equal(usGE.W_MAX, extGE.W_MAX);
  assert.equal(usGE.MANUAL, extGE.MANUAL);
  assert.deepEqual(plain(usGE.Q), extGE.Q);
  const extHash = crypto.createHash('sha256').update(JSON.stringify(extGE.S)).digest('hex');
  const usHash = crypto.createHash('sha256').update(JSON.stringify(usGE.S)).digest('hex');
  assert.equal(usHash, extHash);
});

// 4. estimate() の全ケース一致確認（T1〜T16 相当 + 組み合わせ）
const estimateCases = [
  ['T1 flash/off 標準', { model: 'flash', think: 'off', inChars: { ja: 60, other: 0 }, outChars: { ja: 500, other: 0 } }],
  ['T2 すべて不明 {}', {}],
  ['T3 pro/high 長文', { model: 'pro', think: 'high', inChars: { ja: 200, other: 0 }, outChars: { ja: 1500, other: 0 } }],
  ['T4 lite/off 英語', { model: 'lite', think: 'off', inChars: { ja: 0, other: 400 }, outChars: { ja: 0, other: 800 } }],
  ['T5 flash/std 添付2件', { model: 'flash', think: 'std', inChars: { ja: 60, other: 0 }, outChars: { ja: 500, other: 0 }, files: 2 }],
  ['T6 上限クランプ', { model: 'pro', think: 'high', inChars: { ja: 60, other: 0 }, outChars: { ja: 20000, other: 0 } }],
  ['T7 0文字 固定分のみ', { model: 'flash', think: 'off', inChars: { ja: 0, other: 0 }, outChars: { ja: 0, other: 0 } }],
  ['T8 manual:true', { manual: true }],
  ['T9 画像1枚', { model: 'flash', think: 'off', inChars: { ja: 60, other: 0 }, outChars: { ja: 0, other: 0 }, images: 1 }],
  ['T10 動画1本', { model: 'flash', think: 'off', inChars: { ja: 20, other: 0 }, outChars: { ja: 0, other: 0 }, videos: 1 }],
  ['T11 不正inChars', { model: 'flash', think: 'off', inChars: { ja: -1, other: 5 }, outChars: { ja: 500, other: 0 } }],
  ['T12 未知モデル', { model: 'ultra', think: 'off', inChars: { ja: 60, other: 0 }, outChars: { ja: 500, other: 0 } }],
  ['T13 添付上限50→10', { model: 'flash', think: 'off', inChars: { ja: 0, other: 0 }, outChars: { ja: 0, other: 0 }, files: 50 }],
  ['T14 Deep Research', { model: 'flash', think: 'research', inChars: { ja: 100, other: 0 }, outChars: { ja: 5000, other: 0 } }],
  ['T15 画像99/動画9上限', { images: 99, videos: 9 }],
  ['T16 null入力', null],
  ['混合文字+添付+画像', { model: 'pro', think: 'std', inChars: { ja: 120, other: 40 }, outChars: { ja: 800, other: 120 }, files: 1, images: 2 }]
];

check(`estimate() が ${estimateCases.length} ケースすべて extension 版と完全一致`, () => {
  for (const [label, input] of estimateCases) {
    const expected = extGE.estimate(input);
    const actual = plain(usGE.estimate(input));
    assert.deepEqual(actual, expected, `不一致: ${label}`);
  }
});

// 5. sumDay / sig2 / countChars の一致確認
check('sumDay() が extension 版と完全一致', () => {
  const inputs = [
    { model: 'flash', think: 'off', inChars: { ja: 60, other: 0 }, outChars: { ja: 500, other: 0 } },
    { manual: true },
    {},
    { model: 'pro', think: 'high', inChars: { ja: 300, other: 100 }, outChars: { ja: 1200, other: 200 }, images: 1 }
  ];
  assert.deepEqual(
    plain(usGE.sumDay(inputs.map(x => usGE.estimate(x)))),
    extGE.sumDay(inputs.map(x => extGE.estimate(x)))
  );
});

check('sig2() が extension 版と完全一致', () => {
  for (const v of [-10, 0, 20, 241, 4310, 12400, 123000, 940000]) {
    assert.equal(usGE.sig2(v), extGE.sig2(v), `sig2(${v})`);
  }
});

check('countChars() が extension 版と完全一致', () => {
  const samples = [
    '',
    'あいう abc\n漢字',
    'ＡＢ１ 　xy',
    'Gemini 2.5 Proで電力を見積もる\t123!',
    null
  ];
  for (const s of samples) {
    assert.deepEqual(plain(usGE.countChars(s)), extGE.countChars(s));
  }
});

// 6. detect のモデル・思考判定・GAS URL・chrome.* 非依存・validateBatch_ 互換確認
check('GM_DETECT.parseModelAndThink() が extension/detect.js と一致', () => {
  const pairs = [
    ['2.5 Flash-Lite', ''],
    ['Gemini 2.5 Pro', ''],
    ['高速（Flash）', ''],
    ['Flash 思考モード', ''],
    ['Pro', 'Deep Think'],
    ['Flash', 'Deep Research'],
    ['じっくり考える', ''],
    ['Neon 高', ''],
    ['Hydrogen 低', ''],
    ['Carbon 中', ''],
    ['高速', ''],
    ['Neon High', ''],
    ['Neon高', 'Thinking'],
    ['', '']
  ];
  for (const [label, extra] of pairs) {
    assert.deepEqual(
      plain(us.GM_DETECT.parseModelAndThink(label, extra)),
      extDetect.parseModelAndThink(label, extra)
    );
  }
});

check('スマホ画面の「モデル名＋思考レベル漢字」を判定できる', () => {
  const P = us.GM_DETECT.parseModelAndThink;
  assert.deepEqual(plain(P('Neon 高', '')), { model: 'pro', think: 'high' });
  assert.deepEqual(plain(P('Hydrogen 低', '')), { model: 'flash', think: 'unk' });
  assert.deepEqual(plain(P('Carbon 中', '')), { model: 'pro', think: 'std' });
  assert.deepEqual(plain(P('Neon', '')), { model: 'pro', think: 'std' });
  // 「高速」の高に誤反応しない
  assert.deepEqual(plain(P('高速', '')), { model: 'flash', think: 'off' });
  // extraText の漢字レベルでは判定しない
  assert.deepEqual(plain(P('Neon', '高')), { model: 'pro', think: 'std' });
  // 監査20261219 指摘1・2・5
  assert.deepEqual(plain(P('Neon High', '')), { model: 'pro', think: 'high' });
  assert.deepEqual(plain(P('Neon Low', '')), { model: 'pro', think: 'unk' });
  assert.deepEqual(plain(P('Neon 高', 'Thinking')), { model: 'pro', think: 'high' });
  assert.deepEqual(plain(P('Neon高', '')), { model: 'pro', think: 'high' });
  assert.deepEqual(plain(P('Neon（高）', '')), { model: 'pro', think: 'high' });
});

check('GAS API URL が extension/common.js と一致し chrome.* API 未使用', () => {
  assert.equal(us.GM.api, extGM.api);
  const codeOnly = usSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/\bchrome\./.test(codeOnly), false, 'chrome.* API を使っていないこと');
});

check('buildSealedBatch() が apps-script/Code.gs validateBatch_ の制約を満たす', () => {
  const acc = {
    '2026-12-17': { c: 120, w: 3000000, h: 2500000, man: 2, qm: [1, 0, 0, 0], firstAt: 1000 },
    '2026-12-18': { c: 3, w: 1200, h: 2900, man: 0, qm: [0, 1, 0, 0], firstAt: 2000 },
    '2026-12-19': { c: 1, w: 241, h: 0, man: 0, qm: [0, 0, 0, 0], firstAt: 3000 },
    '2026-12-20': { c: 1, w: 241, h: 0, man: 0, qm: [0, 0, 0, 0], firstAt: 4000 }
  };
  const sealed = us.buildSealedBatch(acc, {}, 1, 100000, true);
  assert.ok(sealed && sealed.out);
  const b = sealed.out;
  assert.match(b.bid, /^[0-9a-f-]{36}$/);
  assert.equal(b.fv, 'e1');
  assert.equal(b.cv, 1);
  assert.equal(b.days.length, 3);
  for (const day of b.days) {
    assert.match(day.d, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Number.isInteger(day.c) && day.c >= 0 && day.c <= 100);
    assert.ok(Number.isInteger(day.w) && day.w >= 0 && day.w <= day.c * 20000);
    assert.ok(Number.isInteger(day.h) && day.h >= 0 && day.h <= 2000000);
    assert.ok(Number.isInteger(day.man) && day.man >= 0 && day.man <= day.c);
    assert.equal(day.qm.length, 4);
    for (const q of day.qm) assert.ok(Number.isInteger(q) && q >= 0 && q <= day.c);
  }
  // クランプされた余剰分が acc に残ること
  assert.equal(sealed.acc['2026-12-17'].c, 20);
  assert.equal(sealed.acc['2026-12-20'].c, 1);
});

// 7. 設計（design-userscript-claude.md / design-userscript-swarm.md）準拠の確認
check('メタデータ: @inject-into content / @noframes / GM @grant 4件 / version 2.4.0.1', () => {
  assert.match(usSource, /^\/\/ @version\s+2\.4\.0\.1$/m);
  assert.match(usSource, /^\/\/ @inject-into\s+content$/m);
  assert.match(usSource, /^\/\/ @noframes$/m);
  for (const g of ['GM.getValue', 'GM.setValue', 'GM.deleteValue', 'GM.xmlHttpRequest']) {
    assert.match(usSource, new RegExp('^// @grant\\s+' + g.replace('.', '\\.') + '$', 'm'), g);
  }
  assert.equal(/^\/\/ @grant\s+none$/m.test(usSource), false, '@grant none が残っていないこと');
});

check('認証情報・同意は GM 保存、送信は GM.xmlHttpRequest 第一選択、no-cors 不使用', () => {
  assert.match(usSource, /US\.getValue\(/);
  assert.match(usSource, /US\.setValue\(/);
  assert.match(usSource, /US\.deleteValue\(/);
  assert.match(usSource, /US\.xmlHttpRequest\(/);
  assert.equal(usSource.includes("'no-cors'") || usSource.includes('"no-cors"'), false);
  // localStorage への書き込みは writeLS 経由のみで、GM モードでは SECURE_KEYS を除去する
  assert.match(usSource, /SECURE_KEYS = \['me', 'cv', 'cvPrompted'\]/);
  assert.match(usSource, /if \(gmStore\) for \(const k of SECURE_KEYS\) delete lsPart\[k\]/);
  // 旧 localStorage からの移行処理があること
  assert.match(usSource, /loadSecure/);
});

check('pickTransport: GM.xmlHttpRequest があれば gm-xhr、なければ fetch', () => {
  assert.equal(us.pickTransport({ xmlHttpRequest() {} }), 'gm-xhr');
  assert.equal(us.pickTransport({}), 'fetch');
  assert.equal(us.pickTransport(null), 'fetch');
  assert.equal(us.pickTransport(undefined), 'fetch');
});

check('consentDecided: 同意前は false、同意または明示的辞退で true', () => {
  assert.equal(us.consentDecided(null), false);
  assert.equal(us.consentDecided({}), false);
  assert.equal(us.consentDecided({ cv: 0, cvPrompted: 0 }), false);
  assert.equal(us.consentDecided({ cv: 1 }), true);
  assert.equal(us.consentDecided({ cv: 0, cvPrompted: 1 }), true);
});

check('同意ゲート: 監視開始・送信関数が同意判断で止まる', () => {
  assert.match(usSource, /function ensureWatcher\(\) \{\s*if \(stop \|\| !secureLoaded \|\| !consentDecided\(o\)\) return;/);
  for (const fn of ['flushV1', 'flush2', 'refresh']) {
    const re = new RegExp('async function ' + fn + '[^}]*?consentDecided');
    assert.match(usSource, re, fn + ' に同意ゲートがあること');
  }
});

check('移行コード入力欄は type=password で保存後はマスク表示', () => {
  assert.match(usSource, /type="password" data-f="linkInput"/);
  assert.match(usSource, /連携コード：••••••••（保存済み/);
});

console.log(`\nAll ${passed} checks passed.`);
