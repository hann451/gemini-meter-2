# PWA版 スウォーム設計メモ（2026-12-19）

- セッション: https://gemini.google.com/app/e7015e6d3c5de6e4
- 6役: PWA/iOS Safari仕様／UI・UXバッジ／行動デザイン／API・推定計算／プライバシー・キー管理／懐疑・失敗モード
- 使用量: 5時間枠 13%→14%（+1）、週間 21%→21%。リセット 02:12／12/23 01:12

## 推奨案
Cloudflare Workers中継・非ストリーミング・単一スレッドのiOS Standalone特化PWA＋record2層別ログ。条件付きGo。

## 要点
- バッジは無彩色ピル［×N | 今日 約Wh］2セグメント。信号色・葉っぱ・道徳語（エコ/無駄）禁止。単発0.24Whの日常換算は免罪符効果で禁止、累積のみ。
- 新規チャットは常に軽量1x開始。高負荷応答直後に非遮断の「標準に戻す」チップ（1セッション1〜2回、1日3回まで、拒否時は当日クールダウン）。送信前モーダル・自動ダウングレード禁止。
- APIキーは各自キーlocalStorage方式を却下（XSS・GitHub Pages同一オリジン共有・離脱・課金交絡）。Cloudflare Workers無料枠プロキシ＋チーム有料枠キー＋参加者別トークン。GASプロキシは同時実行30で却下。
- 非ストリーミングgenerateContent。usageMetadata実測トークン（thoughts欠落時はtotal差分で補完）。送信前プレビュー倍率、送信後確定値。本文は送らずmWh整数＋生トークン＋source＋formulaVersion＋UUID。
- 拡張（DOM推定）とPWA（トークン実測）は物差しが違うので、合算表示は概算参考、分析はsource層別。同一プロンプトで2倍以上乖離したら合算中止。
- iOS制約: beforeinstallprompt/Background Sync不可。ホーム画面追加誘導、IndexedDB outbox、起動/online/復帰時フラッシュ、visualViewport追従でキーボード時のバッジ消失防止。GASへはtext/plain Simple Request。
- MVPで削る: 複数スレッド、OAuth、凝ったグラフ、SSE。
- Kill Criteria: 乖離2倍以上で合算中止。パイロット3〜5名3日でセットアップ完了80%未満 or 継続50%未満ならPC拡張限定へ。GAS欠損・重複1%超で直叩き中止。
- 効果検証: A群（可視化のみ）vs B群（可視化＋1x初期値＋1タップ戻し）2週間以上。
