#!/usr/bin/env python3
"""冒頭キャッチGIF（2.8秒）を作る。機能紹介デモ demo.gif の前に置く単体GIF。

ブリーフ /tmp/intro-catch-brief.md（2026-12-19）の演出:
- 0.00-0.65s 待機浮遊: 中央やや左の濃緑バッジ（葉＋稲妻、「軽い質問の 2.2倍」）が上下±4px、
  下に「ヘリウム標準」がフェードイン。葉もゆっくり揺れる
- 0.65-1.15s 右→左の突風: 風ライン2本、バッジが左へ傾き（CSSの-22deg）ながら左外へ加速退場
- 1.15-1.25s 何もない間
- 1.25-1.85s 右端から帰還: 12deg→0degで起き上がりながら減速進入、中央に着地して軽く弾む。
  着地で値が「23倍」に切り替わり、下ラベル「Neon高（同じ質問で約8.5倍の差）」
- 1.85-2.25s 葉が豆電球スパークを一瞬光らせ、メインコピー「問うたび、比べるたび、わかる。」が定着
- 2.25-2.80s 余韻ホールド（完全な静止。本編デモへ静かにつなぐ）
色: 背景 #FAFAFA、濃緑 #1B4332、白文字、スパーク #D8F3DC、コピー #1F2933、補足 #6B7280、
風ライン #CBD5E1。信号色・黄色のベタ・罪悪感表現は使わない。

既存デモ build_demo_compare.py の作法に合わせる:
1160x840、30fps（静止フレームは duration に畳む）。GIFの遅延は1/100秒単位なので、
各フレームの遅延を累積時刻の丸め差（3,3,4cs の繰り返し）で決めて平均ちょうど30fpsにする。
256色の全体パレット＋誤差拡散ディザ（変化した矩形だけ再ディザ）で書き出す。フォントは NotoSansCJK。
合成PNGは容量の大きい ~/.cache 側に置き（/tmp は小さい）、終わったら消す。
全フレームを2倍で描いてから縮小し、回転・曲線・文字のアンチエイリアスを効かせる。

検証（product_demo_video / visual_interaction_verification）:
タイムラインではなく書き出したGIFそのものを読み戻し、場面ごとの確認フレーム、全84フレームの
コンタクトシート、1フレームごとのバッジ位置と移動量（motion.csv）を ~/.cache/intro-catch-check/ に保存する。
倍率には分母（「軽い質問の」）を添え、推定であることを上端に常時出す（本編デモと同じ位置）。
"""
import csv, hashlib, math, shutil, subprocess
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageSequence

MEDIA = Path.home() / "workspace/gemini-meter-private/docs/media"
GIF = MEDIA / "intro-catch.gif"
WORK = Path.home() / ".cache/intro-catch-out"      # 合成PNG（終わったら消す）
CHECK = Path.home() / ".cache/intro-catch-check"   # 目視確認用（残す）
W, H, FPS, DUR = 1160, 840, 30, 2.8
NF = round(DUR * FPS)          # 84フレーム
SS = 2                         # 2倍で描いて縮小
MAX_BYTES = 25 * 1024 * 1024
DITHER = "floyd_steinberg"
REG = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
BOLD = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
_fonts = {}

def F(size, bold=False):
    """size は最終表示（1倍）でのピクセル数。2倍描画用のフォントを返す。"""
    px = max(1, round(size * SS))
    k = (px, bold)
    if k not in _fonts:
        _fonts[k] = ImageFont.truetype(BOLD if bold else REG, px)
    return _fonts[k]

def S(v):
    return v * SS

BG = (250, 250, 250)         # #FAFAFA
BADGE = (27, 67, 50)         # #1B4332 濃緑
WHITE = (255, 255, 255)
SPARK = (216, 243, 220)      # #D8F3DC
INK = (31, 41, 51)           # #1F2933 コピー
SUB = (107, 114, 128)        # #6B7280 補足
WIND = (203, 213, 225)       # #CBD5E1 風ライン
PILL_LINE = (226, 232, 240)

