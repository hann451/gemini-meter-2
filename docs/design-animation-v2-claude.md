コードは読み終えました。ここから仕様を書きます（ファイルには書かず、ここに出します）。

# gemini-meter-private アニメーション強化仕様 v2（2026-12-19）

対象ファイル: `extension/content.js`、`userscript/gemini-meter.user.js`（同じ内容を両方に入れる。userscript では稲妻を `stroke` ではなく `fill` で塗る）。前回の設計 `docs/design-animation-claude.md` の §2〜§4 をこの仕様で置き換えます。

---

## 0. 前回の演出が見えなかった理由（コードで確認したこと）

| # | 原因 | 根拠（content.js） | 影響 |
|---|---|---|---|
| **A** | **最新版が実機に届いていない可能性が高い** | ebcc5b3（09:53）で `manifest.json` の 2.4.0 も `@version 2.5.0` も上げていない。フィードバックは4分後の09:57 | userscript マネージャは自動更新しません。拡張は手動で再読み込みが必要です。**最初にこれを確認してください** |
| B | 待機中の揺れが小さすぎる | L35: `translateY(-1.2px)`、`rotate(±3deg)`。対象は18pxのアイコン | 動く量が1px前後で、ほぼ知覚できない |
| C | 待機中の揺れが遅すぎる | L34: `6400ms alternate`（1往復12.8秒） | 速さは約0.2px/秒で、止まって見える |
| D | 待機中の揺れが出る条件が厳しい | L361: 最後のキー入力から5秒〜10分の間だけ。スクロールやポインタ操作は「操作」に数えない | 読むだけで10分たつと止まる。入力中も止まる |
| E | 風がめったに吹かない | L354-355: 初回は120秒後、その後170〜260秒おき、1ページ最大8回。L381-386: 入力後15秒、スクロール後4秒、ホバー中、パネル表示中、チップ表示中は不発。不発のときは60秒後に再試行 | 実際に吹くのは早くて2分後、その後は3〜4分に1回。気づく前にタブを離れる |
| F | 飛ぶ葉が見えない | L38-39: 11px、塗りが `#E3F1E6`。Gemini の白背景とのコントラストは約1.1:1。移動は128px、1.9秒 | 細い輪郭線しか見えず、それも一瞬 |
| G | 計算中の演出が数字が出ると消える | L44, L49-50: `:not(.gen-det)` が付いているので、稲妻のチカッと光の粒は `gen-det` で止まる。L853 の `det` は出力が少し出ればすぐ真になる | ストリーミングが始まると、残るのは葉の伸び縮み（scale 0.96〜1.05、1px未満）だけ |
| H | 計算中の演出が細かすぎる | 稲妻の点灯は1700ms中の6%（約100ms）で、変化も opacity .6→1 だけ。粒は3pxで、3秒経ってから出る。下のバーは高さ2pxで、色は緑地に `#DCEBE2` | 光っていても「電気を使っている」とは読み取れない |
| I | 外側に描けない | L22: `.badge{overflow:hidden}` | バッジ内の演出はロゴの18pxの範囲に閉じ込められる |

**まとめ**: Aを除いても、待機中の揺れは「量・速さ・発火条件」の3つすべてで見えない側に寄っています。計算中は `gen-det` で演出が消える設計そのものが原因です。v2では、(1) バッジの外に演出用のレイヤーを持ち、(2) 変形量を5〜10倍に上げ、(3) 発火条件をゆるめ、(4) 数字が出ても計算中の演出を止めないようにします。

---

## 1. DOM 追加（`overflow:hidden` を避けるため、外側は `.badge-wrap` 直下に置く）

