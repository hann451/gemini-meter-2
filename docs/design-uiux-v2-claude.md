# Gemini電力メーター UI再設計 v2 設計書（2026-12-19）

対象: `extension/content.js`、`extension/detect.js`、`extension/popup.html`、`extension/popup.js`、`userscript/gemini-meter.user.js`（今回指摘があったのは iPhone の userscript 版）
前提: `docs/design-uiux-swarm-20261219.md`（静かな計器）の操作感は引き継ぐ。ただし「信号色を使わない」「省エネを色や絵で示さない」の2原則は、実機フィードバックに合わせてこの v2 で撤回する。

---

## 0. 指摘の原因（コードで確認済み）

| # | 指摘 | 原因 |
|---|---|---|
| 1 | 「×23」が分からない | 中身は `GE.estimate({model:'pro', think:'high'}).w / BASE_MWH` = 5443 mWh ÷ 241 ≒ 22.6。何を1とした倍率かが画面のどこにも書いていない。パネルの「標準比」も同じで、「標準」が何かを説明していない |
| 2 | スマホ充電48%が疑わしい | `homeOf()` は代表値 7.3 Wh ÷ 15 Wh = 48.7% だけを計算している。推定の幅 0.96〜40 Wh は換算に入っていない。幅で換算し直すと 6%〜2.7回分で、40倍の開きがある。「48%」という2桁の精度は、推定の中身に見合っていない |
| 3 | 無機質 | 前回のスウォーム設計で、黄色のベタ塗り・葉の色・アイコンをほぼ使わないことにした（葉色は省資源の1行だけ） |
| 4 | 生成中の手応えがない | 送信時は `pulse()` で 240ms 拡大するだけ。生成の完了（done2）は表示に反映していない |
| 5a | 「Neon 高」なのに「Pro・Deep Think」と出る | `parseModelAndThink` は「高」を `LEVEL_RULES` で `think:'high'` に変換する。`modeLabel()` は `high` を userscript では「Deep Think」、拡張版では「深い思考」と表示する。Neon も `pro` にまとめているので「Pro」と出る。画面に出ていた元の表示名は捨てている |
| 5b | 警告と倍率が食い違う | 倍率は「今のモード」から計算している。一方 `modelWarn` は「過去7日間の記録で、モデル不明が50%以上」を条件にしている。見ている対象が違う。さらに `GE.qmask` は手動記録（manual）にも `Q.MODEL` を立てるため、手動記録も「モデル不明」に数えられ、警告が出やすくなっている |
| 追加 | 拡張版の致命的バグ | `content.js:302` が `GM_DETECT.readModelAndThink()` を呼んでいるが、`extension/detect.js` ではこの関数が `watchGemini` の中のローカル関数で、`GM_DETECT` から呼べない。拡張版の e1 モードでは `drawE1()` が TypeError で止まり、800ms ごとの `modeTimer` でも毎回例外が出ているはず（userscript 版は `GM_DETECT` に生えているので問題ない） |

---

## 1. 倍率の表し方

### 方針
「×23」という記号をやめて、「何の何倍か」を文章で示す。基準は「軽い質問」（Flash・思考なし・短い質問 ≒ 0.24 Wh）に統一する。

### 文言案の比較

| 案 | バッジ表示 | 評価 |
|---|---|---|
| A（現行） | `×23` | 何の倍率か分からない（今回の指摘） |
| B | `1回 ≒ 5.4 Wh` | 正確だが、Wh に馴染みのない人は大きさがつかめない |
| C | `標準の23倍` | 「標準」の中身が分からない |
| **D（採用）** | **`軽い質問の23倍`** | 基準が言葉で書いてあり、一度読めば分かる。9〜10文字で iPhone 幅にも収まる |
| E | `1回で軽い質問23回分` | 分かりやすいが長く、44px のバッジに収まらない |

**採用理由**: D は基準と倍率を一言で伝えられる。詳しい定義（0.24 Wh、Flash・思考なし）はパネルに書く。

### 表示ルール

| 倍率 m | バッジ表示 |
|---|---|
| 未同意 | `タップして計測を開始` |
| m < 1.5 | `軽い質問なみ` |
| 1.5 ≤ m < 10 | `軽い質問の3.2倍`（小数1桁） |
| m ≥ 10 | `軽い質問の23倍`（整数） |
| モード不明 | `今日の平均 15倍`（今のモードではなく平均であることを書く） |

