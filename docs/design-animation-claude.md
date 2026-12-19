I've read the code and am writing the spec now. One note: it reflects what is in the code today (the badge clips anything outside its edges, tests forbid `Math.random` and some old animation names, and the leaf drawings differ between the two files).

# gemini-meter-private 追加アニメーション設計（2026-12-19）

対象：`extension/content.js`、`userscript/gemini-meter.user.js`

## 0. 前提（実装を読んで確認したこと）

- **バッジは画面の右上に固定**されています（拡張は `top:72px`、userscript は `top:56px`）。`.badge` には `overflow:hidden` が付いているので、**バッジの外に飛ぶ葉はバッジの中に置けません**。`.badge-wrap`（`position:relative`）の子として置きます。
- **ロゴの作りが2つのファイルで違います。**
  - 拡張：`<svg class="logo">` の中に、葉の輪郭と稲妻のパスがそれぞれ1本ずつあります。稲妻は線だけです。
  - userscript：`<span class="logo">` の中に svg があり、葉の輪郭・葉脈・塗りの稲妻の3本です。
  - 両方とも `<span class="lg">` で包み、`<g class="lf">`（葉）と `<g class="bt">`（稲妻）に分けます。拡張側も span で包む形にそろえます。
- **テストの制約**（`tests/ui-v2.test.js`）：`Math.random` は使えません。`gm-gen-ring|gm-blink|gm-vein|gm-slot|gm-sheen|gm-float-up` も使えないので、新しいアニメーション名はこれらと重ならないようにします。
- 「静かにした効果」の方針（65ec193）は守ります。変形量は小さく、動かすのは transform と opacity だけです。色の変化は 1 回だけの transition に限ります。

---

## 1. 導線ピル「モデルを切り替える」を削除

**削除の範囲**：ピルが関わるコードはすべて消します。`guideNote` はピルのボタンからしか設定されないので、一緒に消します。

| 箇所 | content.js | user.js |
|---|---|---|
| フォーカスリングのセレクタから `.guide`/`.guide-x` を外す | L25 | L1737 |
| `.guide-row`/`.guide`/`.guide-x` の CSS | L52–56 | L1770–1774 |
| reduced-motion の transition 一覧から `.guide` を外す | L124 | L1852 |
| HTML の `.guide-row` | L146–149 | L1878–1880 |
| パネル内の `<span data-f="guideNote">` | L178 | L1924 |
| `const guideRow` | L238 | L2007 |
| `GUIDE_MULT/GUIDE_MAX`、`guideShown…guideNote`、`updateGuide`、`guideBtn`/`guideX` のハンドラ | L333–360 ※L336 の `const gen = …` は残す | L2061–2068、L2428–2445 |
| `updateGuide(...)` の呼び出し | L538、L651 | L2652、L2753 |
| `f('guideNote')…` | L548–549、L654 | L2655–2656、L2755 |
| `guideRow.hidden = true` | L849（onGenStart）、L1019（handleStale） | 同様の箇所 |

- `GM_DETECT.parseModelAndThink` はほかの箇所でも使っているので残します。
- **テスト**：`ui-v2.test.js:243` の `assert.match(content, /モデルを切り替える ›/)` を次の形に置き換えます。content と userscript の両方に適用します。
  ```js
  for (const src of [content, userscript]) {
    assert.doesNotMatch(src, /モデルを切り替える|guide-row|guideBtn|guideX|GUIDE_MULT|updateGuide|guideNote/);
  }
  ```
- README や docs に「切り替える」導線の説明が残っていれば、`grep -rn "切り替える\|導線" README.md extension/README.md` で拾って消します。

---

## 2. 待機中：葉がふわっと浮く

**方針**：「浮いている」と気づくかどうかぎりぎりの揺れにします。稲妻は葉と一緒に動かし、単独では動かしません。待機中の稲妻は「休んでいる電気」という扱いです。