```html
<div class="badge-wrap">
  <span class="halo" aria-hidden="true"></span>              <!-- 計算中の発光（バッジの背面） -->
  <span class="buddy" aria-hidden="true">                    <!-- バッジ左脇の相棒の葉 -->
    <svg viewBox="0 0 24 24"><path d="${LEAF_PATH}"/></svg>
  </span>
  <span class="buddy-sh" aria-hidden="true"></span>          <!-- 相棒の影 -->
  <button class="badge" ...>
    <span class="lg">
      <span class="ring" aria-hidden="true"></span>          <!-- ロゴを囲む回転する輪（バッジ内に収まる） -->
      <span class="spk" style="--sx:24px;--sy:-9px"></span> <!-- 光の粒×4 -->
      <span class="spk" style="--sx:26px;--sy:3px"></span>
      <span class="spk" style="--sx:22px;--sy:11px"></span>
      <span class="spk" style="--sx:18px;--sy:-13px"></span>
      <svg class="logo">…（既存の .lf-all > .lf / .bt）</svg>
    </span>
    …
  </button>
  <span class="wind" aria-hidden="true"><i></i><i></i><i></i></span>   <!-- 風の筋 -->
  <span class="gust-leaf" aria-hidden="true" hidden><span class="gl-y"><svg viewBox="0 0 24 24"><path d="${LEAF_PATH}"/></svg></span></span>
</div>
```
- 追加する要素はすべて `pointer-events:none`、`aria-hidden="true"` です。
- 既存の `.lg::before/::after`（粒）と `.leaf-fly` は削除し、`.spk` と `.gust-leaf` に置き換えます。
- 粒の位置 `--sx/--sy` は固定値です（`Math.random` は使いません）。

## 2. 待機中：「浮いている」が一目で分かる

### 2.1 CSS
```css
/* 相棒の葉: バッジ左脇に14px。上下6px、±8degで揺れる。3.2秒周期 */
.buddy{position:absolute;right:calc(100% + 6px);top:50%;width:14px;height:14px;margin-top:-11px;
  pointer-events:none;transform-origin:50% 90%}
.buddy svg{width:100%;height:100%;fill:#A8D5AE;stroke:#276A42;stroke-width:1.8;stroke-linejoin:round}
.buddy-sh{position:absolute;right:calc(100% + 7px);top:50%;margin-top:9px;width:12px;height:3px;border-radius:50%;
  background:rgba(31,70,45,.28);pointer-events:none}
.badge-wrap.idle .buddy{animation:gm-buddy-float 3200ms cubic-bezier(.45,0,.55,1) infinite;will-change:transform}
.badge-wrap.idle .buddy-sh{animation:gm-buddy-shadow 3200ms cubic-bezier(.45,0,.55,1) infinite}
@keyframes gm-buddy-float{
  0%,100%{transform:translateY(0) rotate(-8deg)}
  50%    {transform:translateY(-6px) rotate(8deg)}
}
@keyframes gm-buddy-shadow{            /* 葉が上がると影が縮んで薄くなる */
  0%,100%{transform:scaleX(1);opacity:1}
  50%    {transform:scaleX(.55);opacity:.45}
}
/* バッジ内のロゴも同じ周期で揺らす（前回の約3倍の振れ幅） */
.badge-wrap.idle .lg .lf-all{animation:gm-leaf-float 3200ms cubic-bezier(.45,0,.55,1) infinite}
@keyframes gm-leaf-float{
  0%,100%{transform:translateY(0) rotate(-6deg)}
  50%    {transform:translateY(-2.5px) rotate(6deg)}
}
```
- 変形量: 相棒の葉は上下6px（葉の大きさの43%）と±8deg。ロゴは2.5pxと±6deg。速さは約3.75px/秒で、前回の約19倍です。
- 「うるさくない」ための線引き: 周期は3.2秒の正弦波で、点滅はしません。色は変えません。相棒の葉はバッジから12px以内にとどまります。
- 相棒の葉の色 `#A8D5AE` と輪郭 `#276A42` は、白背景でもダークテーマの Gemini 背景（約 `#131314`）でも形が見えます。

