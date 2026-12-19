# Gemini電力メーター

Geminiに質問するたびに、その質問の消費電力の推定値を画面の右上に表示します。モデルや思考レベルでどれくらい変わるかが、使っているその瞬間に見えます。

![紹介デモ](docs/media/demo.gif)

左はNeon（思考レベル高）、右はヘリウム（標準）で同じ質問を送った実機画面です。推定は約6.9Whと約0.81Whで、約8.5倍の差になりました。

## 入れ方（パソコン・Chrome）

![Chrome導入](docs/media/install-chrome.gif)

1. Code → Download ZIP でダウンロードし、展開します。
2. Chromeで `chrome://extensions` を開き、右上の「デベロッパー モード」をオンにします。
3. 「パッケージ化されていない拡張機能を読み込む」を押し、中の `extension` フォルダを選びます。
4. Geminiを開くと右上にバッジが出ます。初回は同意画面で「同意してくわしい推定を使う」を押します。

読み込んだフォルダを消すと動かなくなるので、残しておいてください。

## 入れ方（iPhone・Safari）

![Safari導入](docs/media/install-safari.gif)

1. App Storeで無料の「Userscripts」を入れ、スクリプト置き場を「このiPhone内」のフォルダにします。
2. [`userscript/gemini-meter.user.js`](userscript/gemini-meter.user.js) だけをダウンロードし、そのフォルダに置きます。
3. 設定 → アプリ → Safari → 機能拡張 → Userscripts を許可し、`gemini.google.com` を「常に許可」にします。
4. SafariでGeminiを開くと右上にバッジが出ます。初回は同意画面で「同意してくわしい推定を使う」を押します。

詳しい手順と制約は [userscript/README.md](userscript/README.md) にあります。ホーム画面に追加したWebアプリと公式Geminiアプリ内では動きません。Safariのタブで使ってください。

PCとスマホを同じアカウントに連携すると、今日の合計が合算されます。PC拡張のポップアップでランキングに参加して引き継ぎコードをコピーし、スマホ側パネルの連携欄に貼ってください。

## 記録する情報

- 質問や回答の文章は、保存も送信もしません。
- 同意した場合だけ、端末内で文字数（日本語とそれ以外）・モデル・生成画像/動画の件数を数えて推定に使います。
- サーバーに送るのは、ニックネームと集計した回数・推定値だけです。ランキングに参加するまでは何も送りません。

## 限界

- 表示されるWh・電気代・倍率はすべて推定値です。実測ではありません。
- Geminiの画面が変わると、モデル名や文字数が読み取れなくなることがあります。その場合は不明として推定幅を広げて続けます。

## 計算の根拠

- 軽い質問1回0.24Wh、CO2 0.03g、水0.26mL：Elsworth et al., [Measuring the environmental impact of delivering AI at Google Scale](https://arxiv.org/abs/2508.15734)（Google、2025年）表2。Geminiアプリのテキスト質問の中央値（2025年5月）です。倍率はこの0.24Whを基準にしています。
- モデル・思考レベル・文字数による倍率は、公開研究をもとにした相対的な推定です。根拠と不確かさは [docs/evidence-visualization.md](docs/evidence-visualization.md) にまとめています。
- 電気代は1kWh 31円、スマホの電池は15Whとしています。

このアプリはGoogleの公式サービスではありません。