```css
.lg{display:inline-flex;width:18px;height:18px;flex-shrink:0;position:relative}
.lg svg{width:100%;height:100%;overflow:visible}
.lg .lf-all{transform-box:view-box;transform-origin:50% 88%} /* 拡張: 葉の付け根(12,21) */
/* userscript は付け根が(5,19)なので transform-origin:21% 79% */
.badge.idle .lg .lf-all{animation:gm-leaf-sway 6400ms cubic-bezier(.45,0,.55,1) infinite alternate}
@keyframes gm-leaf-sway{
  0%  {transform:translateY(0)      rotate(-3deg)}
  50% {transform:translateY(-1.2px) rotate(0deg)}
  100%{transform:translateY(-.4px)  rotate(3.5deg)}
}
```
- `lf-all` は葉と稲妻をまとめた `<g>` です。稲妻だけを動かしたい生成中のために、内側の `g.bt` は別にしておきます。
- **周期**は 6.4s の往復で、1往復 12.8s です。呼吸より遅くして、目の端で気にならないようにします。
- **変形量**は Y 方向に最大 1.2px、回転は ±3.5° です。18px のアイコンなので、それより大きく揺らすと震えているように見えます。
- **`.idle` を付ける条件**（JS で付け外し）：生成中でない、`document.hidden` でない、入力のあと 5 秒以上たっている、の 3 つです。パネルを開いている間は揺らしたままで構いません。
- **電池への配慮**
  - 動くのは 18px の合成レイヤー 1 枚だけです。`will-change` は付けません。常時昇格させるとメモリを使い続けるためです。
  - タブが裏に回ったら、`visibilitychange` で `.idle` を外して止めます。
  - 入力中はアニメーションを止めます。`document` に passive な `input`/`keydown` のリスナーを 1 つ置き、`.idle` を外して 5s のタイマーを1本だけ張り直します。
  - **長時間放置した場合**：最後の入力から 10 分たったら `.idle` を外し、葉を完全に止めます。次に入力・ポインタ操作・visibility の復帰があれば戻します。止まっていても「眠っている葉」に見えるので違和感はありません。

---

## 3. たまに風で葉が飛ばされる

**演出**：バッジの葉が風で「くっ」と傾き、ばねのように戻ります。同時に、**小さな子葉（本体の 0.6 倍）が1枚ちぎれて左へ流れ、消えます**。本体の葉は飛ばさずバッジに残します。ロゴが消えると表示の不具合に見えるためです。

### 3.1 DOM
```html
<div class="badge-wrap">
  <button class="badge">…</button>
  <span class="leaf-fly" aria-hidden="true" hidden><svg viewBox="0 0 24 24"><path d="(葉の輪郭だけ・稲妻なし)"/></svg></span>
  <div class="chip">…</div>
</div>
```
- `.leaf-fly` は `.badge-wrap` を基準にした絶対配置です。初期位置をロゴの中心に合わせます（拡張：`left` 側から 10px＋9px、`top:50%`）。`pointer-events:none` を付けます。