### 2.2 発火条件（JS、`setIdle` を置き換え）
- `.idle` は**バッジではなく `.badge-wrap` に付けます**（相棒の葉と影も対象にするため）。
- 付ける条件: `!stale && !document.hidden && gen.eids.size === 0 && !reduced()`。**最後の入力から5秒、という条件は外します。**
- 眠る条件（電池への配慮）: キー入力・input・スクロール・pointermove のどれもない状態が**30分**続いたら `.badge-wrap.sleep` を付けます。どれか1つでもあれば外します。
  ```css
  .badge-wrap.sleep .buddy,.badge-wrap.sleep .buddy-sh,.badge-wrap.sleep .lg .lf-all{animation-play-state:paused}
  ```
  `animation:none` ではなく `paused` を使うので、起きたときに葉が跳びません。
- `pointermove` は `{passive:true}` で受け、時刻だけを記録します（処理は1行）。タイマーは今ある `idleTimer` 1本を使い回し、30分を数えます。
- 生成が終わったら、今ある `idleSoon()` が次のフレームで `.idle` を戻します。

## 3. 風：画面上部を横切る

### 3.1 CSS
```css
/* 風の筋: バッジの左上から左へ流れる細線×3 */
.wind{position:absolute;right:100%;top:2px;width:0;height:0;pointer-events:none}
.wind i{position:absolute;right:0;height:1.5px;width:34px;border-radius:2px;background:#6FA582;opacity:0}
.wind i:nth-child(1){top:4px}
.wind i:nth-child(2){top:14px;width:26px}
.wind i:nth-child(3){top:24px;width:40px}
.badge-wrap.gust .wind i{animation:gm-wind 700ms cubic-bezier(.3,0,.4,1) both}
.badge-wrap.gust .wind i:nth-child(2){animation-delay:90ms}
.badge-wrap.gust .wind i:nth-child(3){animation-delay:180ms}
@keyframes gm-wind{0%{opacity:0;transform:translateX(30px) scaleX(.3)}25%{opacity:.6}100%{opacity:0;transform:translateX(-110px) scaleX(1)}}

/* 相棒の葉とロゴが風を受けて傾く */
.badge-wrap.gust .buddy{animation:gm-buddy-gust 1100ms cubic-bezier(.34,1.56,.64,1) both}
@keyframes gm-buddy-gust{0%{transform:none}22%{transform:translate(-9px,-3px) rotate(-32deg)}60%{transform:translate(2px,0) rotate(6deg)}100%{transform:none}}
.badge-wrap.gust .lg .lf-all{animation:gm-leaf-gust 1000ms both}
@keyframes gm-leaf-gust{0%{transform:none}22%{transform:rotate(-22deg) translateX(-1px);animation-timing-function:cubic-bezier(.34,1.56,.64,1)}100%{transform:none}}

/* 飛ぶ葉: 画面上部の帯を横切る。外側の要素が横移動、内側の .gl-y が縦の波と回転を受け持つ */
.gust-leaf{position:fixed;top:var(--gy,96px);left:var(--gx0,0px);width:16px;height:16px;margin:-8px 0 0 -8px;
  pointer-events:none;z-index:1;opacity:0}
.gust-leaf svg{width:100%;height:100%;fill:#A8D5AE;stroke:#276A42;stroke-width:1.8}
.gust-leaf.go{animation:gm-gl-x 4200ms cubic-bezier(.25,.1,.35,1) forwards;will-change:transform,opacity}
.gust-leaf.go .gl-y{display:block;animation:gm-gl-y 1400ms cubic-bezier(.45,0,.55,1) 3}
@keyframes gm-gl-x{
  0%{opacity:0;transform:translateX(0)}
  6%{opacity:.9}
  85%{opacity:.75}
  100%{opacity:0;transform:translateX(calc(-1 * var(--gdx,480px)))}
}
@keyframes gm-gl-y{
  0%,100%{transform:translateY(0) rotate(0)}
  25%{transform:translateY(-14px) rotate(-120deg)}
  50%{transform:translateY(4px) rotate(-220deg)}
  75%{transform:translateY(12px) rotate(-300deg)}
}
```
- 飛ぶ葉の経路: バッジの左端から左へ `--gdx = min(innerWidth × 0.55, 720px)` 進みます。縦は ±14px の波を3回描き、全体で4.2秒です。
- 縦の位置 `--gy`: バッジの上端から8px上（Gemini のヘッダー付近、だいたい y=64〜110px）。**チャット本文と入力欄にはかぶりません。**
- `--gx0/--gy/--gdx` は、JS が風の吹くたびに `badge.getBoundingClientRect()` と `innerWidth` から1回だけ計算します。

