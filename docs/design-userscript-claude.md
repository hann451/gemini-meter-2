I've read all the extension and server code and the two reference design docs, plus the funding notes and test layout. The design document follows.

---

# 設計書：Gemini電力メーター スマホ分（iPhone Safari＋Userscripts）

- 作成日：2026-12-19
- 版：設計 v0.1（設計だけで、実装も実機確認もまだ）
- 対象：`extension/`（manifest 2.4.0）、`apps-script/Code.gs`（v2、まだ有効にしていない）、新規の `mobile/`（ユーザースクリプトとそのビルド）
- 前提文書：`docs/design-phase2-claude.md`（e1・record2）、`docs/design-app-shortcut-claude.md`（以下「ショートカット設計」）、`docs/design-mobile-swarm8.md`（以下「swarm8」）
- 位置づけ：swarm8 の推奨は「WKWebView の専用アプリを TestFlight で配る」案。ただしこれには Apple Developer 登録が要るので、発表には間に合わない。本書は**登録なしで今すぐ iPhone で動かす暫定版**です。注入する JS は、後で WKUserScript に載せ替えられる形で作ります（6章）。
- 表記：【事実】はコードで確かめたこと、【推測】は根拠からの推論、【設計値】は仮に決めた値、【未確認】は実機で確かめる必要があること。

---

## 0. 結論

| # | 判断 | 内容 |
|---|---|---|
| D1 | 単一ファイルはビルドで作る | `extension/` の common・estimator・home・detect・background は**中身を変えずに**連結し、上から `chrome.*` の代用品（以下「シム」）をかぶせる。tests/background.test.js も、偽の `chrome` を用意して background.js を動かしている【事実】。同じやり方なので無理がない。content.js にだけ、UI を差し替えるための小さな受け口を足す |
| D2 | 保存先を2つに分ける | 認証情報と同意（`me`・`cv`・`cvPrompted`）は Userscripts の `GM.setValue`（拡張機能側の保存領域）に置く。作業データは `localStorage` に `gpm:` を付けて置く |
| D3 | 送信のしくみは PC と同じ | ev → acc → out（bid で封印）→ 受領確認、の順。複数タブの間は Web Locks で順番に処理し、同じ bid の二重送信はサーバーの冪等性で吸収する |
| D4 | 通信の手段 | 第1候補は `GM.xmlHttpRequest`（ページの CSP や CORS を受けない）。使えないときは `fetch` に切り替える |
| D5 | サーバーを変えなくても動く | PC と同じ id/token で送るので、PC 側の集計にそのまま合算される。v2 を有効にするまでは回数（v1）で、有効にした後は推定 Wh（e1）で合算される |
| D6 | `src` は付けない | iPhone の Safari での利用も「Web の画面から読み取る」方式なので、ショートカット設計の `src:'app'`（自己申告）とは別物にしない。端末の区別には別の項目 `dv:'ip'` を付ける。今のサーバーはこの項目を無視する |
| D7 | スマホではアカウント操作をさせない | 参加登録・退会・改名は出さない。引き継ぎコードで PC のアカウントにつなぐだけにする。外すときも、この iPhone の保存内容を消すだけにする |
| D8 | 同意は端末ごとに取る | 文字数を数えるのはその端末なので、同意も端末ごとに取る。連携した直後に同意の画面を出す（2.3） |

---

## 1. ユーザースクリプト単一ファイルの構成

### 1.1 ファイル構成とビルド

```
mobile/
  build.mjs              … 連結スクリプト（Node、依存パッケージなし）
  shim.js                … chrome.* ／ fetch ／ lock の代用品
  mobile-ui.js           … スマホ専用の UI（連携・設定・診断・キーボード追従）
  boot.js                … 起動の順番
  gemini-meter.user.js   … 生成物。コミットし、iPhone にはこれを置く
```

ヘッダ：

```js
// ==UserScript==
// @name         Gemini電力メーター（iPhone）
// @namespace    gpm
// @version      2.4.0.1
// @match        https://gemini.google.com/*
// @run-at       document-idle
// @inject-into  content
// @noframes
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.xmlHttpRequest
// ==/UserScript==
```

本体の形：

```js
(function (US) {               // US = Userscripts の GM API
  /* shim.js */                // chrome, fetch, GPM_LOCK, GPM_DEV をこのスコープに定義
  /* common.js */              // var GM = {...}（関数スコープ内なので US とぶつからない）
  /* estimator.js */
  /* home.js */
  /* detect.js */
  /* background.js */          // importScripts は typeof ガードがあるので素通りする【事実】
  /* content.js */
  /* mobile-ui.js */
  /* boot.js */
})(typeof GM !== 'undefined' ? GM : null);
```

- **名前の衝突**：common.js の `var GM` と Userscripts の API 名 `GM` が同じ名前です。IIFE の引数は外側で評価されるので、この形なら API を `US` として先に受け取れる。ビルドのテストで確かめる（T-B2）。
- `fetch` も IIFE の中でシムの `gpmFetch` に置き換える。background.js の `api()` は書き換えない。