### 3.2 CSS
```css
.leaf-fly{position:absolute;top:50%;left:13px;width:11px;height:11px;margin-top:-5.5px;pointer-events:none;opacity:0;z-index:1}
.leaf-fly svg{width:100%;height:100%;fill:var(--leaf-soft);stroke:var(--leaf);stroke-width:2}
.leaf-fly.go{animation:gm-leaf-drift 1900ms linear forwards}
@keyframes gm-leaf-drift{
  0%  {opacity:0;  transform:translate(0,0)        rotate(0)}
  8%  {opacity:1;  transform:translate(-6px,-4px)  rotate(-30deg); animation-timing-function:cubic-bezier(.3,.6,.5,1)}
  45% {opacity:.95;transform:translate(-52px,-10px) rotate(-150deg);animation-timing-function:cubic-bezier(.4,0,.6,1)}
  75% {opacity:.7; transform:translate(-92px,6px)   rotate(-230deg)}
  100%{opacity:0;  transform:translate(-128px,18px) rotate(-320deg)}
}
/* 本体の傾き→ばね戻り */
.badge.gust .lg .lf-all{animation:gm-leaf-gust 900ms both}
@keyframes gm-leaf-gust{
  0%  {transform:rotate(0)}
  25% {transform:rotate(-14deg) translateX(-.5px);animation-timing-function:cubic-bezier(.34,1.56,.64,1)}
  100%{transform:rotate(0)}
}
```
- **経路**：右から左へ吹く風です。バッジが画面右端にあるので、葉はページの内側へ流れます。水平に最大 128px 進み、縦は −10〜+18px に収めます。ヘッダー帯の高さを外れないようにして、本文の読み位置には入らないようにしています。軽い上昇と下降で「ひらり」とした動きを出します。
- **戻り方**：飛んだ子葉は戻らず消えます。本体の葉はばね（cubic-bezier(.34,1.56,.64,1)）で 900ms かけて戻り、その後 `.idle` の揺れに合流します。
- **合計時間**：1.9s。終わったら `.leaf-fly` を `hidden` に戻し、`.gust` を外します。後片付けは `setTimeout(…,1950)` で 1 回だけです。

### 3.3 頻度とスケジューラ（`Math.random` は使わない）
```js
const GUST_GAPS = [170, 230, 195, 260, 215]; // 秒。決め打ちの数列を順に回す
let gustTimer = 0, gustIdx = 0, gustCount = 0, lastInputT = 0, lastScrollT = 0;
const GUST_FIRST = 120e3, GUST_MAX_PER_PAGE = 8;
const canGust = () =>
  !reduced() && !document.hidden && !stale && gen.eids.size === 0 &&
  !open && !chipState.visible && !badge.matches(':hover,:focus-within') &&
  Date.now() - lastInputT > 15e3 && Date.now() - lastScrollT > 4e3 &&
  gustCount < GUST_MAX_PER_PAGE;
const scheduleGust = ms => {
  clearTimeout(gustTimer);
  if (document.hidden || stale) return;  // 裏に回ったら予約しない（復帰時に再予約）
  gustTimer = setTimeout(runGust, ms);
};
const runGust = () => {
  if (!canGust()) { scheduleGust(60e3); return; }  // 条件が合わなければ60秒後に再確認するだけ
  gustCount++;
  fly.hidden = false; fly.classList.remove('go'); void fly.offsetWidth; fly.classList.add('go');
  badge.classList.add('gust');
  setTimeout(() => { fly.classList.remove('go'); fly.hidden = true; badge.classList.remove('gust'); }, 1950);
  scheduleGust(GUST_GAPS[gustIdx++ % GUST_GAPS.length] * 1000);
};
scheduleGust(GUST_FIRST);
```
- **頻度**：初回は読み込みの 2 分後です。その後は 170〜260s おきで、1 時間に 15〜20 回が上限になります。1 ページで最大 8 回とし、上限に達したらそれ以上は吹かせません。「たまに」に収めるための上限です。
- **うるさくしない条件**（すべて `canGust` に入れています）：生成中・パネル表示中・チップ表示中・ホバー中またはフォーカス中・**入力から 15s 以内**・**スクロールから 4s 以内**（読んでいる最中）・タブが裏・reduced-motion のときは吹かせません。
- **タイマー**：常に `setTimeout` が 1 本だけで、`setInterval` は使いません。`visibilitychange` で裏に回ったら `clearTimeout`、表に戻ったら `scheduleGust(60e3)` で予約し直します。`handleStale` でも `clearTimeout` します。
- `lastScrollT` は `document` の `scroll` を `{capture:true, passive:true}` で拾い、`Date.now()` を代入するだけです。重い処理は入れません。

---

## 4. 計算中：可愛いけれど電気を使っていると伝わる表現

**比喩**：葉が電気を「ちゅうちゅう吸っている」様子にします。光の粒が葉に吸い込まれ、稲妻がときどきチカッと灯り、葉は飲むように小さく伸び縮みします。消費を責める表現（枯れる、しおれる）は使いません。

