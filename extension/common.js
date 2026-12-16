// 根拠: Elsworth et al. (Google, 2025) 表2。質問1回あたりの中央値
var GM = {
  wh: 0.24, co2: 0.03, water: 0.26,
  api: 'https://script.google.com/macros/s/AKfycbyOkJlWK38_y4-VEzndgFDyyqXlStvHOI5yqixAD5JZ5Vmdc2dKjvI5aW6cAWfCr-4/exec',
  day(n = 0) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); },
  fmt(v, d = 2) { return v.toLocaleString('ja-JP', { minimumFractionDigits: d, maximumFractionDigits: d }); },
  // 参加中はサーバーの記録＋未送信分、参加前はこのブラウザの記録
  today(o) {
    const s = o.me && o.state, t = GM.day();
    if (!s) return (o.days || {})[t] || 0;
    const x = s.days.find(d => d.d === t);
    return (x ? x.c : 0) + (o.pending || 0);
  },
  MIN_WEEK: 5,
  MIN_PREV: 5,
  MIN_DAYS: 30,
  MAX_RATIO: 2.5,
  // 未参加時にローカル記録から直近7日・30日を集計
  localCounts(o) {
    const days = o.days || {};
    let w = 0, m = 0;
    for (let i = 0; i < 30; i++) {
      const c = days[GM.day(i)] || 0;
      if (i < 7) w += c;
      m += c;
    }
    return { w, m };
  },
  // o.days の最古記録日から今日までの観測日数（当日含む）。記録がなければ null
  obsDays(o) {
    const days = o && o.days;
    if (!days || typeof days !== 'object') return null;
    const toDay = s => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
      return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : NaN;
    };
    let min = Infinity;
    for (const k in days) {
      if (!(days[k] > 0)) continue;
      const v = toDay(k);
      if (v < min) min = v;
    }
    if (!Number.isFinite(min)) return null;
    return toDay(GM.day(0)) - min + 1;
  },
  // 直近7日 w とその前の23日平均 (m-w)/23*7 を比べて改善率と効率ティアを算出
  // obsDays（任意）: ローカル最古記録日からの観測日数。30日未満なら計測中
  pace(w, m, obsDays) {
    const prev23 = Math.max(0, m - w);
    const base = prev23 / 23 * 7;
    const pending = reason => ({ ready: false, reason, w, m, prev23, base, improve: null, delta: null, improvePct: null, tier: '-', label: '計測中' });
    if (w < GM.MIN_WEEK) return pending('week');
    if (obsDays != null && obsDays < GM.MIN_DAYS) return pending('days');
    if (prev23 < GM.MIN_PREV || base < 1) return pending('base');
    if (w / base > GM.MAX_RATIO) return pending('ratio');
    const delta = (w - base) / base;
    const improve = (base - w) / base;
    const pct = Math.round(Math.abs(improve) * 100);
    const improvePct = pct === 0 ? 0 : (improve > 0 ? pct : -pct);
    let tier = 'C', label = '活用おおめ';
    if (improvePct >= 20) { tier = 'S'; label = 'とてもスリム'; }
    else if (improvePct >= 5) { tier = 'A'; label = 'スリム'; }
    else if (improvePct >= -10) { tier = 'B'; label = '安定ペース'; }
    return { ready: true, reason: '', w, m, prev23, base, improve, delta, improvePct, tier, label };
  },
  paceText(p) {
    if (!p.ready) return '計測中';
    const pct = p.improvePct ?? (Math.round(Math.abs(p.improve) * 100) * (p.improve < 0 ? -1 : 1));
    if (pct === 0) return '前のペース並み（±0%）';
    if (pct > 0) return `前より ${pct}% スリム`;
    return `前より +${-pct}% 多め`;
  },
  paceShort(p) {
    if (!p.ready) return '計測中';
    const pct = p.improvePct ?? (Math.round(Math.abs(p.improve) * 100) * (p.improve < 0 ? -1 : 1));
    if (pct === 0) return '±0%';
    if (pct > 0) return `${pct}%スリム`;
    return `+${-pct}%`;
  },
  // 参加中の全メンバー（未送信分反映済み）と今週のチーム合計を返す
  team(o) {
    if (!(o.me && o.state && Array.isArray(o.state.rank))) return null;
    const pend = o.pending || 0;
    const myObs = GM.obsDays(o);
    const members = o.state.rank.map(x => {
      const w = x.w + (x.me ? pend : 0);
      const m = x.m + (x.me ? pend : 0);
      const t = x.t + (x.me ? pend : 0);
      return { ...x, w, m, t, pace: GM.pace(w, m, x.me ? myObs : undefined) };
    });
    const weekTotal = members.reduce((s, x) => s + x.w, 0);
    const me = members.find(x => x.me) || null;
    return { members, me, weekTotal, count: members.length };
  }
};