def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))

def clamp01(t):
    return min(1.0, max(0.0, t))

def prog(t, t0, t1):
    if t1 <= t0:
        return 1.0 if t >= t0 else 0.0
    return clamp01((t - t0) / (t1 - t0))

def ease_out(t):
    t = clamp01(t)
    return 1 - (1 - t) ** 3

def ease_in(t):
    t = clamp01(t)
    return t ** 3

def ease_io(t):
    t = clamp01(t)
    return t * t * (3 - 2 * t)

# ---- レイアウト（1倍の座標） ----
HX0, HX1, HY = 500, 580, 330   # 待機位置（中央やや左）/ 着地位置（中央）/ バッジ中心y
LABEL_Y, COPY_Y = 452, 560
BADGE_H, BADGE_R = 128, 64
LOGO_CX, LOGO_R = 64, 44       # ロゴ円はピル左端の角丸と同心
TEXT_X, PAD_R, GAP = 130, 46, 12
SMALL, BIG = 28, 64
SMALL_TXT = "軽い質問の"
VALUES = ("2.2倍", "23倍")
COPY = "問うたび、比べるたび、わかる。"
MARGIN = 40                    # 影・回転のための透明余白
LEAF_L = 58

_md = ImageDraw.Draw(Image.new("L", (1, 1)))

def tl(text, size, bold=False):
    return _md.textlength(text, font=F(size, bold)) / SS

def group_w(v):
    return tl(SMALL_TXT, SMALL) + GAP + tl(v, BIG, True)

GROUP_MAX = max(group_w(v) for v in VALUES)
BADGE_W = round(TEXT_X + GROUP_MAX + PAD_R)   # 値が変わってもピル幅は固定（跳ばせない）
SPR_W, SPR_H = BADGE_W + 2 * MARGIN, BADGE_H + 2 * MARGIN

# ---- バッジ（スプライト） ----
_static = {}

def sprite_base():
    if "base" not in _static:
        size = (S(SPR_W), S(SPR_H))
        box = [S(MARGIN), S(MARGIN), S(MARGIN + BADGE_W) - 1, S(MARGIN + BADGE_H) - 1]
        mask = Image.new("L", size, 0)
        ImageDraw.Draw(mask).rounded_rectangle(box, radius=S(BADGE_R), fill=255)
        sh = Image.new("L", size, 0)
        ImageDraw.Draw(sh).rounded_rectangle([box[0], box[1] + S(8), box[2], box[3] + S(8)],
                                             radius=S(BADGE_R), fill=46)
        sh = sh.filter(ImageFilter.GaussianBlur(S(10)))
        base = Image.new("RGBA", size, BADGE + (0,))
        base.putalpha(sh)
        base = Image.composite(Image.new("RGBA", size, BADGE + (255,)), base, mask)
        _static["base"], _static["mask"] = base, mask
    return _static["base"], _static["mask"]

BOLT = [(0.05, 0.30), (-0.12, -0.03), (-0.01, -0.03), (-0.06, -0.30), (0.12, 0.04), (0.01, 0.04)]

