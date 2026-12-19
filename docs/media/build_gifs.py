#!/usr/bin/env python3
"""Gemini電力メーター 紹介GIF 3本を生成する。

PaperBridge方式: 1160x720（ステージ640 + キャプション帯80）、
静止UI＋演出カーソル（eased移動、1つだけ）、ffmpeg palette GIF。
実画面録画の代わりに現行UIをPILで描画する。
"""
import math, subprocess, shutil
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
FRAMES = ROOT / "frames"
W, H, STAGE = 1160, 720, 640
FPS = 12
REG = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
BOLD = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
_fonts = {}
def F(size, bold=False):
    k = (size, bold)
    if k not in _fonts:
        _fonts[k] = ImageFont.truetype(BOLD if bold else REG, size)
    return _fonts[k]

# palette (current design: white base, green badge)
BG = (243, 246, 244); INK = (29, 42, 32); SUB = (85, 102, 90)
GREEN = (31, 110, 70); GREEN_D = (24, 88, 56); LEAF = (47, 125, 79)
LEAF_SOFT = (227, 241, 230); LINE = (205, 220, 210); WHITE = (255, 255, 255)
AMBER = (240, 179, 90); YEL = (255, 212, 59); BAND = (20, 42, 30)

def clamp(v, a=0.0, b=1.0): return max(a, min(b, v))
def ease(u): u = clamp(u); return 1 - (1 - u) ** 3
def ease_io(u): u = clamp(u); return u * u * (3 - 2 * u)
def lerp(a, b, u): return a + (b - a) * u
def rr(d, box, r, **kw): d.rounded_rectangle(box, radius=r, **kw)
def text(d, xy, s, size=20, bold=False, fill=INK, anchor="la"):
    d.text(xy, s, font=F(size, bold), fill=fill, anchor=anchor)
def tw(d, s, size=20, bold=False): return d.textlength(s, font=F(size, bold))

def caption(img, s, sub=""):
    d = ImageDraw.Draw(img)
    d.rectangle([0, STAGE, W, H], fill=BAND)
    d.ellipse([36, STAGE + 30, 48, STAGE + 42], fill=(124, 203, 147))
    text(d, (64, STAGE + 40), s, 27, True, WHITE, "lm")
    if sub:
        text(d, (W - 36, STAGE + 40), sub, 19, False, (170, 200, 180), "rm")