### 1.2 拡張機能のモジュールとの対応表

| 拡張機能 | user.js での扱い | ソースの変更 |
|---|---|---|
| common.js | そのまま同梱 | なし |
| estimator.js | そのまま同梱。`self` は content 側の window になる | なし |
| home.js | そのまま同梱 | なし |
| detect.js | そのまま同梱。スマホ版で見つかったセレクタは、`GM_DETECT` の配列に**追記**する（PC にも害がない） | 実機確認の後で追記だけ（5章 S5） |
| background.js | そのまま同梱し、シムの上で動かす | **2行**（下記）。PC の動作は変わらない |
| content.js | 同梱し、UI の受け口を使う | 受け口の追加（下記） |
| popup.html/js | 移植しない | 必要な機能（連携・同意の切り替え・表示・電気代単価）はパネル内の「設定」に入れる |
| manifest.json | ヘッダに置き換える | — |

background.js の変更（PC では `GPM_*` が未定義なので、今までどおりに動く）：

```js
// 6行目
const lock = (typeof GPM_LOCK === 'function') ? GPM_LOCK
  : f => { const r = q.then(f); q = r.catch(e => console.error(e)); return r; };
// seal() の out に1項目足す（undefined は JSON に出ない）
const out = { bid: makeUuid(), fv: GE.FV, cv: o.cv || GM.CV, client: clientVersion(),
              dv: (typeof GPM_DEV === 'string' ? GPM_DEV : undefined), days: batchDays };
```

content.js の受け口（`window.GPM_UI` を渡さなければ今と同じ）：

| 受け口 | 用途 |
|---|---|
| `hostStyle` | host の位置（PC は今の `right:16px;top:72px`） |
| `extraCss` | スマホ用の CSS を追加する |
| `text.note`、`text.join` | 注記文と「参加の案内」を差し替える（今は「PC Web版のみ」「ツールバーの拡張機能アイコンから」と書いてある【事実】） |
| `shadowMode` | `'closed'`（スマホ）／`'open'`（PC の既定） |
| `onMount(root, api)` | スマホの設定・診断欄を追加し、キーボード追従を始める |

### 1.3 `chrome.*` の置き換え

| 拡張の API | 置き換え先 |
|---|---|
| `storage.local.get(keys)` | 1.4 の保存先から読む。**ない項目は結果に含めない**（tests のシムと同じ動き。分割代入の既定値が効くように）。値は JSON から作り直して返す |
| `storage.local.set/remove` | 書き込んだ後、差分を `onChanged` のリスナーへ次のマイクロタスクで通知する |
| `storage.onChanged` | 同じタブ内は上の通知で受ける。別タブで変わった分は `window` の `storage` イベントを `{key:{newValue}}` に直して受ける |
| `runtime.sendMessage(m)` | background の `handleMessage(m, sender, reply)` を直接呼び、reply を Promise にする。sender は `{url: EXT, tab:{url: location.href}}` |
| `runtime.id`／`getURL('')`／`getManifest()` | `'gpm-us'`／`EXT='userscript://gpm/'`／`{version:'2.4.0'}` |
| `runtime.onStartup/onInstalled` | 登録は受けるが、呼ぶのは boot.js（1.5） |
| `action.setBadge*` | 何もしない |
| `alarms.create('flush',{periodInMinutes:1})` | `setInterval(60s)`。**ページが表示中のときだけ** `onAlarm` を呼ぶ |
| `tabs.query`／`scripting.executeScript` | 何もしない（onInstalled の中でしか使っていない【事実】） |
| `fetch`（background の `api()`） | `gpmFetch`：`US.xmlHttpRequest` で POST し、`{json()}` を返す。30秒で打ち切る。US がなければ本物の `fetch` を使い、`AbortSignal.timeout` がなければ代わりを用意する |

`handleMessage` は、送り主の URL が `getURL('')` で始まる場合にだけ `run.*`（link・setConsent など）を受け付ける【事実】。シムでは sender の URL を EXT にするので、パネルから呼べる。ただし `join`・`leave`・`rename` はスマホの UI にボタンを置かない（D7）。

### 1.4 保存スキーマ

