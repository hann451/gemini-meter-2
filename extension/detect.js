// 質問を送ったことを、画面の変化だけで見分ける（2026年12月の実際のGeminiで測って決めた）。
// 質問直後は「質問の数 > 回答の数」になる。過去の会話を開いたときも一瞬同じになるので、送信操作と組で見る。
// 読むのは要素の個数と、入力欄が空かどうかだけ。文章は保存も送信もしない。
function watchGemini(onAsk) {
  const count = s => document.querySelectorAll(s).length;
  const now = () => ({ u: count('user-query'), m: count('model-response'), path: location.pathname });
  const editor = () => document.querySelector('rich-textarea .ql-editor[contenteditable="true"], .ql-editor[contenteditable="true"]');
  const filled = () => { const e = editor(); return !!e && e.textContent.trim() !== ''; };
  let g = null, weak = 0;                       // g: まだ数えていない操作
  const arm = strong => {
    if (!strong && g && g.strong && Date.now() - g.t < 5000) return;
    clearTimeout(weak); weak = 0;
    const me = g = { ...now(), strong, t: Date.now(), had: filled() };
    if (strong) setTimeout(() => {              // 予備: Geminiの部品名が変わって個数を数えられないとき
      if (g === me && me.had && !filled() && !count('user-query')) hit('backup');
    }, 5000);
    check();
  };
  const hit = how => { g = null; clearTimeout(weak); weak = 0; onAsk(how); };
  const waiting = n => n.u - n.m > g.u - g.m;
  function check() {
    if (!g) return;
    if (Date.now() - g.t > 8000) { g = null; clearTimeout(weak); weak = 0; return; }
    const n = now();
    if (g.strong) { if (n.u > g.u || waiting(n)) hit('send'); return; }
    // 会話の中のボタンや候補カードを押したあと、同じ会話で質問がちょうど1つ増えたら数える。
    // 回答がすぐ出ても逃さないよう、待ち時間は見ない。
    const home = /\/(app|gem\/[^/]+)\/?$/.test(g.path);
    if (n.u === g.u + 1 && (n.path === g.path && g.u > 0 || home && g.u === 0)) { hit('button'); return; }
    // 編集や作り直しなど質問の数が増えない操作は、回答待ちが0.8秒続いたときだけ数える
    const ok = waiting(n) && (n.path === g.path || !/\/(app|gem\/[^/]+)\/\w+/.test(g.path) && n.u <= 1);
    if (!ok) { clearTimeout(weak); weak = 0; }
    else if (!weak) weak = setTimeout(() => { weak = 0; if (g && !g.strong && waiting(now())) hit('button'); }, 800);
  }
  const key = e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && e.target.closest?.('.ql-editor') && filled()) arm(true);
  };
  const click = e => {
    if (e.composedPath?.().some(el => el?.id === 'gemini-power-meter')) return;
    const t = e.target; if (!t.closest) return;
    if (t.closest('.send-button, [data-test-id="send-button-container"]')) { if (filled() || count('uploader-file-preview, .file-preview-container')) arm(true); return; }
    if (t.closest('[data-test-id="regenerate-option"]')) { arm(true); return; }
    if (t.closest('a[href], nav, [data-test-id="conversation"], bard-sidenav, side-navigation-v2, .ql-editor')) { if (g && !g.strong) g = null; return; }
    if (t.closest('.follow-up-button, follow-up')) { arm(true); return; }   // 回答の下に出る候補
    arm(false);
  };
  addEventListener('keydown', key, true);
  addEventListener('click', click, true);
  const mo = new MutationObserver(check);
  mo.observe(document.documentElement, { childList: true, subtree: true });
  return () => { removeEventListener('keydown', key, true); removeEventListener('click', click, true); mo.disconnect(); };
}