- バッジは2行にする（高さ 44px のまま）
  - 上段: 「軽い質問の **23** 倍」（数字だけ 17px/700、それ以外は 12px）
  - 下段: 「今日 約7.3 Wh・2回」（11px、`--sub`）
- パネルの見出しは「**Neon 高** は 軽い質問の **約23倍**」にする。直下に定義文「軽い質問 = Flash・思考なし・短い質問1回 ≒ 0.24 Wh」を置く
- **対数ゲージ**: 定義文の下に、幅いっぱいの細いバー（高さ 6px）を置く。位置は `log10(m)/2` で決める（×1 が左端、×10 が中央、×100 が右端）。目盛りは「軽い」「×10」「×100」の3つだけ。倍率の数字が苦手な人も、位置で桁を読み取れる

---

## 2. 省エネ・省資源テーマの見せ方

### コンセプト「陽だまりの計器」
旧版の黄色いピルを、日光（エネルギー）の色として戻す。葉色は「効率のよさ」を表す差し色に限定する。赤は使わない。罪悪感をあおる表現もしない。

### カラートークン

```css
/* ライト */
:host{
  --sun:#FFD43B;        /* バッジ地（旧 #ffd41f を少し柔らかく） */
  --sun-edge:#E0B400;   /* バッジ枠 1.5px */
  --sun-ink:#1F1A08;    /* バッジ文字（コントラスト約13:1） */
  --paper:rgba(255,251,234,.92); /* パネル地。白ではなく生成り */
  --ink:#22201A; --sub:#6B6450;
  --line:rgba(34,32,26,.12);
  --leaf:#2F7D4F;       /* 効率・省資源（生成り地で約5:1） */
  --leaf-soft:#E3F1E6;  /* 省資源カードの地 */
  --amber:#B7791F;      /* 重いモード（警告ではなく「濃い」の意味） */
  --gauge:linear-gradient(90deg,#7CCB93 0%,#FFD43B 50%,#E8A33A 100%);
}
/* ダーク（iPhoneダークでまぶしくしない） */
@media (prefers-color-scheme:dark){:host{
  --sun:#2B2612;        /* 黒ではなく暗い琥珀 */
  --sun-edge:#F5C518;   /* 黄色は枠と数字に回す */
  --sun-ink:#FFE58A;
  --paper:rgba(27,26,21,.92);
  --ink:#F1ECDD; --sub:#B3AB93;
  --line:rgba(241,236,221,.14);
  --leaf:#7CCB93; --leaf-soft:rgba(124,203,147,.12);
  --amber:#F0B35A;
  --gauge:linear-gradient(90deg,#5FAF7A 0%,#E9C23A 50%,#E39A3A 100%);
}}
.badge{background:var(--sun);color:var(--sun-ink);border:1.5px solid var(--sun-edge);
  border-radius:999px;min-height:44px;padding:5px 14px 5px 10px;
  box-shadow:0 2px 10px rgba(120,90,0,.18)}
.panel{background:var(--paper);-webkit-backdrop-filter:blur(16px) saturate(150%);backdrop-filter:blur(16px) saturate(150%)}
.eco{background:var(--leaf-soft);color:var(--leaf);border-radius:14px;padding:10px 12px}
```

### モチーフ
- **ロゴ「葉＋稲妻」**: 葉の葉脈を稲妻の形にした線画1個（24×24、stroke 1.8）。置くのはバッジ左端の 18px とパネル見出しの2か所だけ
  - 倍率 < 3 のときは線色 `--leaf`、それ以上は `--sun-ink` のまま。色の変化はこの1段階だけにする
- **対数ゲージ**: 緑→黄→琥珀の3色グラデーション。現在位置の印は 10px の円で、`--ink` の枠をつける
- **省資源カード**: 冷却水・CO2 の1行を `.eco` の地に入れ、水滴と葉のアイコン（14px の線画）をつける

### 啓発ポスターにしないための条件
1. 標語を出さない（「節約しましょう」「地球のために」「もったいない」は禁止のまま）
2. 地球・動物・しおれる葉などの擬人化や、悪化を表す演出をしない
3. 赤・点滅・振動（vibrate）を使わない。重いモードは琥珀色で示し、「濃い」という意味に留める
4. モチーフは1画面に2か所まで（ロゴ＋省資源カード）
5. 褒める演出（紙吹雪・バッジ獲得）をしない。改善の表示は数値と1行の文章だけにする

