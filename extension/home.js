// 消費電力を家の電気に置きかえる。前提の値はここで変えられる。
var HOME = { led: 8, aircon: 500, phone: 15, yen: 31 };   // W, W, Wh, 円/kWh
var homeOf = (wh, rate) => {
  const n = v => v >= 100 ? Math.round(v).toLocaleString('ja-JP') : v >= 10 ? String(Math.round(v)) : String(+v.toFixed(1));
  const time = s => s < 60 ? n(s) + '秒' : s < 3600 ? n(s / 60) + '分' : n(s / 3600) + '時間';
  const yen = wh / 1000 * (rate > 0 ? rate : HOME.yen), c = wh / HOME.phone;
  return {
    yen: (yen <= 0 ? '0' : yen < 1 ? String(+yen.toPrecision(2)) : yen < 100 ? yen.toFixed(1) : Math.round(yen).toLocaleString('ja-JP')) + '円',
    led: time(wh / HOME.led * 3600),
    aircon: time(wh / HOME.aircon * 3600),
    phone: c < 1 ? n(c * 100) + '%' : n(c) + '回分'
  };
};