### 4.1 3つの要素
```css
/* (a) 稲妻: 生成中は色を温かい黄に変え（1回だけのtransition）、たまにチカッと光る */
.lg .bt path{transition:stroke 300ms ease-out,fill 300ms ease-out}
.badge.gen .lg .bt path{stroke:#FFE58A}            /* userscriptは fill:#FFE58A */
.badge.gen:not(.gen-det) .lg .bt{animation:gm-bolt-zap 1700ms steps(1,end) infinite}
@keyframes gm-bolt-zap{0%,100%{opacity:.6} 6%{opacity:1} 12%{opacity:.6}}  /* 約0.6Hz・1回あたり約200ms */

/* (b) 葉がひと口ずつ飲む: 付け根を軸に縦へわずかに伸び縮み */
.badge.gen .lg .lf-all{animation:gm-leaf-sip 1100ms cubic-bezier(.45,0,.55,1) infinite}
@keyframes gm-leaf-sip{0%,100%{transform:scale(1,1)} 40%{transform:scale(.96,1.05)} 70%{transform:scale(1.02,.98)}}

/* (c) 光の粒が吸い込まれる: .lg の疑似要素2つ。バッジ内側（ロゴ右下＝文字側）から葉の中心へ */
.lg::before,.lg::after{content:"";position:absolute;left:50%;top:50%;width:3px;height:3px;margin:-1.5px;border-radius:50%;background:#FFE58A;opacity:0;pointer-events:none}
.badge.gen.gen-warm .lg::before{animation:gm-mote-in 1400ms cubic-bezier(.55,0,.8,.4) infinite}
.badge.gen.gen-warm .lg::after {animation:gm-mote-in 1400ms cubic-bezier(.55,0,.8,.4) 700ms infinite;--mx:9px;--my:-7px}
@keyframes gm-mote-in{
  0%  {opacity:0; transform:translate(var(--mx,10px),var(--my,8px)) scale(1)}
  20% {opacity:.9}
  100%{opacity:0; transform:translate(0,0) scale(.2)}
}
```
- 粒はバッジの内側（ロゴと文字の間、8px のすき間）だけで動きます。`overflow:hidden` に切られても構わない位置です。
- **段階**：今の表示の段階にそのまま合わせ、新しい閾値は作りません。
  - 0〜3s（「計算中…」）：稲妻の色変化と葉の伸び縮みだけ。
  - 3s 以降（「考え中 n秒」）：`.gen-warm` を付けて光の粒を足す。`renderGenSub` の `elapsed > 3000` の分岐で付けます。
  - 12s 以降（`gen-slow`）：何も足しません。
- **偽の精密さを避ける**
  - アニメーションの速さ・粒の数・光り方は、**Wh・倍率・経過秒数に比例させません**。段階は「表示している文言」と同じ 2 段だけです。
  - 「この質問 約◯Wh」に切り替わった後（`gen-det`）は、チカッを止めて稲妻を黄色で点けたままにします。粒も止めます。数字が出ているところで動きが量を語らないようにするためです。
  - テストで「アニメーションの duration を JS から書き換えていない」ことを確認します（`style.animationDuration` を含まないこと）。
- **終わるとき**：`.gen` が外れると、稲妻は 300ms で白に戻ります。葉の伸び縮みは途中で止まると跳ねて見えるので、`.gen` を外した次の 1 フレームで `.idle` を付け直します。sway は 0% から始まるので、見た目の差は 1px 以内に収まります。既存の `gm-pop` と確定チップはそのまま使います。
- **生成中は待機の演出を止める**：`onGenStart` で `.idle` と `.gust` を外し、`.leaf-fly.go` を止めます（`hidden=true`）。

