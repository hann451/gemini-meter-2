/**
 * Gemini電力メーターのサーバー側（Google Apps Script）
 * ランキングの記録だけを受け持ちます。質問や回答の文章は受け取りません。
 * 任意: 「スクリプト プロパティ」に INVITE_CODE を追加すると、その合言葉を知っている人だけが参加できます。
 *       合言葉はこのファイルにもGitHubにも書かないでください。
 */
const LIMIT_PER_DAY = 500;   // 1人が1日に記録できる回数
const MAX_USERS = 500;

function doGet() { return json_({ ok: 'Gemini電力メーターのサーバーは動いています。' }); }
function doPost(e) {
  const api = { register: register, getState: getState, rename: rename, leave: leave, record: record };
  try {
    const q = JSON.parse(e.postData.contents);
    if (!Object.prototype.hasOwnProperty.call(api, q.f) || !Array.isArray(q.a)) throw new Error('不正なリクエストです。');
    return json_({ ok: api[q.f].apply(null, q.a) });
  } catch (x) { return json_({ error: String(x && x.message || x) }); }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---- 拡張機能から呼ばれる関数 ---- */
function register(nick, code) {
  const need = props_().getProperty('INVITE_CODE');
  if (need && String(code || '').trim() !== need.trim()) throw new Error('合言葉が違います。このアプリを教えてくれた人に聞いてください。');
  const name = cleanName_(nick);
  return locked_(() => {
    const all = props_().getProperties(), users = Object.keys(all).filter(k => k.indexOf('u:') === 0);
    if (users.length >= MAX_USERS) throw new Error('参加できる人数の上限に達しています。');
    if (users.some(k => JSON.parse(all[k]).n === name)) throw new Error('そのニックネームは使われています。別の名前にしてください。');
    const id = Utilities.getUuid(), token = Utilities.getUuid() + Utilities.getUuid();
    props_().setProperty('u:' + id, JSON.stringify({ n: name, h: hash_(token), d: {}, t: 0 }));
    return { id: id, token: token };
  });
}
function getState(id, token) { auth_(id, token); return state_(id); }
function rename(id, token, nick) {
  const name = cleanName_(nick);
  return locked_(() => {
    const u = auth_(id, token), all = props_().getProperties();
    if (Object.keys(all).some(k => k.indexOf('u:') === 0 && k !== 'u:' + id && JSON.parse(all[k]).n === name)) throw new Error('そのニックネームは使われています。');
    u.n = name; save_(id, u); return state_(id);
  });
}
function leave(id, token) { return locked_(() => { auth_(id, token); props_().deleteProperty('u:' + id); return true; }); }

/** 質問1回を記録する */
function record(id, token) { add_(id, token, LIMIT_PER_DAY); return state_(id); }

/** 管理者用: スクリプト プロパティ REMOVE_NAME に名前を入れて実行すると、その人を消す */
function adminRemove() {
  const name = props_().getProperty('REMOVE_NAME'); if (!name) return;
  const all = props_().getProperties();
  Object.keys(all).forEach(k => { if (k.indexOf('u:') === 0 && JSON.parse(all[k]).n === name) props_().deleteProperty(k); });
  props_().deleteProperty('REMOVE_NAME');
}

/* ---- 内部の関数（doPost の一覧にないものは外から呼べない） ---- */
function props_() { return PropertiesService.getScriptProperties(); }
function day_(ago) { return Utilities.formatDate(new Date(Date.now() - ago * 864e5), 'Asia/Tokyo', 'yyyy-MM-dd'); }
function today_() { return day_(0); }
function hash_(s) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s))); }
function save_(id, u) { props_().setProperty('u:' + id, JSON.stringify(u)); }
function cleanName_(s) {
  const n = String(s || '').replace(/[\u0000-\u001f​-‏‪-‮⁦-⁩]/g, '').trim().slice(0, 20);
  if (!n) throw new Error('ニックネームを入れてください。');
  return n;
}
function auth_(id, token) {
  const raw = /^[\w-]{36}$/.test(String(id)) && props_().getProperty('u:' + id), u = raw && JSON.parse(raw);
  if (!u || u.h !== hash_(token)) throw new Error('AUTH');
  return u;
}
function locked_(f) {
  const l = LockService.getScriptLock();
  if (!l.tryLock(10000)) throw new Error('混み合っています。もう一度お試しください。');
  try { return f(); } finally { l.releaseLock(); }
}
function add_(id, token, limit) {
  locked_(() => {
    const u = auth_(id, token), t = today_(), old = day_(34);
    if ((u.d[t] || 0) >= limit) throw new Error('今日の記録の上限に達しました。');
    u.d[t] = (u.d[t] || 0) + 1; u.t = (u.t || 0) + 1;
    Object.keys(u.d).forEach(k => { if (k < old) delete u.d[k]; });
    save_(id, u);
  });
}
function state_(id) {
  const all = props_().getProperties(), days = []; for (let i = 0; i < 30; i++) days.push(day_(i));
  const sum = (u, n) => days.slice(0, n).reduce((s, k) => s + (u.d[k] || 0), 0);
  const rank = Object.keys(all).filter(k => k.indexOf('u:') === 0).map(k => {
    const u = JSON.parse(all[k]);
    return { n: u.n, w: sum(u, 7), m: sum(u, 30), t: u.t || 0, me: k === 'u:' + id };
  });
  const me = JSON.parse(all['u:' + id]);
  return { today: days[0], name: me.n, total: me.t || 0, days: days.slice(0, 7).reverse().map(k => ({ d: k, c: me.d[k] || 0 })), rank: rank, limit: LIMIT_PER_DAY };
}
