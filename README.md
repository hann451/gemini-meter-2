# Gemini電力メーター

Geminiに質問するたびに消費電力の推定値を自動で記録し、電気代やエアコンの時間に置きかえて表示します。ランキングでほかの人と比べられます。

## 入れ方

1. [Code → Download ZIP](https://github.com/yubahiko-del/gemini-meter/archive/refs/heads/main.zip) でダウンロードし、展開します。
2. パソコンのChromeで `chrome://extensions` を開き、右上の「デベロッパー モード」をオンにします。
3. 「パッケージ化されていない拡張機能を読み込む」を押し、中の `extension` フォルダを選びます。
4. 拡張機能のアイコンを押し、ニックネームを入れて「ランキングに参加」を押します。

読み込んだフォルダを消すと動かなくなるので、残しておいてください。

## 記録する情報

- ランキングのサーバーに送るのは、ニックネームと質問した回数だけです。参加するまでは何も送りません。
- 質問や回答の文章は、保存も送信もしません。見るのは、画面にある質問と回答の個数と、入力欄が空かどうかだけです。

## 限界

- 数えられるのは、パソコンのChromeで開いた gemini.google.com だけです。
- 質問1回を0.24 Whとした推定値です。画像生成や長い質問でも同じ値で数えます。
- Geminiの画面が変わると、数えられなくなることがあります。気づいたらIssuesで教えてください。

## 計算の根拠

- 質問1回0.24 Wh、CO2 0.03 g、水 0.26 mL：Elsworth et al., [Measuring the environmental impact of delivering AI at Google Scale](https://arxiv.org/abs/2508.15734)（Google、2025年）表2。Geminiアプリのテキスト質問の中央値（2025年5月）です。
- 電気代は1 kWh 31円、エアコンは500 W、LED電球は8 W、スマホの電池は15 Whとしています。

## 一緒に作る

[共同開発のしかた](CONTRIBUTING.md)を見てください。不具合や案は[Issues](https://github.com/yubahiko-del/gemini-meter/issues)へどうぞ。

このアプリはGoogleの公式サービスではありません。