| キー | 保存先 | 型・内容 | 由来 |
|---|---|---|---|
| `me` | GM | `{id, token}` | 拡張と同じ |
| `cv`、`cvPrompted` | GM | 同意した版の番号 | 拡張と同じ。`localStorage` が消えても同意が残るように GM に置く |
| `gpm:schema` | LS | `1` | 新規 |
| `gpm:meRev` | LS | `me` を変えた時刻。別タブはこれを見て GM から読み直す | 新規 |
| `gpm:ev` | LS | `{eid:{d,f,est,t}}`：出力の確定待ち。10分たつと捨てる | 拡張と同じ |
| `gpm:ed` | LS | `{日付:{c,w,lo,hi,h,man,qm}}`：**この iPhone の分**の日別集計。40日分 | 拡張と同じ |
| `gpm:acc` | LS | `{日付:{c,w,h,man,qm,firstAt}}`：まだ封印していない分 | 拡張と同じ |
| `gpm:out` | LS | `{bid,fv,cv,client,dv,days[]}`：封印して送信中のバッチ | 拡張と同じ |
| `gpm:badOut` | LS | 検証エラーで外したバッチ | 拡張と同じ |
| `gpm:backoff` | LS | `{tries,nextAt}` | 拡張と同じ |
| `gpm:pending` | LS | v1 で未送信の回数 | 拡張と同じ |
| `gpm:days` | LS | v1 のローカル回数 | 拡張と同じ |
| `gpm:state`、`gpm:state2` | LS | サーバーの応答 | 拡張と同じ |
| `gpm:v1Fallback`、`gpm:error`、`gpm:synced`、`gpm:last`、`gpm:how` | LS | 拡張と同じ | 拡張と同じ |
| `gpm:show`、`gpm:rate` | LS | 表示のオン・オフ、電気代の単価 | 拡張と同じ |
| `gpm:lastRefresh` | LS | 最後に getState2 を呼んだ時刻 | 新規 |
| `gpm:pos` | LS | `'top'`／`'bottom'`（バッジの位置） | 新規 |

- `token` を `localStorage` に置かない理由：gemini.google.com のページのスクリプトから読める場所だからです。GM の保存領域はページから見えない【推測】。
- 文章は保存しない。ev の `f` に入るのは、モデル・思考レベル・文字数 `{ja,other}`・ファイル数だけ【事実：detect.js の arm()】。
- 使える GM API がない環境（`@inject-into page` に落ちた場合など）では `gpm:me` を使い、そのことを診断欄に表示する。

### 1.5 送信キューと冪等性

送る内容とタイミング（e1 のとき）：

| きっかけ | 処理 | 拡張での対応箇所 |
|---|---|---|
| 送信を検知 | `handleAsk2`：ev と ed と acc に足す。acc が20回分たまったら `flush2(false)` | 同じ |
| 回答が確定 | `handleDone2`：差分だけ足し直す | 同じ |
| 60秒ごと（表示中だけ） | `onAlarm` → `flush2(false)`。acc の一番古い分が5分たったか、20回分たまったら封印して送る | alarms |
| 表示に戻った（`visibilitychange`→visible、`pageshow`、`online`） | `onAlarm()` | 新規 |
| ページを読み込んだ | `init()`。`gpm:lastRefresh` が10分以上前なら `refresh()`【設計値】 | onStartup |
| パネルを開いた | `refresh()`（`flush2(true)` を含む） | 同じ |

冪等性：

- `out` は**送る前に**保存する。受領確認 `ack` の bid が一致したときにだけ消す。通信が失敗したら同じ bid のまま、1→2→4→8→16→30分の間隔で送り直す【事実】。
- タブが2つ開いていて同じ out を両方が送っても、サーバーは `bids` で重複を見分けて `dup:true` を返す。どちらのタブも bid が一致するので out を消す。足されるのは1回だけ。
- Web Locks：`GPM_LOCK = f => navigator.locks.request('gpm-db', f)`。保存の読み書きはタブをまたいで順番に処理される。`navigator.locks` がない環境では、PC と同じタブ内の Promise 連鎖を使う。
- 冪等にならない部分：v1 の `record` は1回ごとに数えるので冪等ではない【事実】。2つのタブが同時に `pending=1` を送ると1回多く数えうる。表示中のタブしかタイマーで送らないので、Safari ではほぼ起きない【推測】。PC と同じ制約として受け入れる。
- bid の押し出し：サーバーが覚えている bid は **PC とスマホを合わせて20件**【事実：BIDS_MAX】。スマホが送った out は届いたのに ack を受け取れず、その間に PC が20件以上送ると、再送したときに重複を見分けられず二重に足される。PC の送信は多くても5分に1件程度なので、20件は約100分分に当たる【推測】。iPhone のタブが長く止まっていると起こりうるので、2.5 の B 案で `BIDS_MAX` を40に上げる選択肢を残す。

### 1.6 record2 と v1 に戻る条件

background.js の判定を、そのまま使う。

| 条件 | 動き |
|---|---|
| 同意していない（`cv<1`） | v1：1回ごとに `record` |
| `state2.cfg.e1 === false`、または `E1_OFF` エラー | acc と out の回数を `pending` に移し、v1 に切り替える（`v1Fallback:true`） |
| `record2` が「不正なリクエスト」で、`getState2` も「不正なリクエスト」 | 旧サーバーと判断する → `fallbackToV1Server()` |
| `record2` が「不正なリクエスト」で、`getState2` は成功 | v2 での検証エラー → out を `badOut` に移して先へ進む |
| `AUTH` | `me` などを消して「もう一度参加してください」と表示する。スマホでは「引き継ぎコードを入れ直してください」に差し替える |
| 通信エラー | バックオフ（1.5） |
| v2 に戻すとき | `refresh()` の `getState2` が成功したら `v1Fallback:false` |

