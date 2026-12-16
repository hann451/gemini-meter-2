/**
 * Gemini電力メーターのサーバー側（Google Apps Script）
 * 準備: 「プロジェクトの設定」→「スクリプト プロパティ」に GEMINI_API_KEY を追加してください。
 *       キーはこのファイルにもGitHubにも書かないでください。
 *       INVITE_CODE も追加すると、その合言葉を知っている人だけが参加できます（任意）。
 * 質問と回答の文章はここには保存しません。保存するのはニックネームと日別の回数だけです。
 */
const MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']; // 上から順に試す
const LIMIT_PER_USER = 30;   // 共有キーで1人が1日に質問できる回数
const LIMIT_ALL = 200;       // 共有キーで全員が1日に質問できる回数の合計
const LIMIT_OWN_KEY = 500;   // 自分のキーを使う人の1日の上限
const MAX_CHARS = 4000;      // 1回の質問の文字数
const MAX_USERS = 500;

function doGet() { return json_({ ok: 'Gemini電力メーターのサーバーは動いています。' }); }
function doPost(e) {
  const api = { register: register, getState: getState, rename: rename, leave: leave, ask: ask, record: record };
  try {
    const q = JSON.parse(e.postData.contents);
    if (!Object.prototype.hasOwnProperty.call(api, q.f) || !Array.isArray(q.a)) throw new Error('不正なリクエストです。');
    return json_({ ok: api[q.f].apply(null, q.a) });
  } catch (x) { return json_({ error: String(x && x.message || x) }); }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---- 画面から呼ばれる関数 ---- */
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

function ask(id, token, messages) {
  const key = props_().getProperty('GEMINI_API_KEY');
  if (!key) throw new Error('管理者の準備がまだです（GEMINI_API_KEY が設定されていません）。');
  const contents = checkMessages_(messages);
  const used = auth_(id, token).d[today_()] || 0;
  if (used >= LIMIT_PER_USER) throw new Error('今日の上限（' + LIMIT_PER_USER + '回）に達しました。明日また使えます。設定で自分のAPIキーを使うこともできます。');
  if (shared_() >= LIMIT_ALL) throw new Error('今日はみんなの質問の合計が上限に達しました。明日また使うか、設定で自分のAPIキーを使ってください。');
  let busy = false;
  for (const model of MODELS) {
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key }, muteHttpExceptions: true,
      payload: JSON.stringify({ contents: contents, generationConfig: { maxOutputTokens: 8192 } })
    });
    const code = r.getResponseCode();
    if (code === 429 || code === 503) { busy = true; continue; }   // 無料枠切れ・混雑 → 次のモデル
    if (code === 404) continue;                                     // 提供終了 → 次のモデル
    if (code !== 200) {
      console.error(code + ' ' + r.getContentText().slice(0, 500));
      throw new Error(code === 400 || code === 401 || code === 403 ? 'Geminiに接続できませんでした。管理者はAPIキーを確認してください。' : 'Geminiでエラーが起きました。少し待ってからもう一度送ってください。');
    }
    const a = answer_(JSON.parse(r.getContentText()));
    add_(id, token, 1e9, true);
    return { text: a, model: model, state: state_(id) };
  }
  throw new Error(busy ? 'Geminiの無料枠を使い切ったか、混み合っています。時間をおくか、設定で自分のAPIキーを使ってください。' : '使えるGeminiのモデルがありません。管理者はコードの MODELS を更新してください。');
}
/** 自分のキーでGeminiに直接質問した人の回数を足す */
function record(id, token) { add_(id, token, LIMIT_OWN_KEY); return state_(id); }

/** 管理者用: スクリプト プロパティ REMOVE_NAME に名前を入れて実行すると、その人を消す */
function adminRemove() {
  const name = props_().getProperty('REMOVE_NAME'); if (!name) return;
  const all = props_().getProperties();
  Object.keys(all).forEach(k => { if (k.indexOf('u:') === 0 && JSON.parse(all[k]).n === name) props_().deleteProperty(k); });
  props_().deleteProperty('REMOVE_NAME');
}

/* ---- 内部の関数（末尾が _ のものは画面から呼べない） ---- */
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
function shared_() { const g = JSON.parse(props_().getProperty('shared') || '{}'); return g.d === today_() ? g.c : 0; }
function add_(id, token, limit, shared) {
  locked_(() => {
    const u = auth_(id, token), t = today_(), old = day_(34);
    if ((u.d[t] || 0) >= limit) throw new Error('今日の記録の上限に達しました。');
    u.d[t] = (u.d[t] || 0) + 1; u.t = (u.t || 0) + 1;
    Object.keys(u.d).forEach(k => { if (k < old) delete u.d[k]; });
    save_(id, u);
    if (shared) props_().setProperty('shared', JSON.stringify({ d: t, c: shared_() + 1 }));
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
  return { today: days[0], name: me.n, total: me.t || 0, days: days.slice(0, 7).reverse().map(k => ({ d: k, c: me.d[k] || 0 })), rank: rank, limit: LIMIT_PER_USER };
}
function checkMessages_(m) {
  if (!Array.isArray(m) || !m.length) throw new Error('質問を入力してください。');
  const out = m.slice(-12).map(x => ({ role: x && x.role === 'model' ? 'model' : 'user', parts: [{ text: String(x && x.text || '').slice(0, 20000) }] }));
  while (out.length && out[0].role === 'model') out.shift();
  const last = out[out.length - 1], q = last && last.role === 'user' ? last.parts[0].text.trim() : '';
  if (!q) throw new Error('質問を入力してください。');
  if (q.length > MAX_CHARS) throw new Error('質問は' + MAX_CHARS + '文字までです。');
  return out;
}
function answer_(j) {
  const c = j.candidates && j.candidates[0];
  const t = ((c && c.content && c.content.parts) || []).filter(p => !p.thought && p.text).map(p => p.text).join('');
  if (!t) throw new Error('Geminiが回答を返しませんでした。言い方を変えて試してください。');
  return t + (c.finishReason === 'MAX_TOKENS' ? '\n\n（長いため途中で終わっています）' : '');
}