def sprite(value, vscale, leaf_ang, spark, j):
    base, mask = sprite_base()
    im = base.copy()
    lcx, lcy = MARGIN + LOGO_CX, MARGIN + BADGE_H / 2
    if spark > 0:
        # 豆電球の発光: ロゴの周りに淡い光（ピルの外へははみ出さない）
        glow = Image.new("RGBA", im.size, SPARK + (0,))
        r = LOGO_R + 10
        ImageDraw.Draw(glow).ellipse([S(lcx - r), S(lcy - r), S(lcx + r), S(lcy + r)],
                                     fill=SPARK + (round(150 * spark),))
        glow = glow.filter(ImageFilter.GaussianBlur(S(9)))
        glow.putalpha(ImageChops.multiply(glow.getchannel("A"), mask))
        im = Image.alpha_composite(im, glow)
    d = ImageDraw.Draw(im)
    disc = mix(BADGE, WHITE, 0.10 + 0.14 * spark)
    d.ellipse([S(lcx - LOGO_R), S(lcy - LOGO_R), S(lcx + LOGO_R), S(lcy + LOGO_R)], fill=disc)
    if spark > 0.05:
        # スパークの短い光条（長さはフレームごとに少し揺らしてビリビリさせる）
        rc = mix(BADGE, SPARK, min(1.0, spark * 1.2))
        r0 = LOGO_R + 4
        for k in range(8):
            a = math.radians(k * 45 + 22.5)
            ln = (7 + 7 * ((k * 5 + j * 3) % 4) / 3) * spark
            p0 = (S(lcx + r0 * math.cos(a)), S(lcy - r0 * math.sin(a)))
            p1 = (S(lcx + (r0 + ln) * math.cos(a)), S(lcy - (r0 + ln) * math.sin(a)))
            d.line([p0, p1], fill=rc, width=int(S(3)))
    # 葉（先端が右上）。稲妻は葉の軸に沿わせ、葉からはみ出さない大きさにする
    th = math.radians(48 + leaf_ang)
    ux, uy = math.cos(th), -math.sin(th)
    nx, ny = -uy, ux
    L = LEAF_L
    cx, cy = lcx + ux * 0.07 * L, lcy + uy * 0.07 * L

    def P(across, along):
        return (S(cx + along * ux + across * nx), S(cy + along * uy + across * ny))

    side_a, side_b = [], []
    for i in range(33):
        u = i / 32
        w = 0.30 * L * max(0.0, math.sin(math.pi * u)) ** 0.75 * (1.08 - 0.2 * u)
        along = (u - 0.5) * L
        side_a.append(P(w, along))
        side_b.append(P(-w, along))
    leaf_c = mix(mix(BADGE, SPARK, 0.9), WHITE, spark)
    d.line([P(0, -0.5 * L), P(-0.04 * L, -0.66 * L)], fill=leaf_c, width=int(S(3.5)))
    d.polygon(side_a + side_b[::-1], fill=leaf_c)
    d.polygon([P(a * L, b * L) for a, b in BOLT], fill=BADGE)
    # 文字: 「軽い質問の」（分母）＋倍率。グループはテキスト域の中央に置く
    base_y = MARGIN + BADGE_H / 2 + 22
    gx = MARGIN + TEXT_X + (GROUP_MAX - group_w(value)) / 2
    d.text((S(gx), S(base_y)), SMALL_TXT, font=F(SMALL), fill=mix(BADGE, WHITE, 0.82), anchor="ls")
    vx = gx + tl(SMALL_TXT, SMALL) + GAP
    d.text((S(vx), S(base_y)), value, font=F(BIG * vscale, True), fill=WHITE, anchor="ls")
    return im

# ---- タイムライン ----

def state(t):
    s = dict(show=True, x=float(HX0), y=float(HY), angle=0.0, value=VALUES[0],
             vscale=1.0, leaf=0.0, spark=0.0)
    if t < 0.65:
        # 待機浮遊: 上下±4px、葉はゆっくり揺れる。0.65秒で中心に戻り上向きに動いている
        w = 2 * math.pi * t / 0.65
        s["y"] = HY - 4 * math.sin(w)
        s["leaf"] = 6 * math.sin(w)
    elif t < 1.15:
        a = ease_out(prog(t, 0.66, 0.86))
        s["x"] = HX0 - (HX0 + 360) * ease_in(prog(t, 0.70, 1.12))
        s["y"] = HY - 26 * ease_io(prog(t, 0.66, 1.12))
        s["angle"] = 22 * a   # PILは反時計回りが正。CSSの -22deg（上端が左へ傾く）に当たる
        s["leaf"] = 16 * math.sin(2 * math.pi * (t - 0.65) / 0.2) * a
    elif t < 1.25:
        s["show"] = False     # 何もない間
    else:
        q = prog(t, 1.25, 1.70)
        e = ease_out(q)
        xr = W + 360
        s["x"] = xr + (HX1 - xr) * e
        s["angle"] = -12 * (1 - ease_io(q))   # CSSの 12deg（時計回り）→ 0
        s["leaf"] = -10 * (1 - e)
        if t < 1.70:
            s["y"] = HY - 16 * (1 - e)
        else:
            s["y"] = HY - 8 * math.sin(math.pi * prog(t, 1.70, 1.86))   # 着地の軽い弾み
            s["value"] = VALUES[1]
            s["vscale"] = 1 + 0.16 * (1 - ease_out(prog(t, 1.70, 1.84)))
        rise = ease_out(prog(t, 1.85, 1.91))
        fall = 1 - ease_io(prog(t, 1.93, 2.20))
        s["spark"] = rise * fall
    return s