### 3.2 頻度と発火条件（JS、`GUST_*` と `canGust` を置き換え）
```js
const GUST_FIRST = 20e3;                        // 120s → 20s
const GUST_GAPS  = [45, 70, 55, 90, 60, 75];    // 秒。決め打ちで順に回す。平均約66秒
const GUST_MAX_PER_PAGE = 40;                   // 8 → 40（40分程度）
const canGust = () =>
  !reduced() && !document.hidden && !stale && gen.eids.size === 0 &&
  !open && !chipState.visible && !wrap.classList.contains('sleep') &&
  !badge.matches(':hover,:focus-within') &&
  Date.now() - lastInputT > 4e3 &&              // 15s → 4s
  Date.now() - lastScrollT > 1.5e3;             // 4s → 1.5s
// 不発時の再試行: 60s → 8s
```
- 1回の風: `.badge-wrap.gust` を1100ms付けて外します。飛ぶ葉は `.go` を4250ms付けたあと `hidden=true` に戻します。後片付けのタイマーは今ある `gustCleanTimer` 1本で済ませます。
- 飛ぶ葉は、`innerWidth < 600`（狭い画面）なら出さず、風の筋と傾きだけにします。本文の幅が狭いと本文にかぶるためです。
- 生成が始まったら（`onGenStart`）、`.gust` を外し、`.gust-leaf.go` も止めます（前回と同じ）。

## 4. 計算中：「今まさに電気を使っている」が伝わる強さ

比喩は前回と同じく「葉が電気をちゅうちゅう吸う」です。要素を5つ重ね、すべて `.badge.gen` の間ずっと動かします（**`:not(.gen-det)` は外します**）。