**今のサーバー**は v1 なので【前提】、連携した時点で `getState2` が失敗して v1 になる。それでも iPhone での1回ごとの利用が同じアカウントの `u.d` に足されるので、PC の回数表示（0.24 Wh/回 で換算）に反映される。管理者が v2 を貼り替えた後は、次に `refresh()` したときに自動で e1 へ移る。

---

## 2. 同意フロー、引き継ぎコード連携、スマホ分の識別

### 2.1 初めて使うときの流れ

1. （PC）拡張機能のポップアップで「引き継ぎコードをコピー」を押す。`id.token` の109文字【事実：popup.js 319行目、UUID 36文字＋`.`＋72文字】。
2. コードを自分宛てに送る。手段は LINE の Keep メモや自分宛てのメールなど。**Gemini のチャットには貼らない**（会話として Google に送られる）。手順書の最初に太字で書く。
3. （iPhone）Safari で gemini.google.com を開き、バッジ → パネルの「PCとつなぐ」欄に貼って「つなぐ」を押す。
4. 形式をローカルで確かめる：`/^[0-9a-f-]{36}\.[0-9a-f-]{72}$/i`。通れば `run.link` を呼ぶ（`getState2`、失敗したら `getState` で確かめる【事実】）。
5. つながったら、すぐに同意の欄を出す（2.3）。
6. 自分宛てのメッセージは消してもらうよう、画面に出す。

- 連携前にこの iPhone で記録した分は、連携してもサーバーに送らない。拡張の `link` と同じく `pending:0, acc:{}` にする【事実】。手順書でも「先につないでから使う」と書く。
- ショートカット設計 5.3 の案B（8文字のペアリングコード）を実装したら、ここでもそれを使えるようにする。109文字を運ぶ手間がなくなる。

### 2.2 スマホで出さない操作

| 操作 | 理由 | 代わり |
|---|---|---|
| 参加登録（join） | 別のアカウントができ、PC と合算されない | 「PCで参加してからつないでください」と案内する |
| 退会（leave） | **PC 側も含めて**、記録がすべて消える | 「この iPhone の連携を外す」：GM の `me` と LS の `gpm:*` を消す。サーバーには何もしない |
| 改名（rename） | 頻度が低く、PC でできる | なし |
| コードのコピー | スマホから token が漏れる経路を増やさない | なし |

### 2.3 同意

- 文言は content.js の consentBox をもとに、1文だけ足す：「この iPhone の Safari でも、文字数だけを数えます。」
- 同意すると `run.setConsent({on:true})`、断ると `dismissConsent`。保存先は GM の `cv` と `cvPrompted`。
- PC で同意している人が iPhone で同意しないと、iPhone 分は v1 の `record` で `u.d`（回数）にしか入らず、`u.e`（e1 系列）には入らない【事実：add_ と record2 の違い】。その結果、e1 の Wh と改善率に iPhone 分が抜けてしまう。連携画面では「PCと同じ設定にしてください」と書いて同意を勧める。断ることもできる（7章 J2）。

### 2.4 「今日」の数字の意味

- `GM.todayE1` は `max(ローカル, サーバー＋未送信)` を返す【事実】。サーバーには PC 分も入っているので、iPhone のバッジにも**アカウント全体の今日の値**が出る（refresh の後）。PC のバッジも、PC が refresh した後は iPhone 分を含む値になる。
- 一方で `weekE1` はローカルの ed しか見ない【事実】。そのため「今週の自分」欄はその端末の分だけになる。スマホ版では見出しを「この iPhone の直近7日」に変える。

### 2.5 スマホ分の識別方針（src を付けるか）

| 案 | 内容 | サーバーの変更 | 判断 |
|---|---|---|---|
| **A（推奨）** | 何も変えない。バッチに `dv:'ip'` を付けて送る。今の `validateBatch_` は知らない項目を検査しないので無視される【事実】 | なし | 採用。v2 の有効化を遅らせずに済む |
| B | `dv` を受け付けて、日別に iPhone 分の小計 `E.i=[c,w,h]` を持ち、`state2_` の `days[].i` で返す。あわせて `BIDS_MAX` を 20→40 にする | `validateBatch_`（`dv` は `'pc'`／`'ip'` だけ許可）、`record2`（ショートカット設計の `a` と同じ扱いで小計を足す）、`state2_`、容量は1人あたり約0.7KB増える【推測】 | 管理者の貼り替えに**間に合う場合だけ**同じ回で入れる |
| C | `src:'mobile'` | ショートカット設計の SA-2 は `'web'`／`'app'` 以外を「不正なリクエスト」にする。そうなると調べ直しの結果「v2 での検証エラー」と判断され、**黙って badOut に捨てられる** | 却下。src は「測り方」（画面から読む／自己申告）の軸として残す |