WIND_LINES = [  # (開始, 終了, y, 長さ, 揺れ幅)
    (0.65, 1.00, HY - 100, 300, 7),
    (0.71, 1.08, HY + 88, 230, 5),
]

def draw_wind(img, t):
    for t0, t1, y, length, amp in WIND_LINES:
        p = prog(t, t0, t1)
        if p <= 0 or p >= 1:
            continue
        head = W + 40 - (W + 80 + length) * ease_io(p)
        fade = min(1.0, p / 0.15, (1 - p) / 0.25)
        n = 32
        pts = []
        for k in range(n + 1):
            x = head + length * k / n
            yy = y + amp * math.sin(2 * math.pi * 0.9 * k / n + 0.4)
            pts.append((S(x), S(yy)))
        m = Image.new("L", img.size, 0)
        md = ImageDraw.Draw(m)
        md.line(pts, fill=255, width=int(S(5)), joint="curve")
        r = S(2.5)
        hx, hy = pts[0]
        md.ellipse([hx - r, hy - r, hx + r, hy + r], fill=255)
        # 先頭（左端）が濃く、尾（右）に向かって消える
        row = []
        for px in range(img.width):
            u = (px / SS - head) / length
            a = 0.0 if (u < -0.05 or u > 1) else (1 - max(u, 0.0)) ** 1.3
            row.append(round(255 * fade * a))
        g = Image.new("L", (img.width, 1))
        g.putdata(row)
        g = g.resize(img.size, Image.NEAREST)
        img.paste(WIND, (0, 0, img.width, img.height), ImageChops.multiply(m, g))

def draw_estimate(d):
    text = "数値はすべて推定"
    tw = tl(text, 15, True)
    d.rounded_rectangle([S(W / 2 - tw / 2 - 16), S(28), S(W / 2 + tw / 2 + 16), S(62)],
                        radius=S(17), fill=WHITE, outline=PILL_LINE, width=int(S(2)))
    d.text((S(W / 2), S(45)), text, font=F(15, True), fill=SUB, anchor="mm")

def render(j):
    t = j / FPS
    st = state(t)
    if st["spark"] > 0:
        st["spark"] *= (1.0, 0.72, 0.9)[j % 3]
    img = Image.new("RGB", (S(W), S(H)), BG)
    d = ImageDraw.Draw(img)
    draw_estimate(d)
    draw_wind(img, t)
    # 下ラベル: ヘリウム標準（待機）
    pin = ease_out(prog(t, 0.12, 0.45))
    a = pin * (1 - ease_io(prog(t, 0.66, 0.82)))
    if a > 0:
        d.text((S(HX0), S(LABEL_Y + 10 * (1 - pin))), "ヘリウム標準", font=F(26, True),
               fill=mix(BG, SUB, a), anchor="mm")
    # 下ラベル: Neon高（帰還後）
    p = ease_out(prog(t, 1.74, 2.02))
    if p > 0:
        head, tail = "Neon高", "（同じ質問で約8.5倍の差）"
        w1, w2 = tl(head, 26, True), tl(tail, 26)
        x0 = HX1 - (w1 + w2) / 2
        y = LABEL_Y + 10 * (1 - p)
        d.text((S(x0), S(y)), head, font=F(26, True), fill=mix(BG, BADGE, p), anchor="lm")
        d.text((S(x0 + w1), S(y)), tail, font=F(26), fill=mix(BG, SUB, p), anchor="lm")
    # メインコピー
    c = ease_out(prog(t, 1.90, 2.25))
    if c > 0:
        d.text((S(W / 2), S(COPY_Y + 14 * (1 - c))), COPY, font=F(50, True),
               fill=mix(BG, INK, c), anchor="mm")
    # バッジ
    if st["show"]:
        spr = sprite(st["value"], st["vscale"], st["leaf"], st["spark"], j)
        if abs(st["angle"]) > 0.01:
            spr = spr.rotate(st["angle"], resample=Image.BICUBIC, expand=True,
                             fillcolor=BADGE + (0,))
        img.paste(spr, (round(S(st["x"]) - spr.width / 2), round(S(st["y"]) - spr.height / 2)), spr)
    return img.resize((W, H), Image.LANCZOS), st

