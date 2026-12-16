// 根拠: Elsworth et al. (Google, 2025) 表2。質問1回あたりの中央値
var GM = {
  wh: 0.24, co2: 0.03, water: 0.26,
  api: 'https://script.google.com/macros/s/AKfycbyOkJlWK38_y4-VEzndgFDyyqXlStvHOI5yqixAD5JZ5Vmdc2dKjvI5aW6cAWfCr-4/exec',
  web: 'https://yubahiko-del.github.io/gemini-meter/',
  day(n = 0) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); },
  fmt(v, d = 2) { return v.toLocaleString('ja-JP', { minimumFractionDigits: d, maximumFractionDigits: d }); },
  // 参加中はサーバーの記録＋未送信分、参加前はこのブラウザの記録
  today(o) {
    const s = o.me && o.state, t = GM.day();
    if (!s) return (o.days || {})[t] || 0;
    const x = s.days.find(d => d.d === t);
    return (x ? x.c : 0) + (o.pending || 0);
  }
};
