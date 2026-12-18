# スマホ分 スウォーム8役メモ（2026-12-19）

- セッション: https://gemini.google.com/app/2b617fce3877bff9
- 8役: iOS仕様／Android仕様／ブラウザ・WebView技術／行動デザイン／配布・審査・規約／プライバシー／懐疑・失敗モード／発表訴求
- 使用量: 現在枠 14%→16%（+2）、週間 21%→21%
- 条件: ①ホーム画面から全画面・アプリ同等UI（URLバー等なし、普段使いに影響ゼロが最優先）②使用中常時バッジ表示 ③iPhoneでリリース可能、配布は班員数人でよい。APIキー自作チャットは大輔方針で絶対却下。

## 推奨案
WKWebViewラッパー専用アプリ＋TestFlight内部配布。
- Swift/SwiftUI＋WKWebViewでgemini.google.comを全画面表示、WKUserScriptでPC拡張のバッジJSを移植注入。送信検知・推定・GAS送信は既存ロジック流用。
- 普段使いとの差は右上バッジのみ。ログインは一度でCookie永続化、履歴はWeb/アプリ共通。
- 配布: Developer登録（年12,800円）→TestFlight内部テスト（最大100人、審査なし、90日有効）。無料署名は7日失効で運用負荷が高く非推奨。サイドロードも煩雑で非推奨。
- 最大リスク: GoogleログインのWebViewブロック（UA調整で回避、要検証を最初に）。Gemini DOM変更で検知が壊れる。商標は独自名称で回避。
- バッジON/OFFで同一アプリ内A/B実験が可能。発表訴求が強い。

## 次点・却下
- 次点: Orion＋Chrome拡張（ブラウザUIが残り最優先条件違反、互換性ベータ）。緊急回避策のみ。
- 却下: Safari拡張/Userscripts（standalone不可・URLバー）、PWA iframe（ブロック）、Live Activity等（後追い）、カスタムキーボード、ショートカット、Android先行（班員iPhone前提）、APIチャット。

## 推奨アクション順序
1. WKWebViewでログイン可否を最小プロトタイプ検証
2. バッジJS移植・送信検知安定化
3. Developer登録・TestFlight内部配布
4. バッジON/OFF A/B設計・GAS連携
5. 余力があればAndroid WebView版・ウィジェット