- 改善率への影響：iPhone 分も同じ e1 の推定式で計算するので、PC 分と混ぜても問題はない。ただし**基準期間が終わった後に**iPhone で記録し始めると、Wh が増えて「悪化」したように見える。逆にやめると「改善」に見える（ショートカット設計 3.7 と同じ問題）。参加者が大輔1人のデモでは、画面の注記で済ませる。
- テスト（T-S5）：`dv` 付きのバッチを、今の Code.gs と、ショートカット設計の v2.1 の両方が受け付けることを確かめる。

### 2.6 PC 側の内訳表示（サーバーを変えない方法、PC 2.4.1）

- 内訳は差し引きで出す：このPC＝ローカルの `ed[日付].w`、ほかの端末＝`max(0, サーバー＋未送信 − ローカル)`。
- PC のパネルに「うち このPC 約x Wh／ほかの端末 約y Wh（目安）」の1行を足す。発表の「スマホ分も合算された」を見せるには、これで足りる。
- 注意点：PC で拡張機能を入れ直すとローカルの ed が消え、「ほかの端末」が多めに出る。「目安」と書いておく。正確な内訳が欲しくなったら B 案に進む。

---

## 3. スマホ用バッジの UI 仕様

### 3.1 位置と見た目

| 項目 | 値 |
|---|---|
| 既定の位置 | 右上。`top: calc(env(safe-area-inset-top) + 64px)`、`right: 8px`【設計値。Gemini のスマホ版ヘッダの高さは未確認】。設定で `'bottom'` にすると、入力欄の上（`bottom: calc(env(safe-area-inset-bottom) + 96px)`）に移る |
| 形 | 1行の小さな札：`● 約0.42Wh · 3回`。13px・太字・高さ32px。家電への換え算（`b-home`）はスマホでは出さない（幅が足りない） |
| 押せる範囲 | 見た目は32pxのまま、`::before` で縦44pxまで広げる |
| 送信を検知したとき | 1.1倍に拡大（今の `.up`）。`prefers-reduced-motion` では動かさない |
| ダークモード | 黄色の地＋黒の枠のまま（どちらの背景でも見分けられる） |
| 隠したとき（`show:false`） | 完全には消さず、8px の点を残す。押すとパネルが開き、「表示に戻す」を選べる（拡張のポップアップに当たる場所がないため） |
| shadow DOM | `closed` |

### 3.2 パネル（展開時）

- **ボトムシート**にする：`left/right: 8px`、`bottom: calc(env(safe-area-inset-bottom) + 8px)`、`max-height: 72dvh`、`overflow-y: auto`、`overscroll-behavior: contain`（パネルの中をスクロールしても後ろのページが動かないように）。
- 見出しは上に固定し、閉じるボタン ×（44×44px）を置く。閉じるのは ×、パネルの外のタップ（今の `pointerdown` 判定）、キーボードが出たとき（3.3）。
- 中身は上から、同意（必要なときだけ）／今日（アカウント合計＋「うち この iPhone 約x Wh」）／家電への換え算／この iPhone の直近7日／基準との比較・ティア（サーバーの state2）／チーム目標／**設定**／**診断（初めは閉じておく）**。
- 設定：PCとつなぐ・つながっている状態（ニックネームを表示）／連携を外す／くわしい推定のオン・オフ／バッジの表示／位置（上・下）／電気代の単価。
- 診断（この画面に出すだけで、どこにも送らない）：各セレクタが見つかった件数（`user-query`、`model-response`、`.ql-editor`、`.send-button`、モデル表示、停止ボタン）、読み取ったモデル・思考レベルの区分、最後に検知した方法（send／button／backup）、out・acc の件数、backoff、v1Fallback、GM API と navigator.locks が使えるか、最後の error。**文字列は表示しない。**
- 注記：「※推定値です。この iPhone の Safari で使った分だけを数えます。Gemini アプリでの利用は数えません。文字数だけを数え、本文は保存も送信もしません。」

### 3.3 キーボードが出ているとき

- 判定：`innerHeight − visualViewport.height > 150` のとき「キーボードが出ている」とみなす【設計値】。`visualViewport` の resize・scroll と `.ql-editor` の focusin・focusout を見て、rAF でまとめて処理する。
- 出ている間は、パネルを閉じる。バッジは小さな表示（点と Wh だけ、高さ24px、不透明度0.9）にして、**見えている範囲の右上**（`top = visualViewport.offsetTop + 8px`）に置く。iOS ではキーボードが出ると fixed の要素がずれるので、`transform` で位置を合わせ直す。
- 下に置く設定にしていても、キーボードが出ている間は上へ移す。送信ボタンと予測変換の行に重ならないようにするため。
- キーボードが閉じたら元の大きさと位置に戻す。

---

## 4. Safari の制約と対策