```css
/* (a) 輪: ロゴの周りに直径30pxの円弧2本。900msで1回転 */
.ring{position:absolute;left:50%;top:50%;width:30px;height:30px;margin:-15px;border-radius:50%;
  border:2px solid transparent;border-top-color:#FFE58A;border-bottom-color:rgba(255,229,138,.45);
  opacity:0;transform:scale(.7);transition:opacity 200ms ease-out,transform 260ms cubic-bezier(.34,1.56,.64,1);pointer-events:none}
.badge.gen .ring{opacity:1;transform:scale(1);animation:gm-ring 900ms linear infinite}
@keyframes gm-ring{from{transform:rotate(0)}to{transform:rotate(360deg)}}

/* (b) 稲妻: 黄色に点け、1400msごとに2回チカチカ。光るときは1.25倍 */
.badge.gen .lg .bt path{stroke:#FFE58A}                  /* userscript: fill */
.badge.gen .lg .bt{transform-box:fill-box;transform-origin:50% 50%;animation:gm-zap 1400ms steps(1,end) infinite}
@keyframes gm-zap{0%{opacity:.55;transform:scale(1)}4%{opacity:1;transform:scale(1.25)}9%{opacity:.55;transform:scale(1)}
  14%{opacity:1;transform:scale(1.25)}20%,100%{opacity:.55;transform:scale(1)}}

/* (c) 発光: バッジ背面の光の輪。box-shadow は固定値にして opacity だけ動かす。稲妻と同じ周期 */
.halo{position:absolute;inset:-3px;border-radius:999px;pointer-events:none;opacity:0;
  box-shadow:0 0 14px 4px rgba(255,214,90,.55),0 0 0 2px rgba(255,229,138,.7)}
.badge-wrap.gen .halo{animation:gm-halo 1400ms steps(1,end) infinite}
@keyframes gm-halo{0%{opacity:.15}4%{opacity:.9}9%{opacity:.25}14%{opacity:.8}20%,100%{opacity:.15}}

/* (d) 光の粒×4: 文字側から葉の中心へ吸い込まれる。間隔225msで次々に */
.spk{position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px;border-radius:50%;
  background:#FFF3B8;box-shadow:0 0 4px 1px rgba(255,214,90,.8);opacity:0;pointer-events:none}
.badge.gen .spk{animation:gm-spk 900ms cubic-bezier(.55,0,.85,.35) infinite}
.badge.gen .spk:nth-of-type(2){animation-delay:225ms}
.badge.gen .spk:nth-of-type(3){animation-delay:450ms}
.badge.gen .spk:nth-of-type(4){animation-delay:675ms}
@keyframes gm-spk{0%{opacity:0;transform:translate(var(--sx),var(--sy)) scale(1)}
  15%{opacity:1}85%{opacity:.9}100%{opacity:0;transform:translate(0,0) scale(.3)}}

/* (e) 葉: 外側の .lf-all がごくっと飲み、内側の .lf が小さく震える（稲妻は震わせない） */
.badge.gen .lg .lf-all{animation:gm-gulp 900ms cubic-bezier(.45,0,.55,1) infinite}
@keyframes gm-gulp{0%,100%{transform:scale(1,1)}35%{transform:scale(.9,1.12)}65%{transform:scale(1.08,.94)}}
.lg .lf{transform-box:fill-box;transform-origin:50% 90%}
.badge.gen .lg .lf{animation:gm-shiver 140ms linear infinite}
@keyframes gm-shiver{0%,100%{transform:translateX(0) rotate(0)}25%{transform:translateX(-.7px) rotate(-2deg)}75%{transform:translateX(.7px) rotate(2deg)}}

/* 相棒の葉も一緒にはしゃぐ: 短い周期で跳ねる */
.badge-wrap.gen .buddy{animation:gm-buddy-hop 600ms cubic-bezier(.3,0,.4,1) infinite}
.badge-wrap.gen .buddy-sh{animation:gm-buddy-shadow 600ms cubic-bezier(.3,0,.4,1) infinite}
@keyframes gm-buddy-hop{0%,100%{transform:translateY(0) rotate(-6deg)}45%{transform:translateY(-5px) rotate(10deg)}}

/* 下辺のバー: 2px → 3px。色を黄に */
.gen-bar{height:3px;bottom:3px}
.gen-bar-fill{background:#FFE58A}
```

**段階と発火条件**
- `onGenStart` で `.badge.gen` と一緒に **`.badge-wrap.gen` も付けます**（`setGenBar` で `.gen` を付け外しする箇所すべてで両方を同期）。0秒の時点から (a)〜(e) をすべて出します。数百ms で終わる短い生成でも、輪が1回転する前に消えるだけなので問題ありません。
- `gen-warm` は文言（「考え中 n秒」）のためだけに残し、演出の条件からは外します。
- `gen-det` になっても演出は**止めません**。数字が出ても計算は続いているからです。
- 終わるとき: `.gen` が外れたら、輪は `transition` で 200ms かけて消え、scale .7 に戻ります。粒は `animation` が外れた時点で opacity 0 になります。そのあと、今ある `gm-pop` と確定チップがそのまま続きます。相棒の葉には1回だけ「やった」の跳ねを足します（`.badge-wrap.done`、`gm-buddy-hop` を380msで1回、`setTimeout` は `pop` と同じタイマーで外す）。