---

## 3. 換算カードの再設計

### 原則
- 代表値だけを大きく出さない。**幅（lo〜hi）で換算し、言葉で丸める**
- 換算を4つ同じ重さで並べない。主役は1つ（スマホ）、2番手は電気代（線形で分かりやすい）。エアコンと照明は「くわしく」の中に移す

### 表示例（今日 約7.3 Wh、幅 0.96〜40 Wh の場合）

```
今日の推定  約 7 Wh            ← 2桁目は四捨五入。幅が10倍を超えたら有効数字1桁
├───●──────────┤  1〜40 Wh の幅   ← 対数スケールの幅バー。● が代表値
スマホの充電   およそ半分ほど
               （少なめなら1割未満、多めなら3回分弱）
電気代         約0.2円（0.03〜1.2円）
```

### スマホ換算を言葉で丸める（`homeOf` に `phoneWords(ratio)` を追加）

| ratio = Wh/15 | 表示 |
|---|---|
| < 0.1 | 1割未満 |
| 0.1〜0.35 | 4分の1ほど |
| 0.35〜0.65 | 半分ほど |
| 0.65〜1.3 | 1回分ほど |
| ≥ 1.3 | 約N回分（整数） |

- 幅の両端（lo/hi）にも同じ丸めを使う
- hi/lo が10以上のときは、本文の前に「幅が大きい推定です」と小さく添える

### 注記（カード下、10.5px）
> スマホ1回分 = 15 Wh（一般的なスマホ電池の容量。充電ロスは含めない）。データセンター側の推定で、端末の電池は減りません。

最後の一文は、「自分のスマホの電池が48%減った」という誤解を防ぐためのもの。

---

## 4. アニメーション仕様（生成中→確定→増分表示）

### 4.1 生成中の検知に使える信号

| 信号 | 場所 | 用途 |
|---|---|---|
| 開始 | `hit()` → `onAsk2(eid, how, f)`（e1）／`onAsk(how)`（v1） | 生成中の表示を開始し、その時点の「今日の合計 w」を控える |
| 進行 | `startOutputWatch` の1秒ごとの処理（`isStopVisible()`、`inspectResponse()` の `outChars`） | 任意（P1）。`onGenTick(eid, outChars)` を追加して、数字が揺れる範囲を狭める |
| 確定 | `finish(partial)` → `onDone2(eid, payload)` → `handleDone2` が `ev[eid]` を削除 | 「`ev[eid]` が消えた」ことを確定とみなす（拡張版は background 経由で storage に反映される） |
| 打ち切り | `payload.partial === true`（会話の移動、180秒／Deep Research は600秒の上限） | ポップさせず、控えめに表示する |
| v1／backup | 出力の監視はしていない | 揺れる表示はせず、送信した時点で「+0.24 Wh」を確定表示する |

**追加するフック**（`watchGemini` の opts）: `onGenStart(eid, mode)`、`onGenTick(eid, {ja,other})`（P1）、`onGenEnd(eid, {partial})`。`finish()` と、同意を取り消したときの `clearInterval` の経路でも、必ず `onGenEnd` を呼ぶ。

**増分の値**: `handleDone2`（userscript）と background の done2 処理で、`lastDone = {eid, w: finalEst.w, partial, t}` を保存する。UI は storage の変化で受け取る。合計の差分から逆算すると、同時に複数生成していたときに値が混ざるので、この方式にする。

### 4.2 タイムライン

| 段階 | 内容 | 時間・イージング |
|---|---|---|
| ①開始 | バッジ下段が「この質問 **?.? Wh**」に切り替わる。ロゴの葉がゆっくり明滅する（opacity .55↔1） | 切替 160ms ease-out、明滅 1600ms ease-in-out infinite |
| ②揺れる数字 | 数字が `[lo, hi]`（今のモードの `GE.estimate` の幅）の中で対数一様にランダムに変わる。P1 では `onGenTick` の途中推定を中心に ±40% → ±15% へ狭める | 更新は 70ms ごと。20秒を過ぎたら 200ms ごと、`document.hidden` の間は停止（省エネのテーマに合わせる） |
| ③確定ポップ | 確定値を表示 → scale 0.92→1.08→1 | 320ms `cubic-bezier(.34,1.56,.64,1)` |
| ④増分チップ | バッジのすぐ下に「**+2.5 Wh**」を出す（地は `--leaf-soft`、文字は `--leaf`） | 入場 200ms ease-out（translateY 6px→0、opacity 0→1）、2200ms 表示、退場 280ms ease-in（translateY -8px、opacity→0） |
| ⑤合計に合流 | 下段が「今日 約9.8 Wh・3回」に戻り、カウントアップする | 400ms `cubic-bezier(.16,1,.3,1)` |
| 打ち切り時 | ③を省略する。チップは「+約2.5 Wh（途中まで）」、文字色は `--sub` | 入場・退場は④と同じ |