| 制約 | 影響 | 対策 | 区分 |
|---|---|---|---|
| ページの CSP・Trusted Types | content.js は `root.innerHTML` を使う。Chrome の content script は別の世界で動くので CSP を受けない【事実】。Safari の content 側でも同じかは分からない | `@inject-into content`。手順 S0 で確かめ、だめなら UI を DOM API で組み立てる関数に切り替える（ビルドの選択肢として用意しておく） | 【未確認】 |
| connect-src・CORS | ページ側から `fetch` すると、script.google.com への通信が止められる可能性がある | `GM.xmlHttpRequest` を優先（拡張側から通信する）。GAS は 302 で googleusercontent に転送するので、転送をたどれるかを S0 で確かめる | 【未確認】 |
| 7日ルール（ITP） | Safari で7日間操作がないサイトは、スクリプトが書いた保存内容が消える【推測】 | 認証と同意は GM 側に置いて生き残らせる。作業データが消えても、合計の正本はサーバーにある | 【推測】 |
| 「履歴とWebサイトデータを消去」 | LS が消える | 同上。未送信の acc と out は失われる（手順書に書く） | — |
| プライベートブラウズ／Safari のプロファイル | 保存先が別になり、拡張は許可しないと動かない | 手順書で「通常のタブで使う」と書く | 【推測】 |
| タブの破棄・裏での停止 | 裏に回ったタブはタイマーが止まる。メモリが足りなくなると、次に開いたとき読み込み直しになる | 送るのは表示中だけ。表示に戻ったら送る。確定待ちの ev は10分で捨てる（暫定の推定値は ed と acc にすでに入っている）。out は LS にあるので、読み込み直した後も同じ bid で送り直す | 【事実：background のしくみ】 |
| bfcache | 戻る・進むで復元されると、スクリプトは再実行されない | `pageshow`（`persisted`）で `onAlarm` を呼ぶ | — |
| ホーム画面の Web アプリ | Safari の拡張は動かない【推測】 | Safari のタブで使う（お気に入りに入れる） | 【推測】 |
| Gemini アプリへの自動移動 | アプリが入っていると、リンクからアプリに飛ぶ | アドレスバーに直接入力するか、お気に入りから開く | 【未確認】 |
| スマホ版の画面構成 | セレクタ・モデル表示・Enter キーの扱いが PC と違う可能性 | 診断欄で確かめて `GM_DETECT` に追記。送信ボタンを押したときの検知を主にする | 【未確認】 |
| iOS の版 | Web Locks と randomUUID は 15.4 から、AbortSignal.timeout は 16 から【推測】 | iOS 17 以上を前提にする。足りないものは代わりの実装で補う | 【推測】 |
| Userscripts アプリの設定 | 拡張を有効にし、gemini.google.com で「常に許可」、スクリプトの保存フォルダを指定する必要がある | 手順書に画面ごとの説明を載せる。更新は `.user.js` の置き換えで行う | — |

---

## 5. 実装手順（agy への作業指示）とテスト

### S0 実機での最小確認（大輔、約15分。実装より先に行う）

`mobile/smoke.user.js`（30行程度。ビルドとは別）を iPhone に置き、gemini.google.com を開いて結果を画面に出す。

| # | 確かめること | 合格の条件 |
|---|---|---|
| S0-1 | 注入されるか | 画面の右上に結果の欄が出る |
| S0-2 | shadow root に innerHTML で書けるか | 欄が崩れずに描かれる |
| S0-3 | `GM.setValue` → `getValue` | 書いた値を読み戻せる |
| S0-4 | `GM.xmlHttpRequest` で GAS へ POST | `getState2` に偽の id を送り、`{"error":...}` の JSON が返る（AUTH か「不正なリクエスト」） |
| S0-5 | 予備の `fetch` で同じ要求 | 同上（失敗してもよい。結果を記録する） |
| S0-6 | `navigator.locks`、`crypto.randomUUID`、`visualViewport` | 3つとも true |
| S0-7 | セレクタの件数 | `user-query`／`model-response`／`.ql-editor`／`.send-button`／`[data-test-id="send-button-container"]`／モデル表示の各セレクタ |
| S0-8 | 送信の前後で件数が増えるか | `user-query` と `model-response` が1ずつ増える |

S0-1〜S0-4 のどれかが不合格なら、実装を止めて本書を直す。

### S1 PC 側の受け口（extension/、PC の動作は変えない）

- background.js：1.2 の2行。
- content.js：`GPM_UI` の受け口（`hostStyle`・`extraCss`・`text`・`shadowMode`・`onMount`）。渡されなければ今と同じ値を使う。
- 合格の条件：`node --test tests/` がすべて通る。PC の Chrome で今の拡張を手で軽く確かめる（バッジ・パネル・送信の検知）。

### S2 `mobile/shim.js` と `tests/shim.test.js`

- 1.3 の表を実装する。`get` の動き（ない項目は含めない／値は作り直して返す／`null` なら全部）は、tests/background.test.js のシムと同じにする。
- テスト：get・set・remove／onChanged の通知／`storage` イベントの変換／me の GM 振り分け／GPM_LOCK で処理が順番になること／gpmFetch の打ち切り。

