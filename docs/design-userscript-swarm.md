# スマホ分 スウォーム6役メモ（2026-12-19）

- セッション: https://gemini.google.com/app/607c745550be2781
- 6役: iOS Safari/Userscripts仕様／UI・バッジ／検知移植／サーバー連携・PC反映／プライバシー・同意／懐疑・失敗モード
- 使用量: 現在枠 16%→17%（+1）、週間 21%→22%（+1）
- 結論: Conditional Go。Safariタブ＋Userscriptsで進めるが、実機ライブデモは補助扱い＋事前録画バックアップ必須。

## 成立条件
1. quoid/userscripts導入、保存先は端末内ローカル固定（iCloud回避）、全サイト許可ON、発表1週間前から更新凍結。
2. 単一.user.jsを@inject-into contentで実行。永続化は非同期GM.setValue/getValue（localStorageにid.tokenを置かない、ITP 7日削除回避）。通信はGM.xmlHttpRequest（text/plain）第一選択、no-cors禁止。
3. 同意前は何も動かさない（監視・保存・送信停止）。本文非送信。
4. estimator定数・式はPC版と同一ソースから同梱。bid冪等（record2/v1共有）。
5. キルクライテリア: 発表3日前までに実機で「送信検知→バッジ更新→GAS反映」連続10回100%成功しなければライブデモ撤退、録画＋PC一本化。

## 裁定された対立点
- ストレージ: GM.setValue正（localStorage不使用）。同期GM_setValueは未実装で禁止。
- 通信: GM.xmlHttpRequest第一、fetchはフォールバック。
- id.token入力: URLパラメータ禁止、password欄へ手動ペーストのみ、マスク表示。
- キュー: タブ別キー＋上限100件FIFO＋起動時スイープ。
- 資金訴求: 「拡張で済む」反論を避け、OS標準連携（キーボード拡張・共有シート・Live Activities・一括導入）によるゼロ摩擦化へ接続。

## UI要点
Shadow DOM隔離、右上最小ピル（44pxタップ領域）、キーボード時はvisualViewport追従で縮小、送信直後トースト3.5秒（デモ視認モード5秒）、展開パネルに同意・連携・キュー残数・削除ボタン。自由ドラッグ不採用。投影対策に濃色不透明。

## デモ台本骨子（60〜90秒）
導入15秒→iPhone実演20〜30秒（短文1回、5秒無反応なら即録画切替）→PC集計合算反映15〜20秒。おやすみモードON、事前連携済、5G固定、登壇前にダミー送信でGASウォームアップ。

## 未検証
iPhoneのiOSバージョン・アドレスバー配置、GeminiモバイルWeb DOM/CSP実値、GM.xmlHttpRequestのGAS 302追従、GM.setValueの隔離性・ITP耐性。実機確認チェックリスト13項目はスウォーム原文参照。