**偽の精密さを避ける**
- 周期（900 / 1400 / 140 / 600ms）、粒の数（4）、輪の速さは、**Wh・倍率・経過秒・出力文字数のどれにも連動させません**。CSS の固定値だけで決めます。
- テストで、JS が `animationDuration` も `--sx` 系の変数も書き換えていないことを確認します。

## 5. reduced-motion

```css
@media(prefers-reduced-motion:reduce){
  .buddy,.buddy-sh,.lg .lf-all,.lg .lf,.lg .bt,.ring,.halo,.spk,.wind i{animation:none!important}
  .gust-leaf,.wind{display:none}
  .spk{opacity:0}
  .ring{transition:none}
  .badge.gen .ring{opacity:1;transform:none}        /* 輪は止まった円弧として表示 */
  .badge-wrap.gen .halo{opacity:.6}                  /* 発光は点けっぱなし */
  /* 稲妻の黄色も残す。動きはなくても「電気を使っている」と分かる */
}
```
- 相棒の葉は表示しますが、静止させます。JS 側でも `canGust()` が `reduced()` で false を返すので、二重に止まります。

## 6. 電池への配慮

- 動かすのは `transform` と `opacity` だけです。`box-shadow`・`filter`・`width`・`clip-path` はアニメーションさせません（既存の `gm-pop` の box-shadow と `.gen-dots` の clip-path は今回の対象外）。
- `will-change` を付けるのは `.buddy`（待機中）と `.gust-leaf.go`（風の4.2秒間）だけです。
- 待機中に常時動くのは3要素（相棒の葉・影・ロゴ）です。30分操作がなければ `paused` にします。`document.hidden` のときはブラウザが止めますが、JS でも `.idle` を外します。
- タイマーは増やしません。使うのは既存の `idleTimer`、`gustTimer`、`gustCleanTimer` の3本だけです。

## 7. テスト（`tests/ui-v2.test.js` に追加）

1. 追加した要素（`.buddy` `.halo` `.ring` `.spk` `.gust-leaf` `.wind`）がすべて `aria-hidden="true"` で、`pointer-events:none` が付いている。
2. `.badge.gen` の演出のセレクタに `:not(.gen-det)` が残っていない。
3. `GUST_FIRST <= 20e3`、`GUST_GAPS` の各値が 120 以下、`Math.random` を使っていない。
4. reduced-motion のブロックが、追加した5種類のアニメーションをすべて `none` にしている。
5. JS に `animationDuration` がなく、`--sx` / `--sy` を JS から設定していない。
6. 拡張とユーザースクリプトで、keyframes の名前と数値が一致している（両ファイルの CSS から `@keyframes gm-` のブロックを抜き出して比べる）。
7. `manifest.json` の `version` と `@version` を上げている（原因Aの再発を防ぐ）。

## 8. 実装と確認の順番

1. まず、実機で使われているバージョンが ebcc5b3 を含んでいるかを確認します（原因A）。含んでいなかった場合は、v2 と一緒にバージョンを上げて配布します。
2. 実装は AGENTS.md のルールどおり、agy（Antigravity）に渡します。
3. 実機での確認項目:
   - 待機中、相棒の葉の上下が3m離れても分かるか
   - 風が2分以内に1回は吹くか
   - 生成中、輪の回転と粒が数字表示中も続くか
   - DevTools の Performance パネルで、待機中にメインスレッドの Layout と Paint が毎フレーム出ていないか

---

- **Gemini スウォーム**: 今回は回していません。このセッションにはブラウザ／Gemini を操作するツールがないためです。そのため、ウェーブの記録（セッションURL・役構成・実サブエージェント数・使用量の前後値）がなく、AGENTS.md の定義ではこの設計報告は未完了扱いです。5時間枠・週間の使用量も確認できていません。
- **ファイル**: 指示どおり何も書いていません。git status に出ている未追跡の `docs/design-animation-v2-claude.md` は0行のままです。