### S3 `mobile/build.mjs` と生成物

- 1.1 の順に連結する。生成物の先頭に「自動生成・直接編集しない」と書く。
- テスト：T-B1 `node --check` が通る／T-B2 外側の `GM` が `US` に入り、内側の `GM.CV===1` が成り立つ／T-B3 生成物に `@grant` の4行がある／T-B4 jsdom を使わない簡易の DOM の上で、偽の `chrome` なしに background の `handleAsk2` → `seal` → `flush2` が動く（record2 の偽応答を使う）。

### S4 `mobile/mobile-ui.js`

- 3章のバッジ・ボトムシート・設定・診断・キーボード追従。
- 連携のフォーム：`type=text`、`autocomplete=off`、`autocapitalize=off`、`spellcheck=false`。形式を確かめてから `run.link` を呼ぶ。
- 連携を外す：確認を1回出してから、GM の `me` と LS の `gpm:*` を消す。

### S5 スマホ版のセレクタ

- S0-7 と診断欄の結果をもとに、`extension/detect.js` の `GM_DETECT` の配列に**追記だけ**する。既存の要素の順番は変えない（PC で先に当たるものを変えない）。
- テスト：tests/detect-and-consent.test.js に、スマホ版の DOM の断片を使ったケースを足す。

### S6 結合と監査

- 生成物を作り直す。`code-auditor` で読み取り専用の監査を行う。重点は、本文が保存・送信されていないこと、token の扱い、PC への影響。

agy に渡す指示の雛形：

```
目的: extension/ の Gemini電力メーターを iPhone Safari（Userscripts アプリ）で動く単一ファイルにする。
設計書: docs/design-userscript-claude.md の 1〜5章に従う。
制約:
- 質問・回答の本文は保存も送信もしない。送るのは既存の record/record2 と同じ項目と dv:'ip' だけ。
- extension/ の変更は、background.js の2行と content.js の GPM_UI 受け口と detect.js のセレクタ追記だけ。PC での動作を変えない。
- 依存パッケージは追加しない。GM API は getValue/setValue/deleteValue/xmlHttpRequest だけ使う。
- join/leave/rename はスマホの UI に出さない。
完了の条件: node --test tests/ がすべて通る（新規の shim と build のテストを含む）。mobile/gemini-meter.user.js を作り直してコミットする。
```

### テスト（自動）

| # | 内容 |
|---|---|
| T-S1 | シムの get・set・remove が、tests のシムと同じ結果を返す |
| T-S2 | 2つのタブを想定し、同じ LS の上で handleAsk2 を並行して10回ずつ呼ぶ → ed の c が20になる |
| T-S3 | out を送っている途中で失敗 → 同じ bid で再送し、ack が一致したら out が消える |
| T-S4 | 1.6 の表の各行（v1 の旧サーバー、E1_OFF、cfg.e1=false、検証エラー、AUTH） |
| T-S5 | `dv` 付きのバッチを今の Code.gs の `validateBatch_` と `record2` が受け付ける（tests/code-gs.test.js に追加） |
| T-S6 | 同意していなければ、ev と ed に文字数が入らない（detect の F-1 をシムの上でもう一度確かめる） |
| T-S7 | GM がない環境では `gpm:me` を使い、診断欄に警告を出す |

### 実機確認チェックリスト（すべて【未確認】）

| # | 確かめること |
|---|---|
| R1 | 送信ボタンで送ったとき、ちょうど1回数える |
| R2 | 日本語入力で変換を確定した Enter では数えない |
| R3 | 候補カード・再生成・編集の扱いが PC と同じ |
| R4 | モデル（Flash・Pro）と思考レベルの区分を読み取れる（診断欄） |
| R5 | 回答が確定すると done2 が届き、Wh が増え直す |
| R6 | 回答の途中でタブを切り替える → 戻ったときに打ち切りとして確定する、または10分で消える |
| R7 | 機内モードで3回使う → オフに戻して表示する → 送られ、PC のパネルで合計が増える |
| R8 | Safari を強制終了してから開き直す → out が同じ bid で再送され、二重に数えない（サーバーの d と e を目で確かめる） |
| R9 | キーボードを出したとき、バッジが見える範囲にあり、送信ボタンに重ならない |
| R10 | ボトムシートの中をスクロールしても、後ろのページが動かない |
| R11 | 今のサーバー（v1）で連携 → 回数が PC の表示に反映される |
| R12 | v2 に貼り替えた後、パネルを開く → e1 に移り、推定 Wh が PC に合算される |
| R13 | 「Webサイトデータを消去」した後も、つながったままで同意も残っている |
| R14 | バッジを隠す → 点から戻せる |
| R15 | Gemini の普段の操作（新しいチャット、履歴、ファイル添付）が変わらない |

---

## 6. 発表デモの見せ方と、資金の訴求への接続

### 6.1 デモの台本（約90秒）