- **振れ幅の制限**: 表示は常に `sig2`（有効数字2桁）、幅は `min-width:4.5ch` と `tabular-nums` で固定し、レイアウトがずれないようにする。上下の揺れ（translate）は入れない（揺れるのは数字だけ）
- **同時に複数生成**: 実行中の eid を Set で管理し、Set が空でない間は揺れ続ける。チップは1つにまとめ、「+3.1 Wh（2件）」のように合算する
- **reduced-motion**: 揺れる数字は出さず「計測中…」を固定表示し、明滅もしない。確定時は opacity 120ms で切り替えるだけ（ポップもチップの移動もなし）。チップは 2200ms 表示したあと即座に消す
- **入力を妨げない**: host とチップは `pointer-events:none`（押せるのはバッジだけ）。アニメーションは transform と opacity だけで、ループの中でレイアウトを読まない。タイマーは1本に集約し、`stale` か eid が空になったら止める
- **読み上げ**: 揺れている数字は `aria-hidden="true"`、バッジは生成中 `aria-busy="true"`。確定時だけ `aria-live="polite"` の要素に「この質問 約2.5 Wh。今日 約9.8 Wh」を入れる

---

## 5. パネルの情報整理

| 順 | セクション | 残すもの | 外すもの・移すもの |
|---|---|---|---|
| 1 | 今日 | 約N Wh、幅バー、回数 | — |
| 2 | 今のモード | 「Neon 高 は 軽い質問の約23倍」、定義1行、対数ゲージ、導線ピル（×5以上） | `avgMultNote` →「くわしく」へ |
| 3 | 身近な換算 | スマホ（言葉＋幅）、電気代 | エアコン・LED →「くわしく」へ |
| 4 | 省資源 | 冷却水・CO2（`.eco` カード、出典つき） | — |
| 5 | 今週の自分 | 7日バー、基準比、ティア | — |
| 6 | チーム | 現状のまま | — |
| 7 | くわしく（`<details>`） | 推定のしくみ、今日の平均倍率、エアコン／LED換算、過去7日間のモデル不明件数 | — |
| 8 | 設定・注記 | 現状のまま | — |

**警告の出し分け**
- ヒーロー部（2の位置）: **今のモードを読めないときだけ**「今のモードを読み取れていません。今日の平均（軽い質問の15倍）を表示しています」と出す
- 過去の記録の話は「くわしく」に移す: 「この7日間のうち n回はモデルが分からず、幅を広めに計算しました」。「読み取れていません」という言い方は使わない

---

## 6. 表示名バグと警告の食い違いの直し方

1. **元の表示名を残す**（`detect.js` の `parseModelAndThink`、userscript も同じ）
   - 戻り値に `label`（ページのボタン表示を空白整理して20文字まで）と `via: 'tool'|'level'|'keyword'|'default'` を**追加**する。既存の `model`／`think` はそのまま残し、推定係数（FV e1）は変えない
2. **`modeLabel()` を直す**
   - `label` があればそれを表示する（例「Neon 高」）
   - `via==='level'` なら「思考レベル 高」と表示し、「Deep Think」「深い思考」は使わない。「Deep Think」は `via==='tool'` のときだけ表示する
3. **表示名を送らない**（プライバシー）
   - `hit()` の `{ ...readModelAndThink(), inChars, files }` は展開代入なので、追加した `label` が ev と送信データに混ざってしまう
   - `{ model: mt.model, think: mt.think, inChars, files }` のように明示的に組み立てる。`arm()` の `feat` も同様（拡張版 `detect.js:325,353`、userscript の 1530・1560 行付近）