# ---- GIF書き出し（build_demo_compare.py と同じ遅延処理） ----

def gif_delays(counts):
    """各エントリ（連続フレーム数）の遅延cs。累積時刻を丸めた差なので平均は正確に1/FPS秒。"""
    out, acc = [], 0
    for c in counts:
        a = round(100 * acc / FPS); acc += c
        out.append(round(100 * acc / FPS) - a)
    return out

def patch_gif_delays(path, delays):
    """GIFの各 Graphic Control Extension の遅延を書き換える（画像数と一致を確認）。"""
    data = bytearray(path.read_bytes())
    i = 13
    if data[10] & 0x80:
        i += 3 * (2 ** ((data[10] & 7) + 1))
    k = imgs = 0
    while data[i] != 0x3B:
        if data[i] == 0x21:
            if data[i + 1] == 0xF9:
                data[i + 4] = delays[k] & 0xFF
                data[i + 5] = delays[k] >> 8
                k += 1
            i += 2
        elif data[i] == 0x2C:
            pf = data[i + 9]
            i += 10
            if pf & 0x80:
                i += 3 * (2 ** ((pf & 7) + 1))
            i += 1
            imgs += 1
        else:
            raise ValueError(f"unexpected block {data[i]:#x} at {i}")
        while data[i] != 0:
            i += data[i] + 1
        i += 1
    assert k == imgs == len(delays), (k, imgs, len(delays))
    path.write_bytes(data)

# ---- 検証用の書き出し（GIFを読み戻して確認する） ----

CHECKS = [
    (0.00, "idle-start"), (0.33, "idle-float"), (0.60, "helium-label"),
    (0.75, "gust-tilt"), (0.90, "gust-mid"), (1.05, "gust-exit"),
    (1.20, "blank"), (1.30, "return-enter"), (1.50, "return-mid"),
    (1.70, "landing-23x"), (1.77, "bounce"), (1.90, "spark-peak"),
    (2.05, "copy-in"), (2.25, "copy-set"), (2.78, "hold-end"),
]