1. PC：Chrome の Gemini でバッジを見せる。「今日 約x Wh（推定）」。
2. iPhone（**事前に録画**した画面。iOS の画面収録を使う）：Safari の Gemini で、軽い質問（Flash）と重い質問（Pro＋思考）を1回ずつ送る。バッジの増え方の違いを見せる。
3. PC：パネルを開いて更新する。今日の合計が増え、「うち このPC／ほかの端末」（2.6）に iPhone 分が出る。
4. 一言：「スマホで使った分も、同じアカウントで1つの数字にまとまります。本文は数えず、文字数だけです。」

- 録画にする理由：会場の Wi-Fi、Google のログイン、iPhone の画面を映す機材への依存をなくすため。ライブで見せるのは PC 側だけにする。
- PC 側の表示が遅れないよう、録画の直後（発表の前）に iPhone でパネルを開いて送り切っておく。

### 6.2 資金の訴求（専用アプリ・全画面への接続）

| 今の形（Safari＋Userscripts） | 資金があればできること（swarm8 の推奨） |
|---|---|
| アドレスバーが見え、Safari のタブで開く必要がある | WKWebView の専用アプリで全画面表示。見た目の違いはバッジだけになる |
| 導入に5手順（アプリ・拡張の有効化・ファイルの配置・連携・同意） | TestFlight の招待リンク1本で導入できる |
| Gemini アプリでの利用は数えられない | 専用アプリを「Gemini を使う入り口」にすれば、アプリ分も同じ方式で測れる |

- **使い回せる資産**：今回の単一ファイルは、シムの `chrome.*` を `webkit.messageHandlers` に置き換えれば、WKUserScript にそのまま載せられる。推定式・検知・送信キューは書き直さない。「登録費 年12,800円（swarm8）で、今日のデモと同じ JS が全画面アプリになる」と金額と結び付けて言える。
- 見せる画面：今の Safari の画面と、全画面アプリのモックを左右に並べた1枚。
- 言っておくこと（funding-roadmap の「正直な前提」と同じ）：Gemini アプリ内部の利用データは、資金があっても取れない。

---

## 7. 未検証事項と、判断が必要な点

### 7.1 大輔の判断が要る点

| # | 論点 | 選択肢 | 推奨 |
|---|---|---|---|
| J1 | サーバーで端末を区別するか | A：変えない（`dv` は送るだけ）／B：管理者の貼り替えに、端末ごとの小計と BIDS_MAX=40 を一緒に入れる | **A**。v2 の有効化を遅らせない。内訳は PC 側の差し引き（2.6）で見せる |
| J2 | iPhone で同意を必須にするか | 必須／勧めるだけ | **勧めるだけ**。PC が同意していれば、連携画面で強く勧める（2.3） |
| J3 | 引き継ぎコードの運び方 | 109文字を自分宛てに送る／ショートカット設計の案B（8文字のペアリング）を先に作る | 発表までは**109文字**。案B を実装したら切り替える |
| J4 | デモの形 | 録画＋PC はライブ／すべてライブ | **録画＋PC はライブ** |
| J5 | PC 2.4.1（内訳の1行と「今週」の見出し）を入れるか | 入れる／入れない | **入れる**。デモの手順3に必要 |
| J6 | Userscripts アプリを iPhone に入れること | — | インストールにあたるので、大輔の許可を得てから大輔自身が入れる。S0 の前に必要 |

### 7.2 未検証事項

- Safari の content 側で、Trusted Types・CSP・CORS の制約を受けるか（S0-2、S0-4、S0-5）。
- `GM.xmlHttpRequest` が GAS の 302 転送をたどれるか。Userscripts が `@connect` を要求するか。
- Userscripts が `@inject-into`・`@noframes`・`GM.deleteValue` に対応しているか。GM の保存領域が「Webサイトデータの消去」の後も残るか。
- スマホ版 Gemini のセレクタ、モデル表示の文言、Enter キーの扱い、ヘッダの高さ（3.1 の 64px）。
- iOS の日本語入力で `isComposing` と `keyCode 229` が PC と同じに出るか。
- Safari が裏のタブをどれくらいの頻度で破棄するか。bid の押し出し（1.5）が現実に起こる頻度。
- ホーム画面の Web アプリで拡張が動かないこと。リンクから Gemini アプリに飛ぶ条件。
- iPhone 分の記録を基準期間の後に始めた場合、改善率がどれだけ動くか（2.5）。v2 を有効にした後のパイロットで確かめる。

---

2点、補足です。

- **Gemini は使っていません**：このセッションには Web 版 Gemini を操作する手段がないため、スウォームを1回も回していません。使用量（5時間枠・週間）の数字も取れていません。ルール上この報告は未完了扱いなので、この設計書を題材に1ウェーブ（Safari の制約・懐疑・発表訴求の役など）を回し直す必要があります。
- **既存のファイル**：`docs/design-userscript-claude.md`（中身は空）と `.err` は、前回の試みで残ったものとみられます。今回は指示どおり書き込みも削除もしていません。