4. **拡張版の TypeError**: `readModelAndThink(doc)` を `GM_DETECT` のメソッドに移し、`watchGemini` 内のローカル関数はそれを呼ぶだけにする（userscript と同じ構造にそろえる）
5. **手動記録を「モデル不明」に数えない**: `common.js` の `weekE1` と userscript の同じ集計で、`modelUnk += qm[0] - (d.man||0)` に変える
6. **係数の確認（別PRにする）**: 「Neon 高」（思考レベル高）が Deep Think と同じ `think:'high'`（代表4000トークン）として扱われていることが、×23 の主な原因。レベル高を `std` と `high` の中間にするかどうかは FV とサーバー係数の同期が必要なので、UI の PR には含めない。設計メモとして残す

---

## 7. 実装チェックリスト

### `extension/detect.js`
- [ ] `GM_DETECT.readModelAndThink(doc)` を追加し、ローカル関数から委譲する
- [ ] `parseModelAndThink` に `label`／`via` を追加する
- [ ] `arm()`／`hit()` の feat を明示的に組み立て、label を除外する
- [ ] opts に `onGenStart`／`onGenEnd`（`partial`）／`onGenTick`（P1）を追加し、`finish` と同意取り消しの経路で必ず `onGenEnd` を呼ぶ

### `extension/content.js`
- [ ] トークンを §2 の値に入れ替え、バッジを2行化し、葉＋稲妻のSVGを入れる
- [ ] `fmtMult` を `multWords(m)`（§1 の表示ルール）に置き換える
- [ ] `modeLabel` を label／via 対応にする
- [ ] 対数ゲージと幅バーを作る
- [ ] 換算を「スマホ＋電気代」の2つにし、言葉で丸めて幅を併記、注記を追加する
- [ ] エアコン／LED、平均倍率、過去7日のモデル不明件数を「くわしく」の `<details>` に移す
- [ ] `modelWarn` の条件を「今のモードが不明」に変更する
- [ ] 生成中の状態機械（実行中 eid の Set、揺れ用タイマー1本、hidden で停止）を作る
- [ ] storage の `lastDone` を受けてポップとチップを出し、合計をカウントアップする
- [ ] reduced-motion と aria-live の分岐を入れる

### `extension/background.js`
- [ ] done2 処理で `lastDone = {eid, w, partial, t}` を保存する

### `extension/home.js`
- [ ] `phoneWords(ratio)` と `homeRange(lo, hi)` を追加する（既存の `homeOf` は残す）

### `extension/common.js`
- [ ] `weekE1` の `modelUnk` から手動記録を除く

### `extension/popup.html`／`popup.js`
- [ ] トークンを同期する（ライト地 `#FFFBEA`、葉 `#2F7D4F` など）
- [ ] 換算4項目を2項目＋幅＋注記に変え、エアコン／LED は `<details>` に移す
- [ ] `modelWarn` を削除し、「くわしく」側の件数表示だけにする（ポップアップには「今のモード」がないため）
- [ ] 倍率の文言を `multWords` に統一する

### `userscript/gemini-meter.user.js`
- [ ] 上記の detect／content／home／common の変更をすべて移植する（`modeLabel` の `'Deep Think'` も直す）
- [ ] `handleDone2` で `lastDone` を `db.set` する
- [ ] `startWatcher` に `onGenStart`／`onGenEnd` を接続する
- [ ] iPhone ダークで、バッジがノッチ下 safe-area に重ならないことと、44px であることを確認する
- [ ] `@version` を上げる

### テスト（`userscript/test-estimator.mjs` などに追加）
- [ ] `parseModelAndThink('Neon 高')` → `{model:'pro', think:'high', via:'level', label:'Neon 高'}` になる
- [ ] `modeLabel` の結果に「Deep Think」が含まれない
- [ ] feat に `label` キーが入らない
- [ ] `phoneWords` の境界値（0.1／0.35／0.65／1.3）
- [ ] 手動記録だけの週で `modelUnkRate` が 0 になる
- [ ] 拡張版の e1 で `drawE1` が例外なく描画される

---

**Geminiスウォームについて**: このセッションにはブラウザ操作ツールがなく、web版 Gemini を動かせなかったため、ウェーブは回していません。使用量（5時間枠・週間）も取得できていません。AGENTS.md の基準ではこの報告は未完了扱いになるので、別のチャットで役割分担した検証ウェーブ（色のコントラスト、文言、アニメーションの体感）を回すことをおすすめします。指示どおりファイルには書き込んでいません。既存の空ファイル `docs/design-uiux-v2-claude.md` もそのままです。