def leaf(d, cx, cy, s=18, rot=0.0, fill=WHITE, vein=None):
    """葉＋稲妻ロゴを簡易描画。rot はラジアン。"""
    pts = []
    for i in range(25):
        a = i / 24 * 2 * math.pi
        # leaf shape: pointed ellipse
        r = s * (0.55 + 0.45 * math.cos(a)) * 0.72
        x = math.cos(a) * s * 0.62
        y = math.sin(a) * r * 0.8 - x * 0.35
        xr = x * math.cos(rot) - y * math.sin(rot)
        yr = x * math.sin(rot) + y * math.cos(rot)
        pts.append((cx + xr, cy + yr))
    d.polygon(pts, outline=fill, width=max(2, s // 7))
    # bolt
    b = [(-0.08, -0.42), (0.22, -0.42), (0.02, -0.02), (0.24, -0.02),
         (-0.14, 0.46), (-0.02, 0.08), (-0.24, 0.08)]
    bp = []
    for x, y in b:
        x, y = x * s, y * s
        bp.append((cx + x * math.cos(rot) - y * math.sin(rot),
                   cy + x * math.sin(rot) + y * math.cos(rot)))
    d.polygon(bp, fill=vein or fill)

def bulb(d, cx, cy, s=18, glow=0.0, shake=0.0, t=0.0):
    cx += math.sin(t * 90) * shake; cy += math.cos(t * 113) * shake * 0.7
    if glow > 0:
        for r, a in [(s * 1.9, 40), (s * 1.45, 70)]:
            d.ellipse([cx - r, cy - r, cx + r, cy + r],
                      fill=(255, 230, 150) if a > 50 else (255, 243, 200))
    d.ellipse([cx - s * 0.62, cy - s * 0.72, cx + s * 0.62, cy + s * 0.5],
              outline=(255, 255, 255), width=3,
              fill=(255, 224, 130) if glow > 0.3 else None)
    # filament zigzag
    pts = [(cx - s * 0.3, cy + s * 0.28), (cx - s * 0.15, cy - s * 0.12),
           (cx, cy + s * 0.16), (cx + s * 0.15, cy - s * 0.12),
           (cx + s * 0.3, cy + s * 0.28)]
    d.line(pts, fill=(255, 170, 40), width=3, joint="curve")
    d.rectangle([cx - s * 0.26, cy + s * 0.52, cx + s * 0.26, cy + s * 0.78],
                fill=(220, 228, 222))
    for i in range(3):
        y = cy + s * (0.56 + i * 0.08)
        d.line([cx - s * 0.26, y, cx + s * 0.26, y], fill=SUB, width=1)

def badge(d, x, y, mult="23", total="約37 Wh・6回", mode="leaf", t=0.0,
          scale=1.0, leaf_dx=0.0, leaf_dy=0.0, leaf_rot=0.0, leaf_alpha=1.0):
    """右上バッジ。x,y は左上。戻り値 (w,h)"""
    w, h = int(300 * scale), int(64 * scale)
    rr(d, [x, y, x + w, y + h], h // 2, fill=GREEN)
    cx, cy = x + 38 * scale + leaf_dx, y + h / 2 + leaf_dy
    if mode == "bulb":
        glow = 0.55 + 0.45 * math.sin(t * 22) ** 2
        if math.sin(t * 3.1) > 0.92: glow = 1.0
        bulb(d, cx, cy, 20 * scale, glow=glow, shake=1.4, t=t)
    elif leaf_alpha > 0.02:
        col = tuple(int(lerp(GREEN[i], WHITE[i], leaf_alpha)) for i in range(3))
        leaf(d, cx, cy, 19 * scale, rot=leaf_rot, fill=col, vein=col)
    text(d, (x + 72 * scale, y + 20 * scale), "軽い質問の", int(19 * scale), False, WHITE, "lm")
    text(d, (x + 72 * scale + tw(d, "軽い質問の", int(19 * scale)) + 8, y + 19 * scale),
         mult, int(34 * scale), True, WHITE, "lm")
    mx = x + 72 * scale + tw(d, "軽い質問の", int(19 * scale)) + 14 + tw(d, mult, int(34 * scale), True)
    text(d, (mx, y + 21 * scale), "倍", int(19 * scale), False, WHITE, "lm")
    text(d, (x + 72 * scale, y + 46 * scale), f"今日 {total}", int(17 * scale), False,
         (205, 235, 215), "lm")
    return w, h

def cursor(d, x, y, click=0.0):
    if click > 0:
        r = 8 + click * 22
        d.ellipse([x - r, y - r, x + r, y + r], outline=(47, 125, 79), width=3)
    pts = [(x, y), (x, y + 26), (x + 7, y + 20), (x + 11, y + 30),
           (x + 15, y + 28), (x + 11, y + 18), (x + 19, y + 18)]
    d.polygon(pts, fill=WHITE, outline=INK, width=2)

def browser(d, url="gemini.google.com", x=60, y=36, w=1040, h=568):
    rr(d, [x, y, x + w, y + h], 18, fill=WHITE, outline=LINE, width=2)
    d.rounded_rectangle([x, y, x + w, y + 52], radius=18, fill=(232, 238, 234))
    d.rectangle([x, y + 34, x + w, y + 52], fill=(232, 238, 234))
    for i, c in enumerate([(240, 120, 110), (245, 200, 100), (120, 200, 140)]):
        d.ellipse([x + 20 + i * 28, y + 18, x + 36 + i * 28, y + 34], fill=c)
    rr(d, [x + 120, y + 10, x + w - 120, y + 42], 16, fill=WHITE)
    text(d, (x + w / 2, y + 26), url, 17, False, SUB, "mm")
    return x, y + 52, w, h - 52

def chat_base(d, bx, by, bw, bh, question=None, answer_lines=0, typing=0.0):
    # sidebar
    d.rectangle([bx, by, bx + 210, by + bh], fill=(247, 249, 247))
    d.line([bx + 210, by, bx + 210, by + bh], fill=LINE, width=1)
    text(d, (bx + 28, by + 34), "Gemini", 24, True, INK, "lm")
    for i, s in enumerate(["新しいチャット", "最近のチャット", "設定"]):
        text(d, (bx + 28, by + 92 + i * 44), s, 17, False, SUB, "lm")
    mx = bx + 250
    text(d, (mx, by + 36), "Neon 高", 20, True, INK, "lm")
    text(d, (mx + tw(d, "Neon 高", 20, True) + 10, by + 36), "v", 18, False, SUB, "lm")
    if question:
        q = question[:max(1, int(len(question) * clamp(typing)))] if typing < 1 else question
        qw = tw(d, q, 19) + 36
        rr(d, [bx + bw - 40 - qw, by + 78, bx + bw - 40, by + 128], 24, fill=(238, 244, 240))
        text(d, (bx + bw - 40 - qw / 2, by + 103), q, 19, False, INK, "mm")
    for i in range(answer_lines):
        wln = [620, 700, 560, 680, 430][i % 5]
        rr(d, [mx, by + 168 + i * 40, mx + wln, by + 190 + i * 40], 11, fill=(233, 240, 235))
    # input
    rr(d, [mx, by + bh - 78, bx + bw - 40, by + bh - 22], 28, fill=WHITE, outline=LINE, width=2)
    text(d, (mx + 26, by + bh - 50), "Gemini に相談", 18, False, SUB, "lm")
    d.ellipse([bx + bw - 96, by + bh - 70, bx + bw - 52, by + bh - 30], fill=GREEN)
    text(d, (bx + bw - 74, by + bh - 50), "↑", 22, True, WHITE, "mm")
    return mx

def panel(d, x, y, prog=1.0):
    w, h = 400, 470
    y = y - (1 - ease(prog)) * 24
    rr(d, [x, y, x + w, y + h], 22, fill=WHITE, outline=LINE, width=2)
    text(d, (x + 28, y + 36), "電力メーター", 20, True, SUB, "lm")
    text(d, (x + 28, y + 84), "Neon 高：軽い質問の約23倍", 25, True, INK, "lm")
    text(d, (x + 28, y + 120), "軽い質問 = Flash・思考なし = 0.24 Wh", 16, False, SUB, "lm")
    # gauge green -> white
    gx, gy, gw = x + 28, y + 150, w - 56
    rr(d, [gx, gy, gx + gw, gy + 12], 6, fill=(238, 243, 239), outline=LINE)
    fillw = gw * (math.log10(23) / 2)
    for i in range(int(fillw)):
        u = i / max(1, fillw)
        c = tuple(int(lerp((47, 125, 79)[k], (255, 255, 255)[k], u ** 1.4)) for k in range(3))
        d.line([gx + i, gy + 1, gx + i, gy + 11], fill=c)
    mxp = gx + fillw
    d.ellipse([mxp - 10, gy - 4, mxp + 10, gy + 16], fill=GREEN_D, outline=WHITE, width=3)
    for lab, u in [("軽い", 0), ("×10", .5), ("×100", 1)]:
        text(d, (gx + gw * u, gy + 34), lab, 15, False, SUB, "mm")
    text(d, (x + 28, y + 216), "今日 約37 Wh・6回", 24, True, INK, "lm")
    for i, (lab, val) in enumerate([("スマホの充電", "約2.5回分"), ("電気代", "約1.1円")]):
        cy = y + 262 + i * 62
        rr(d, [x + 28, cy - 24, x + w - 28, cy + 24], 14, fill=(247, 250, 247))
        text(d, (x + 48, cy), lab, 18, False, SUB, "lm")
        text(d, (x + w - 48, cy), val, 20, True, INK, "rm")
    rr(d, [x + 28, y + 392, x + w - 28, y + 440], 14, fill=LEAF_SOFT)
    text(d, (x + w / 2, y + 416), "冷却水 約40 mL ・ CO2 約4.6 g", 17, False, GREEN_D, "mm")

def base_img():
    img = Image.new("RGB", (W, H), BG)
    return img

# ---------- video 1: demo ----------
def demo_frame(t):
    img = base_img(); d = ImageDraw.Draw(img)
    bx, by, bw, bh = browser(d)
    # timeline
    # 0-1.6 badge pop / 1.6-3.4 cursor to input, question appears
    # 3.4-4.0 send click / 4.0-7.6 bulb + streaming / 7.6-9.4 chip+count
    # 9.4-11 cursor badge click panel / 11-13.6 panel / 13.6-16 gust
    q = "データセンターの排熱について調べて"
    typing = clamp((t - 2.0) / 1.2) if t > 2.0 else 0
    ans = 0
    if t > 4.4: ans = min(5, int((t - 4.4) / 0.55) + 1)
    chat_base(d, bx, by, bw, bh, q if t > 2.0 else None, ans, typing)
    total = "約31.6 Wh・5回"
    if t > 7.6:
        u = ease((t - 7.6) / 0.9)
        total = ("約37 Wh・6回" if u >= 1 else f"約{31.6 + 5.4 * u:.1f} Wh・6回") if u > 0.5 else "約31.6 Wh・5回"
    mode = "bulb" if 4.0 < t < 7.6 else "leaf"
    pop = ease(t / 0.5) if t < 0.5 else 1.0
    scale = 0.7 + 0.3 * pop
    if 7.6 < t < 8.1: scale = 1 + 0.05 * math.sin((t - 7.6) / 0.5 * math.pi)
    leaf_dx = leaf_dy = leaf_rot = 0.0; leaf_alpha = 1.0
    if mode == "leaf":
        leaf_dy = math.sin(t * 2.0) * 3.2
        leaf_rot = math.sin(t * 2.0 + 0.6) * 0.14
    if t > 13.8:  # gust: blow left, pause, return from right
        u = (t - 13.8) / 2.2
        if u < 0.32:
            v = u / 0.32; leaf_dx = -150 * v ** 2.4; leaf_dy = -26 * v
            leaf_rot = -2.2 * v; leaf_alpha = 1 - clamp((v - 0.55) / 0.45)
        elif u < 0.5:
            leaf_dx = 170; leaf_alpha = 0
        else:
            v = (u - 0.5) / 0.5
            leaf_dx = 170 * (1 - ease(v)) ** 1.6 - 4 * math.sin(v * 9) * (1 - v)
            leaf_dy = math.sin(v * math.pi * 2.2) * 12 * (1 - v)
            leaf_rot = 1.8 * (1 - v); leaf_alpha = clamp(v / 0.18)
    badge(d, bx + bw - 340, by + 16, total=total, mode=mode, t=t, scale=scale,
          leaf_dx=leaf_dx, leaf_dy=leaf_dy, leaf_rot=leaf_rot, leaf_alpha=leaf_alpha)
    if 13.8 < t < 16.0:  # wind streaks right->left
        for i in range(3):
            ph = ((t - 13.8) * 0.9 + i * 0.33) % 1.0
            wx = bx + bw - 60 - ph * 420; wy = by + 30 + i * 18
            ln = 54 * math.sin(ph * math.pi)
            if ln > 4:
                d.line([wx, wy, wx + ln, wy], fill=(150, 190, 165), width=3)
    if 7.6 < t < 10.2:  # chip
        u = clamp((t - 7.6) / 2.6)
        cy = by + 96 - ease(u) * 34
        a = 1 - clamp((u - 0.7) / 0.3)
        col = tuple(int(lerp(BG[k], GREEN_D[k], a)) for k in range(3))
        bgc = tuple(int(lerp(BG[k], LEAF_SOFT[k], a)) for k in range(3))
        rr(d, [bx + bw - 300, cy - 20, bx + bw - 120, cy + 20], 20, fill=bgc, outline=col, width=2)
        text(d, (bx + bw - 210, cy), "+約5.4 Wh", 21, True, col, "mm")
    if 10.6 < t < 13.9:
        panel(d, bx + bw - 440, by + 92,
              prog=clamp((t - 10.6) / 0.45) * clamp((13.9 - t) / 0.4))
    # cursor path
    pts = [(0.8, 300, 480), (2.0, 560, 556), (3.4, bx + bw - 74, by + bh - 50),
           (4.2, bx + bw - 74, by + bh - 50), (6.5, 700, 420),
           (9.8, bx + bw - 190, by + 48), (10.6, bx + bw - 190, by + 48),
           (12.5, 620, 500), (16.0, 620, 500)]
    cx = cy = None; click = 0.0
    for (t0, x0, y0), (t1, x1, y1) in zip(pts, pts[1:]):
        if t0 <= t <= t1:
            u = ease_io((t - t0) / max(0.01, t1 - t0))
            cx, cy = lerp(x0, x1, u), lerp(y0, y1, u)
    if cx is not None and t < 13.6:
        for ct in (3.6, 10.4):
            if ct < t < ct + 0.45: click = (t - ct) / 0.45
        cursor(d, cx, cy, click)
    cap = ("右上に、電力メーター" if t < 2.0 else
           "質問を送ると…" if t < 4.0 else
           "計算中は豆電球がビリビリ発光" if t < 7.6 else
           "この質問は約5.4Wh。今日の合計に積み上がる" if t < 10.2 else
           "タップで内訳。軽い質問の何倍か一目で" if t < 13.8 else
           "たまに風で葉が飛ばされて、戻ってくる")
    caption(img, cap, "Gemini電力メーター")
    return img

# ---------- video 2: chrome install ----------
def chrome_frame(t):
    img = base_img(); d = ImageDraw.Draw(img)
    if t < 9.2:
        bx, by, bw, bh = browser(d, "chrome://extensions")
        text(d, (bx + 44, by + 48), "拡張機能", 30, True, INK, "lm")
        # dev mode toggle
        on = t > 2.6
        text(d, (bx + bw - 300, by + 48), "デベロッパーモード", 19, False, INK, "lm")
        tx = bx + bw - 110
        rr(d, [tx, by + 32, tx + 58, by + 64], 16, fill=GREEN if on else (200, 208, 202))
        kx = tx + (42 if on else 16)
        if 2.2 < t < 2.6: kx = lerp(tx + 16, tx + 42, ease((t - 2.2) / 0.4))
        d.ellipse([kx - 13, by + 35, kx + 13, by + 61], fill=WHITE)
        if on:
            for i, lab in enumerate(["パッケージ化されていない拡張機能を読み込む",
                                     "拡張機能をパッケージ化", "更新"]):
                x = bx + 44 + i * 330
                hl = i == 0 and t > 3.4
                rr(d, [x, by + 92, x + 312, by + 140], 12,
                   fill=LEAF_SOFT if hl else WHITE, outline=GREEN if hl else LINE, width=2)
                text(d, (x + 156, by + 116), lab, 14 if i == 0 else 16, hl, GREEN_D if hl else SUB, "mm")
        if t < 5.6:
            # existing cards (generic)
            for i in range(2):
                x = bx + 44 + i * 480
                rr(d, [x, by + 190, x + 440, by + 330], 16, fill=WHITE, outline=LINE, width=2)
                rr(d, [x + 28, by + 222, x + 76, by + 270], 12, fill=(238, 243, 239))
                text(d, (x + 96, by + 238), "ほかの拡張機能", 19, True, INK, "lm")
                text(d, (x + 96, by + 272), "説明テキスト", 16, False, SUB, "lm")
        if 5.6 < t < 9.2:  # folder picker
            px, py, pw, ph = bx + 220, by + 150, 600, 360
            rr(d, [px, py, px + pw, py + ph], 16, fill=WHITE, outline=LINE, width=2)
            d.rounded_rectangle([px, py, px + pw, py + 52], radius=16, fill=(240, 245, 241))
            text(d, (px + 28, py + 26), "拡張機能のディレクトリを選択", 18, True, INK, "lm")
            for i, name in enumerate(["docs", "extension", "userscript"]):
                ry = py + 92 + i * 62
                sel = name == "extension" and t > 6.8
                if sel: rr(d, [px + 20, ry - 26, px + pw - 20, ry + 26], 12, fill=LEAF_SOFT)
                # folder icon
                rr(d, [px + 44, ry - 14, px + 92, ry + 16], 5, fill=(245, 200, 100))
                d.rectangle([px + 44, ry - 20, px + 66, ry - 12], fill=(245, 200, 100))
                text(d, (px + 112, ry), name, 20, sel, INK, "lm")
            bx2 = px + pw - 190
            rr(d, [bx2, py + ph - 64, bx2 + 150, py + ph - 18], 12,
               fill=GREEN if t > 7.6 else (200, 208, 202))
            text(d, (bx2 + 75, py + ph - 41), "フォルダーの選択", 16, True, WHITE, "mm")
    else:
        bx, by, bw, bh = browser(d)
        chat_base(d, bx, by, bw, bh)
        badge(d, bx + bw - 340, by + 16, t=t,
              leaf_dy=math.sin(t * 2) * 3.2, leaf_rot=math.sin(t * 2 + .6) * .14)
        if t < 12.6:  # consent panel
            px, py = bx + bw - 470, by + 92
            rr(d, [px, py, px + 430, py + 300], 22, fill=WHITE, outline=LINE, width=2)
            text(d, (px + 30, py + 42), "電力メーター", 20, True, SUB, "lm")
            text(d, (px + 30, py + 92), "文字数だけを数えます", 24, True, INK, "lm")
            text(d, (px + 30, py + 132), "質問や回答の本文は", 18, False, SUB, "lm")
            text(d, (px + 30, py + 162), "保存も送信もしません", 18, False, SUB, "lm")
            rr(d, [px + 30, py + 208, px + 400, py + 264], 16, fill=GREEN)
            text(d, (px + 215, py + 236), "同意してくわしい推定を使う", 19, True, WHITE, "mm")
    pts = [(0.6, 420, 470), (2.2, 60 + 1040 - 80, 36 + 52 + 48),
           (3.4, 60 + 44 + 156, 36 + 52 + 116), (4.6, 60 + 44 + 156, 36 + 52 + 116),
           (6.8, 60 + 220 + 200, 36 + 52 + 150 + 92 + 62),
           (8.2, 60 + 220 + 600 - 115, 36 + 52 + 150 + 360 - 41),
           (9.2, 60 + 220 + 600 - 115, 36 + 52 + 150 + 360 - 41),
           (11.4, 60 + 1040 - 470 + 215, 36 + 52 + 92 + 236),
           (12.4, 60 + 1040 - 470 + 215, 36 + 52 + 92 + 236),
           (14.0, 560, 500)]
    cx = cy = None; click = 0.0
    for (t0, x0, y0), (t1, x1, y1) in zip(pts, pts[1:]):
        if t0 <= t <= t1:
            u = ease_io((t - t0) / max(0.01, t1 - t0))
            cx, cy = lerp(x0, x1, u), lerp(y0, y1, u)
    if cx is not None:
        for ct in (2.4, 4.4, 6.9, 8.4, 12.0):
            if ct < t < ct + 0.45: click = (t - ct) / 0.45
        cursor(d, cx, cy, click)
    cap = ("Chromeで chrome://extensions を開く" if t < 2.2 else
           "デベロッパーモードをオン" if t < 3.4 else
           "「パッケージ化されていない拡張機能を読み込む」" if t < 5.6 else
           "extension フォルダを選ぶ" if t < 9.2 else
           "Geminiを開くと右上にバッジ" if t < 11.0 else
           "同意すれば計測スタート。本文は送りません")
    caption(img, cap, "Chromeへの入れ方")
    return img

# ---------- video 3: safari install ----------
def phone(d, x=430, y=18, w=300, h=606):
    rr(d, [x, y, x + w, y + h], 44, fill=(24, 28, 26))
    rr(d, [x + 10, y + 10, x + w - 10, y + h - 10], 36, fill=WHITE)
    rr(d, [x + w / 2 - 52, y + 18, x + w / 2 + 52, y + 40], 11, fill=(24, 28, 26))
    return x + 10, y + 10, w - 20, h - 20

def safari_frame(t):
    img = base_img(); d = ImageDraw.Draw(img)
    # side steps
    steps = ["1. Userscriptsを入れる", "2. スクリプトを置く",
             "3. Safari拡張を有効化", "4. Geminiで同意"]
    active = 0 if t < 3.6 else 1 if t < 7.0 else 2 if t < 10.4 else 3
    text(d, (70, 120), "iPhone Safariへの入れ方", 30, True, INK, "lm")
    for i, s in enumerate(steps):
        y = 200 + i * 78
        if i == active:
            rr(d, [56, y - 30, 400, y + 30], 16, fill=LEAF_SOFT)
        text(d, (80, y), s, 22, i == active, GREEN_D if i == active else SUB, "lm")
    px, py, pw, ph = phone(d)
    if t < 3.6:  # App Store
        text(d, (px + 24, py + 76), "App Store", 24, True, INK, "lm")
        rr(d, [px + 24, py + 116, px + 88, py + 180], 16, fill=(40, 90, 200))
        text(d, (px + 56, py + 148), "</>", 24, True, WHITE, "mm")
        text(d, (px + 104, py + 134), "Userscripts", 21, True, INK, "lm")
        text(d, (px + 104, py + 164), "Safari機能拡張・無料", 14, False, SUB, "lm")
        got = t > 2.6
        rr(d, [px + pw - 104, py + 196, px + pw - 24, py + 234], 19,
           fill=(238, 243, 239) if got else (40, 90, 200))
        text(d, (px + pw - 64, py + 215), "開く" if got else "入手", 17, True,
             SUB if got else WHITE, "mm")
        text(d, (px + 24, py + 300), "開いて、保存先フォルダを", 16, False, SUB, "lm")
        text(d, (px + 24, py + 330), "「このiPhone内」に固定", 16, False, SUB, "lm")
    elif t < 7.0:  # Files
        text(d, (px + 24, py + 76), "ファイル", 24, True, INK, "lm")
        text(d, (px + 24, py + 118), "このiPhone内 › Userscripts", 15, False, SUB, "lm")
        appear = clamp((t - 5.2) / 0.5)
        if appear > 0:
            fy = py + 190 - (1 - ease(appear)) * 30
            rr(d, [px + 24, fy, px + pw - 24, fy + 74], 14, fill=LEAF_SOFT, outline=GREEN, width=2)
            leaf(d, px + 58, fy + 37, 17, fill=GREEN_D, vein=GREEN_D)
            text(d, (px + 92, fy + 26), "gemini-meter", 17, True, INK, "lm")
            text(d, (px + 92, fy + 52), ".user.js", 15, False, SUB, "lm")
        text(d, (px + 24, py + 330), "スクリプトをこのフォルダへ", 16, False, SUB, "lm")
        text(d, (px + 24, py + 360), "AirDrop・メール等で送って配置", 16, False, SUB, "lm")
    elif t < 10.4:  # Settings
        text(d, (px + 24, py + 76), "設定", 24, True, INK, "lm")
        text(d, (px + 24, py + 118), "アプリ › Safari › 機能拡張", 15, False, SUB, "lm")
        rr(d, [px + 24, py + 150, px + pw - 24, py + 230], 16, fill=(247, 250, 247))
        text(d, (px + 44, py + 178), "Userscripts", 19, True, INK, "lm")
        on = t > 8.8
        tx = px + pw - 104
        rr(d, [tx, py + 196, tx + 58, py + 228], 16, fill=(52, 199, 89) if on else (200, 208, 202))
        kx = tx + (42 if on else 16)
        if 8.4 < t < 8.8: kx = lerp(tx + 16, tx + 42, ease((t - 8.4) / 0.4))
        d.ellipse([kx - 13, py + 199, kx + 13, py + 225], fill=WHITE)
        text(d, (px + 24, py + 286), "gemini.google.com を", 16, False, SUB, "lm")
        text(d, (px + 24, py + 316), "「常に許可」に", 16, False, SUB, "lm")
    else:  # Safari Gemini + consent
        rr(d, [px + 20, py + 56, px + pw - 20, py + 96], 20, fill=(238, 243, 239))
        text(d, (px + pw / 2, py + 76), "gemini.google.com", 15, False, SUB, "mm")
        text(d, (px + 24, py + 132), "Neon 高", 19, True, INK, "lm")
        badge(d, px + pw - 252, py + 156, total="約37 Wh・6回", t=t, scale=0.78,
              leaf_dy=math.sin(t * 2) * 2.6, leaf_rot=math.sin(t * 2 + .6) * .14)
        if t < 13.4:
            cy = py + 250
            rr(d, [px + 20, cy, px + pw - 20, cy + 210], 20, fill=WHITE, outline=LINE, width=2)
            text(d, (px + 40, cy + 38), "文字数だけを数えます", 19, True, INK, "lm")
            text(d, (px + 40, cy + 76), "本文は保存も送信もしません", 15, False, SUB, "lm")
            rr(d, [px + 40, cy + 116, px + pw - 40, cy + 170], 14, fill=GREEN)
            text(d, (px + pw / 2, cy + 143), "同意してくわしい推定を使う", 14, True, WHITE, "mm")
        else:
            for i in range(3):
                rr(d, [px + 24, py + 260 + i * 44, px + pw - 60 - i * 30, py + 284 + i * 44],
                   12, fill=(233, 240, 235))
            text(d, (px + pw / 2, py + 430), "計測スタート", 20, True, GREEN_D, "mm")
    # touch indicator
    touches = [(2.4, 430 + 10 + 280 - 64, 18 + 10 + 215),
               (5.4, 580, 18 + 10 + 227),
               (8.6, 430 + 10 + 280 - 75, 18 + 10 + 212),
               (12.6, 580, 18 + 10 + 250 + 143)]
    for tt, tx2, ty2 in touches:
        if tt < t < tt + 0.55:
            u = (t - tt) / 0.55
            r = 12 + u * 26
            d.ellipse([tx2 - r, ty2 - r, tx2 + r, ty2 + r], outline=GREEN, width=3)
            d.ellipse([tx2 - 7, ty2 - 7, tx2 + 7, ty2 + 7], fill=GREEN)
    cap = ("App Storeで「Userscripts」（無料）を入れる" if t < 3.6 else
           "gemini-meter.user.js をフォルダに置く" if t < 7.0 else
           "設定でSafari機能拡張を有効化" if t < 10.4 else
           "SafariでGeminiを開き、同意して開始")
    caption(img, cap, "Safariへの入れ方")
    return img

VIDEOS = [
    ("demo", demo_frame, 16.0),
    ("install-chrome", chrome_frame, 14.0),
    ("install-safari", safari_frame, 14.5),
]

def build(name, fn, dur):
    fdir = FRAMES / name
    if fdir.exists(): shutil.rmtree(fdir)
    fdir.mkdir(parents=True)
    n = int(dur * FPS)
    for i in range(n):
        fn(i / FPS).save(fdir / f"f{i:04d}.png")
    mp4 = ROOT / f"{name}.mp4"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-framerate", str(FPS),
                    "-i", str(fdir / "f%04d.png"), "-c:v", "libx264", "-crf", "16",
                    "-pix_fmt", "yuv420p", str(mp4)], check=True)
    pal = fdir / "palette.png"; gif = ROOT / f"{name}.gif"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(mp4),
                    "-vf", f"fps={FPS},scale={W}:-1:flags=lanczos,palettegen=max_colors=192:stats_mode=diff",
                    str(pal)], check=True)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(mp4), "-i", str(pal),
                    "-lavfi", f"fps={FPS},scale={W}:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle",
                    str(gif)], check=True)
    print(name, f"{dur}s", gif.stat().st_size // 1024, "KB")

if __name__ == "__main__":
    import sys
    only = sys.argv[1] if len(sys.argv) > 1 else None
    for name, fn, dur in VIDEOS:
        if only and name != only: continue
        build(name, fn, dur)