### 4.2 reduced-motion
```css
@media(prefers-reduced-motion:reduce){
  .badge.idle .lg .lf-all,.badge.gust .lg .lf-all,.badge.gen .lg .lf-all,
  .badge.gen .lg .bt,.lg::before,.lg::after{animation:none}
  .lg::before,.lg::after{opacity:0}
  .leaf-fly{display:none}
  .lg .bt path{transition:none}
}
```
- 動きはすべて止めます。**稲妻を黄色にする色の変化だけは残します**。動きがなくても「電気を使っている」と伝わる、静的な手がかりです。文言の「計算中（n秒）」は今のままです。
- JS 側でも `canGust()` が `reduced()` で false を返すので、二重に止まります。

---

## 5. 名前と JS のつなぎ方まとめ

- **新しいクラス**：`.lg`、`.lf-all`、`.bt`、`.idle`、`.gust`、`.gen-warm`、`.leaf-fly(.go)`
- **新しいアニメーション名**：`gm-leaf-sway`、`gm-leaf-gust`、`gm-leaf-drift`、`gm-leaf-sip`、`gm-bolt-zap`、`gm-mote-in`。禁止名と重ならないことを確認済みです。
- **`.idle` の付け外しは `setIdle()` に集めます**。条件は `!gen.eids.size && !document.hidden && !stale && Date.now()-lastInputT>5e3`、10 分の休止判定もここに入れます。呼び出すのは次の場面です。
  - onGenStart、onGenEnd の後片付け（`setGenBar('off'|'fade')` の後）
  - visibilitychange
  - 入力の 5s タイマーが切れたとき
  - handleStale（`.idle` を外して止める）
- **タイマー**：ガスト用の setTimeout 1 本、入力の静まり待ち 1 本、後片付け 1 本です。どれも 1 本ずつで、`setInterval` は増やしません。
- **userscript の注意**：生成バーの構造が拡張と違います（`.gen-bar i`、`gen-fade`）。`.gen-warm` は userscript の「考え中」の分岐（`add('', 'gen-dots')` の付近、L2191）で付け外しします。

## 6. テストに足すもの（`tests/ui-v2.test.js`）

1. 両ファイルに `@keyframes gm-leaf-sway|gm-leaf-drift|gm-leaf-sip|gm-bolt-zap|gm-mote-in` があること。
2. reduced-motion ブロックの中で、上の 6 種類のアニメーションが `animation:none` になり、`.leaf-fly{display:none}` があること。
3. `Math.random` がないこと（既存）。加えて `GUST_GAPS` が数列の定数として定義されていること。`setInterval` の数が今より増えていないこと（`content.split('setInterval(').length` を固定）。
4. **新しい keyframes は transform と opacity だけを使う**こと（width/left/top/box-shadow を含まない）。keyframes の中身を抜き出して調べる正規表現テストにします。
5. 既存の DOM スタブで `canGust()` の振る舞いを確かめるテスト：`gen.eids.size>0`、`open=true`、入力から 15s 以内、`document.hidden` のときに `runGust` が `.go` を付けないこと。
6. `style.animationDuration` を含まないこと（偽の精密さの防止）。
7. §1 のピル削除の `doesNotMatch`。

---

## 7. 実装と検証の進め方

- 実装は AGENTS.md の決まりどおり agy に任せます。同じ変更を 2 ファイルに入れる作業です。
- 終わったら Gemini の実ページで、待機・ガスト・生成中・reduced-motion・ダークモードの 5 つを目で確認します。
- 電池への影響は DevTools の Performance で、待機 60s の間の Composite の頻度を確認します。目標は、葉の揺れ以外に Layout や Paint が出ないことです。

---

**Gemini スウォームは今回使っていません。** このセッションには web 版 Gemini を動かすブラウザ操作の道具がなく、Task モードも Chat モードも開けませんでした。そのため、セッション URL・役の構成・5 時間枠と週間の使用量の数字はありません。ルールではこの報告は未完了扱いなので、ブラウザが使える環境で、この設計のレビューに 1 ウェーブを回してください。特に、ガストの頻度と「電気を吸っている」比喩が受け入れられるかを見てもらう必要があります。

ファイルには書いていません。リポジトリに残っていた、追跡されていない空の `docs/design-animation-claude.md` にも手を付けていません。