def save_checks(rows):
    im = Image.open(GIF)
    frames, starts, acc = [], [], 0
    for fr in ImageSequence.Iterator(im):
        starts.append(acc)
        acc += fr.info.get("duration", 0)
        frames.append(fr.convert("RGB"))

    def at(sec):
        ms = sec * 1000 + 0.5
        return frames[max(i for i, s in enumerate(starts) if s <= ms)]

    for i, (sec, name) in enumerate(CHECKS):
        at(sec).save(CHECK / f"{i:02d}_{sec:.2f}s_{name}.png")
    # 全フレームのコンタクトシート（30fpsの各時刻でGIFが表示している画）
    tw_, th_, cols = W // 5, H // 5, 12
    nrows = math.ceil(NF / cols)
    sheet = Image.new("RGB", (cols * tw_, nrows * (th_ + 20)), WHITE)
    sd = ImageDraw.Draw(sheet)
    small = ImageFont.truetype(REG, 14)
    for j in range(NF):
        x, y = (j % cols) * tw_, (j // cols) * (th_ + 20)
        sheet.paste(at(j / FPS).resize((tw_, th_), Image.LANCZOS), (x, y + 20))
        sd.text((x + 4, y + 2), f"{j:02d}  {j / FPS:.2f}s", font=small, fill=INK)
    sheet.save(CHECK / "contact_sheet.png")
    # 1フレームごとの位置と移動量（等幅の大きな段差やテレポートがないかを見る）
    prev = None
    with open(CHECK / "motion.csv", "w", newline="") as f:
        wr = csv.writer(f)
        wr.writerow(["frame", "t", "show", "x", "y", "angle", "spark", "dx", "dy"])
        for r in rows:
            dx = dy = ""
            if prev and prev["show"] and r["show"]:
                dx, dy = round(r["x"] - prev["x"], 2), round(r["y"] - prev["y"], 2)
            wr.writerow([r["j"], r["t"], r["show"], r["x"], r["y"], r["angle"], r["spark"], dx, dy])
            prev = r
    for name, t0, t1 in (("gust", 0.65, 1.15), ("return", 1.25, 1.86)):
        seg = [r for r in rows if t0 <= r["t"] <= t1 and r["show"]]
        steps = [abs(b["x"] - a["x"]) for a, b in zip(seg, seg[1:])]
        jumps = [abs(b - a) for a, b in zip(steps, steps[1:])]
        if steps:
            print(f"motion {name}: max step {max(steps):.1f}px, "
                  f"max step change {max(jumps) if jumps else 0:.1f}px")
    return acc, len(frames)

def main():
    MEDIA.mkdir(parents=True, exist_ok=True)
    for p in (WORK, CHECK):
        if p.exists():
            shutil.rmtree(p)
        p.mkdir(parents=True)
    entries, rows, prev_hash = [], [], None   # entries: [path, 連続フレーム数]
    for j in range(NF):
        img, st = render(j)
        rows.append(dict(j=j, t=round(j / FPS, 4), show=int(st["show"]),
                         x=round(st["x"], 2), y=round(st["y"], 2),
                         angle=round(st["angle"], 2), spark=round(st["spark"], 3)))
        h = hashlib.md5(img.tobytes()).hexdigest()
        if h == prev_hash and entries:
            entries[-1][1] += 1   # 静止フレームは畳む
            continue
        prev_hash = h
        p = WORK / f"{len(entries):04d}.png"
        img.save(p, compress_level=1)
        entries.append([p, 1])
    total = sum(c for _, c in entries) / FPS
    print("frames", NF, "unique", len(entries), "=", round(total, 3), "s")
    lst = WORK / "list.txt"
    with open(lst, "w") as f:
        for p, c in entries:
            f.write(f"file '{p}'\nduration {c / FPS:.6f}\n")
        # 末尾の file 行の重複は付けない（passthrough だと余分な1フレームになる）
    pal = WORK / "pal.png"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0",
                    "-i", str(lst),
                    "-vf", "palettegen=max_colors=256:reserve_transparent=0:stats_mode=full",
                    str(pal)], check=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0",
                    "-i", str(lst), "-i", str(pal),
                    "-lavfi", f"paletteuse=dither={DITHER}:diff_mode=rectangle",
                    "-fps_mode", "passthrough", "-loop", "0", str(GIF)], check=True)
    patch_gif_delays(GIF, gif_delays([c for _, c in entries]))
    size = GIF.stat().st_size
    assert size <= MAX_BYTES, f"GIF too large: {size} bytes"
    total_ms, n_img = save_checks(rows)
    assert abs(total_ms - DUR * 1000) <= 10, total_ms
    shutil.rmtree(WORK, ignore_errors=True)
    print("wrote", GIF, f"{size} bytes ({size / 1024 / 1024:.2f} MB),",
          f"{n_img} images, {total_ms / 1000:.2f} s, avg {NF / (total_ms / 1000):.2f} fps")
    print("check frames:", CHECK)

if __name__ == "__main__":
    main()
