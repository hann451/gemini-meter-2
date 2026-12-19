#!/usr/bin/env python3
"""Chrome 版インストール手順 GIF を実画面スクリーンショットから生成する（v2）。

前版の失敗: 実画面を拡大パンして切り取り、全体像と因果が失われた。
v2 の原則:
  - 冒頭は ZIP ファイルだけの状態から始める（展開済みフォルダをいきなり見せない）
  - ファイルマネージャも Chrome も最大化した全画面を、パン・ズーム・部分切り取り
    なしで全体が入るよう縮小して見せる
  - 1場面1アクション。クリックで画面が変わる遷移はハードカット、
    別アプリへの移動だけ短いフェード

入力: docs/media/real-shots2/*-full.png（1920x1080、上部38pxはOSトップパネル）
出力: docs/media/install-chrome.gif / install-chrome-contact.png
チェック用フレーム: /tmp/chrome-gif2/check/
"""
import json
import math
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

HERE = Path(__file__).resolve().parent
SHOTS = HERE / "real-shots2"
OUT = HERE / "install-chrome.gif"
CONTACT = HERE / "install-chrome-contact.png"
WORK = Path("/tmp/chrome-gif2")
FRAMES = WORK / "frames"
CHECK = WORK / "check"

FONT_R = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
FONT_B = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"

# ---- レイアウト ---------------------------------------------------------
FPS = 25
W, H = 1160, 720
TOP = 48                    # ステップ帯
CAP_H = 76                  # キャプション帯
SCR_Y = TOP
SCR_H = H - TOP - CAP_H     # 596
CAP_Y = TOP + SCR_H
CROP_TOP = 38               # OSトップパネル（時刻・通知）を切り落とす
SRC_W, SRC_H = 1920, 1080 - CROP_TOP
# Mac風ウィンドウフレーム（演出。実画面はLinuxのまま）
WIN_X, WIN_Y = 24, SCR_Y + 6
WIN_W, WIN_H = W - 48, SCR_H - 12
TITLE_H = 30
WIN_R = 12
# 全画面が歪まず全体入る等倍率。パン・ズーム・部分切り取りはしない。
S = min((WIN_W - 4) / SRC_W, (WIN_H - TITLE_H - 4) / SRC_H)
IMG_W, IMG_H = round(SRC_W * S), round(SRC_H * S)
X_OFF = WIN_X + (WIN_W - IMG_W) // 2
Y_OFF = WIN_Y + TITLE_H + (WIN_H - TITLE_H - IMG_H) // 2


def to_canvas(x, y):
    """実測座標（1920x1080系）-> キャンバス座標。変換はこの1式だけ。"""
    return (x * S + X_OFF, (y - CROP_TOP) * S + Y_OFF)


# ---- タイミング ---------------------------------------------------------
XF = 8                      # フェード遷移（フレーム）
LEAD = 12                   # 冒頭の静止
CLICK_HOLD = 12             # クリック後の静止（波紋が見える）
RING_HOLD = 18
TAIL = 8                    # 場面末尾の静止
END_HOLD = 14
LOOP_XF = 15                # ループ継ぎ目のフェード＋ポインター帰還
PTR_SPEED = 600.0           # ポインター平均速度 px/s（全場面共通の1式）
MOVE_MIN, MOVE_MAX = 0.32, 2.10   # 秒。遠距離でだらだらしない上限
MAX_SEC = 36.0
SIZE_SOFT = 15 * 1024 * 1024
LADDER = [dict(colors=256, bayer=3), dict(colors=256, bayer=4),
          dict(colors=256, bayer=5), dict(colors=192, bayer=5),
          dict(colors=160, bayer=5), dict(colors=128, bayer=5)]

# ---- 個人情報の除去（1920x1080系の実測ボックス） -------------------------
# (box, 置換テキスト or None)  None は背景色で塗るだけ
CONCEAL = {
    "00-zip-full":       [((163, 104, 214, 136), "ホーム")],
    "01-menu-full":      [((163, 104, 214, 136), "ホーム")],
    "02-extracted-full": [((163, 104, 214, 136), "ホーム")],
    "06-dialog-full":    [((686, 138, 732, 162), None)],   # ホームアイコンだけ残す
    "07-card-full":      [((622, 530, 920, 554), None)],   # 拡張機能ID
}

P0 = (580.0, 350.0)         # ループ起点のポインター位置

# enter: fade=別アプリへの移動 / cut=直前のクリックで画面が変わる
# actions: (kind, name, (x, y))  座標は1920x1080系の実測値
SCENES = [
    dict(shot="00-zip-full", group=0, enter="fade",
         main="GitHubの Code → Download ZIP で入手",
         sub="ダウンロードしたZIPを右クリックします",
         actions=[("ring", "zip", (67, 187))]),
    dict(shot="01-menu-full", group=0, enter="cut",
         main="ZIPを右クリック →「ここに展開」",
         sub="メニューの「ここに展開」をクリック",
         actions=[("click", "extract", (138, 572))]),
    dict(shot="02-extracted-full", group=0, enter="cut",
         main="展開できました",
         sub="フォルダができたら、Chromeを開きます",
         actions=[("ring", "folder", (67, 187))]),
    dict(shot="03b-typed-full", group=1, enter="fade",
         main="Chromeのアドレスバーに chrome://extensions",
         sub="入力してEnterキーを押します",
         actions=[("ring", "address", (420, 116))]),
    dict(shot="04-ext-full", group=1, enter="cut",
         main="デベロッパーモードをON",
         sub="右上のトグルをクリックします",
         actions=[("click", "devmode", (1888, 181))]),
    dict(shot="05-devmode-full", group=1, enter="cut",
         main="「パッケージ化されていない拡張機能を読み込む」",
         sub="左上に現れたボタンをクリックします",
         actions=[("click", "load", (221, 251))]),
    dict(shot="06-dialog-full", group=2, enter="cut",
         main="extensionフォルダを選んで「選択」",
         sub="展開したフォルダの中の extension です",
         actions=[("ring", "extrow", (700, 210)),
                  ("click", "select", (1437, 934))]),
    dict(shot="07-card-full", group=2, enter="cut",
         main="追加できました",
         sub="カードのトグルがONになっているか確認",
         actions=[("ring", "toggle", (968, 630))]),
    dict(shot="08-gemini-full", group=3, enter="fade",
         main="Geminiを開くと右上に緑のバッジ",
         sub="バッジをクリックします",
         actions=[("click", "badge", (1782, 263))]),
    dict(shot="09-consent-full", group=3, enter="cut",
         main="説明を読んで「くわしい推定を使う」",
         sub="文字数だけを数えます。本文は保存も送信もしません",
         actions=[("click", "consent", (1624, 664))]),
    dict(shot="10-started-full", group=3, enter="cut",
         main="計測スタート",
         sub="質問するたび、推定がここに表示されます",
         actions=[("ring", "wh", (1580, 413))]),
]
GROUPS = ["1 ZIPを展開", "2 拡張機能ページ", "3 フォルダを選択", "4 Geminiで開始"]
N_SC = len(SCENES)

ACCENT = (26, 115, 232)
RING_C = (249, 171, 0)
BG = (32, 33, 36)
DIP_C = (250, 250, 250)


# ---- 共通 ---------------------------------------------------------------
def font(path, size):
    return ImageFont.truetype(path, size, index=0)


def ease(u):
    u = min(max(u, 0.0), 1.0)
    return u * u * (3 - 2 * u)


def ease_out(u):
    u = min(max(u, 0.0), 1.0)
    return 1 - (1 - u) ** 3


def ease_move(u):
    """ポインター移動用: 加速25%・等速50%・減速25%の台形速度プロファイル。

    速度は smoothstep ランプで連続に立ち上がり/立ち下がるため、
    フレーム間移動量の段差（カクつき）が出ない。ピーク速度は平均の
    1/(1-0.25)=1.33倍で、smoothstep単体（1.5倍）より低く抑えられる。
    """
    u = min(max(u, 0.0), 1.0)
    a = 0.25
    if u < a:
        t = u / a
        return a * (t ** 3 - 0.5 * t ** 4) / (1 - a)
    if u > 1 - a:
        t = (1 - u) / a
        return 1 - a * (t ** 3 - 0.5 * t ** 4) / (1 - a)
    return (0.5 * a + (u - a)) / (1 - a)


def lerp(a, b, u):
    return (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u)


def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def composite(canvas, patch, x, y):
    x0, y0 = max(x, 0), max(y, 0)
    x1, y1 = min(x + patch.width, canvas.width), min(y + patch.height, canvas.height)
    if x1 <= x0 or y1 <= y0:
        return
    canvas.alpha_composite(patch.crop((x0 - x, y0 - y, x1 - x, y1 - y)), (x0, y0))


def with_alpha(layer, k):
    if k >= 1:
        return layer
    out = layer.copy()
    out.putalpha(layer.getchannel("A").point(lambda v: int(v * k + 0.5)))
    return out


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr[-4000:], file=sys.stderr)
        raise SystemExit(f"command failed: {' '.join(map(str, cmd[:4]))} ...")
    return r.stdout


# ---- 素材 ---------------------------------------------------------------
def load_shot(name):
    im = Image.open(SHOTS / f"{name}.png").convert("RGB")
    assert im.size == (1920, 1080), f"{name} size {im.size}"
    d = ImageDraw.Draw(im)
    for k, (box, text) in enumerate(CONCEAL.get(name, [])):
        x0, y0, x1, y1 = box
        # 背景色はボックス内側の上端から取る（パンくずのピル色に合わせる）
        bg = im.getpixel(((x0 + x1) // 2, y0 + 2))
        d.rectangle(box, fill=bg)
        if text:
            fnt = font(FONT_R, 19 if (x1 - x0) > 44 else 15)
            d.text(((x0 + x1) / 2, (y0 + y1) / 2), text, font=fnt,
                   fill=(51, 51, 51), anchor="mm")
        im.crop((max(x0 - 80, 0), max(y0 - 40, 0),
                 min(x1 + 80, 1920), min(y1 + 40, 1080))) \
          .resize((420, int(420 * (y1 - y0 + 80) / (x1 - x0 + 160))), Image.NEAREST) \
          .save(CHECK / f"conceal_{name}_{k}.png")
    im = im.crop((0, CROP_TOP, 1920, 1080))
    return im.resize((IMG_W, IMG_H), Image.LANCZOS)


# ---- タイムライン -------------------------------------------------------
PTR_SEGS = []      # (f0, f1, p0, p1, label)
EFFECTS = []       # (kind, f0, f1, pos)
TARGETS = []       # (kind, frame, scene, canvas_pos, name)
STARTS = []
SPEEDS = []

f = 0
ptr = P0
for si, sc in enumerate(SCENES):
    STARTS.append(f)
    f += LEAD if si == 0 else (XF if sc["enter"] == "fade" else 0)
    for kind, name, (x, y) in sc["actions"]:
        end = to_canvas(x, y)
        d = dist(ptr, end)
        sec = min(max(d / PTR_SPEED, MOVE_MIN), MOVE_MAX)
        n = max(1, round(sec * FPS))
        PTR_SEGS.append((f, f + n, ptr, end, f"s{si}:{name}"))
        SPEEDS.append((f"s{si}:{name}", d, n / FPS, d / (n / FPS)))
        f += n
        ptr = end
        TARGETS.append((kind, f, si, end, name))
        hold = CLICK_HOLD if kind == "click" else RING_HOLD
        EFFECTS.append(("ripple" if kind == "click" else "ring", f, f + hold, end))
        f += hold
    f += END_HOLD if si == N_SC - 1 else TAIL

# ループ: フェードしながらポインターを起点へ戻す
LOOP_START = f
PTR_SEGS.append((f, f + LOOP_XF, ptr, P0, "loop"))
SPEEDS.append(("loop", dist(ptr, P0), LOOP_XF / FPS, dist(ptr, P0) / (LOOP_XF / FPS)))
f += LOOP_XF
TOTAL = f


def pointer_at(fr):
    p = P0
    for f0, f1, a, b, _ in PTR_SEGS:
        if fr >= f1:
            p = b
            continue
        if fr >= f0:
            return lerp(a, b, ease_move((fr - f0) / (f1 - f0)))
        break
    return p


def scene_state(fr):
    """(old, new, alpha)。alpha=1 で new のみ。cut は即 new。"""
    if fr >= LOOP_START:
        return (N_SC - 1, 0, ease((fr - LOOP_START) / LOOP_XF))
    for si in range(N_SC - 1, -1, -1):
        if fr >= STARTS[si]:
            if si > 0 and SCENES[si]["enter"] == "fade" and fr < STARTS[si] + XF:
                return (si - 1, si, ease((fr - STARTS[si]) / XF))
            return (None, si, 1.0)
    return (None, 0, 1.0)


# ---- 描画部品 -----------------------------------------------------------
def make_pointer():
    k, pad, sc = 4, 8, 1.15
    pts = [(0, 0), (0, 21), (5, 16.5), (8.6, 24.5), (11.6, 23.2), (8.1, 15.4), (14.6, 15.4)]
    size = (int(16 * sc + 2 * pad), int(26 * sc + 2 * pad))
    big = Image.new("RGBA", (size[0] * k, size[1] * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    d.polygon([((x * sc + pad) * k, (y * sc + pad) * k) for x, y in pts],
              fill=(0, 0, 0, 255), outline=(255, 255, 255, 255), width=7)
    spr = big.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")
    shadow = Image.new("RGBA", size, (0, 0, 0, 0))
    shadow.putalpha(spr.getchannel("A").point(lambda v: int(v * 0.35))
                    .filter(ImageFilter.GaussianBlur(1.5)))
    out = Image.new("RGBA", size, (0, 0, 0, 0))
    out.alpha_composite(shadow, (1, 2))
    out.alpha_composite(spr)
    return out, pad


def circle_patch(r, width, color, alpha, fill_alpha=0):
    k = 3
    R = int(math.ceil(r + width)) + 2
    big = Image.new("RGBA", (2 * R * k, 2 * R * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    c = R * k
    box = [c - r * k, c - r * k, c + r * k, c + r * k]
    if fill_alpha > 0:
        d.ellipse(box, fill=color + (int(fill_alpha),))
    if alpha > 0:
        d.ellipse(box, outline=color + (int(alpha),), width=max(1, int(width * k)))
    return big.convert("RGBa").resize((2 * R, 2 * R), Image.LANCZOS).convert("RGBA"), R


def text_layer(size, items):
    layer = Image.new("RGBA", size, (0, 0, 0, 0))
    for text, fnt, color, xy in items:
        mask = Image.new("L", size, 0)
        ImageDraw.Draw(mask).text(xy, text, font=fnt, fill=255, anchor="mm")
        solid = Image.new("RGBA", size, color + (255,))
        solid.putalpha(mask)
        layer.alpha_composite(solid)
    return layer


def fit_font(path, size, text, max_w, min_size=14):
    while size > min_size:
        fnt = font(path, size)
        if fnt.getlength(text) <= max_w:
            return fnt
        size -= 1
    fnt = font(path, min_size)
    assert fnt.getlength(text) <= max_w, f"caption too long: {text}"
    return fnt


def make_caption(sc):
    main_f = fit_font(FONT_B, 26, sc["main"], W - 48)
    sub_f = fit_font(FONT_R, 16, sc["sub"], W - 48)
    return text_layer((W, CAP_H), [
        (sc["main"], main_f, (255, 255, 255), (W / 2, 27)),
        (sc["sub"], sub_f, (189, 193, 198), (W / 2, 57)),
    ])


def make_steps(active_group):
    fb = font(FONT_B, 16)
    widths = [fb.getlength(t) + 30 for t in GROUPS]
    gap = 10
    total = sum(widths) + gap * (len(widths) - 1)
    assert total <= W - 24, "step pills do not fit"
    im = Image.new("RGB", (W, TOP), (255, 255, 255))
    d = ImageDraw.Draw(im)
    d.line([(0, TOP - 1), (W, TOP - 1)], fill=(218, 220, 224))
    x = (W - total) / 2
    for i, (t, w) in enumerate(zip(GROUPS, widths)):
        if i == active_group:
            bg, fg = ACCENT, (255, 255, 255)
        elif i < active_group:
            bg, fg = (232, 240, 254), ACCENT
        else:
            bg, fg = (241, 243, 244), (95, 99, 104)
        d.rounded_rectangle([x, 10, x + w, TOP - 10], radius=(TOP - 20) // 2, fill=bg)
        d.text((x + w / 2, TOP / 2), t, font=fb, fill=fg, anchor="mm")
        x += w + gap
    return im


# ---- 準備 ---------------------------------------------------------------
for d_ in (FRAMES, CHECK):
    shutil.rmtree(d_, ignore_errors=True)
    d_.mkdir(parents=True, exist_ok=True)

IMGS = [load_shot(sc["shot"]) for sc in SCENES]
POINTER, PTR_PAD = make_pointer()
POINTER_FLIP = ImageOps.mirror(POINTER)
PTR_FLIP_TIP = POINTER.width - PTR_PAD
CAPTIONS = [make_caption(sc) for sc in SCENES]
STEPS = [make_steps(g) for g in range(len(GROUPS))]
DIP = Image.new("RGB", (IMG_W, IMG_H), DIP_C)


def pointer_sprite(px):
    if px > W - 40:
        return POINTER_FLIP, PTR_FLIP_TIP, PTR_PAD
    return POINTER, PTR_PAD, PTR_PAD


def render(fr):
    old, new, a = scene_state(fr)
    canvas = Image.new("RGBA", (W, H), BG + (255,))

    # 実画面（全体を縮小表示。フェードは白経由で二重像を作らない）
    scr = IMGS[new]
    if old is not None and a < 1:
        if a < 0.5:
            scr = Image.blend(IMGS[old], DIP, ease(a * 2))
        else:
            scr = Image.blend(DIP, scr, ease(a * 2 - 1))
    # Mac風ウィンドウフレーム
    fd = ImageDraw.Draw(canvas)
    fd.rounded_rectangle([WIN_X, WIN_Y, WIN_X + WIN_W, WIN_Y + WIN_H],
                         radius=WIN_R, fill=(255, 255, 255, 255),
                         outline=(160, 160, 165, 255), width=2)
    fd.rounded_rectangle([WIN_X, WIN_Y, WIN_X + WIN_W, WIN_Y + TITLE_H + WIN_R],
                         radius=WIN_R, fill=(236, 236, 238, 255))
    fd.rectangle([WIN_X, WIN_Y + TITLE_H, WIN_X + WIN_W, WIN_Y + TITLE_H + WIN_R],
                 fill=(255, 255, 255, 255))
    fd.line([(WIN_X, WIN_Y + TITLE_H), (WIN_X + WIN_W, WIN_Y + TITLE_H)],
            fill=(205, 205, 210, 255), width=1)
    for i, c in enumerate([(255, 95, 87), (254, 188, 46), (40, 200, 64)]):
        cx, cy, r = WIN_X + 22 + i * 22, WIN_Y + TITLE_H // 2, 6
        fd.ellipse([cx - r, cy - r, cx + r, cy + r], fill=c + (255,),
                   outline=(0, 0, 0, 40), width=1)
    tf = font(FONT_B, 14)
    fd.text((W / 2, WIN_Y + TITLE_H // 2), "gemini-meter", font=tf,
            fill=(90, 90, 95, 255), anchor="mm")
    # 実画面は下角を丸くマスクして貼る
    scr_rgba = scr.convert("RGBA")
    mask = Image.new("L", (IMG_W, IMG_H), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, IMG_W, IMG_H], radius=WIN_R, fill=255)
    ImageDraw.Draw(mask).rectangle([0, 0, IMG_W, WIN_R], fill=255)
    scr_rgba.putalpha(mask)
    canvas.alpha_composite(scr_rgba, (X_OFF, Y_OFF))

    # ステップ帯
    g_old = SCENES[old]["group"] if old is not None else SCENES[new]["group"]
    g_new = SCENES[new]["group"]
    band = Image.blend(STEPS[g_old], STEPS[g_new], a) if old is not None and a < 1 \
        else STEPS[g_new]
    canvas.paste(band.convert("RGBA"), (0, 0))

    # キャプション
    if old is not None and a < 1:
        k_old = 1 - ease(min(1.0, a * 2))
        k_new = ease((a - 0.3) / 0.7)
        if k_old > 0:
            composite(canvas, with_alpha(CAPTIONS[old], k_old), 0, CAP_Y)
        if k_new > 0:
            composite(canvas, with_alpha(CAPTIONS[new], k_new),
                      0, CAP_Y + int(round((1 - k_new) * 14)))
    else:
        composite(canvas, CAPTIONS[new], 0, CAP_Y)

    # 波紋・リング
    for kind, f0, f1, pos in EFFECTS:
        if not (f0 <= fr < f1):
            continue
        u = (fr - f0) / (f1 - f0)
        if kind == "ripple":
            e = ease_out(u)
            patch, R = circle_patch(8 + 30 * e, 4, ACCENT, 230 * (1 - u), 90 * (1 - e))
        else:
            fade = min(1.0, (fr - f0) / 4, (f1 - fr) / 4)
            r = 24 + 3 * math.sin(2 * math.pi * (fr - f0) / 12)
            patch, R = circle_patch(r, 4, RING_C, 255 * fade, 40 * fade)
        composite(canvas, patch, int(round(pos[0])) - R, int(round(pos[1])) - R)

    # ポインター（先端 = pointer_at）。小数位置も描画して段差をなくす
    px, py = pointer_at(fr)
    spr, tx, ty = pointer_sprite(px)
    ix, iy = math.floor(px), math.floor(py)
    fx, fy = px - ix, py - iy
    if fx > 0.01 or fy > 0.01:
        spr = spr.transform(spr.size, Image.AFFINE, (1, 0, -fx, 0, 1, -fy),
                            resample=Image.BILINEAR)
    composite(canvas, spr, ix - tx, iy - ty)
    return canvas


# ---- assert ------------------------------------------------------------
for kind, fc, si, pos, name in TARGETS:
    old, new, a = scene_state(fc)
    assert old is None and new == si, f"{name}: target frame inside transition"
    assert dist(pointer_at(fc), pos) < 0.01, f"{name}: pointer != target"
    assert 8 <= pos[0] <= W - 8 and TOP + 4 <= pos[1] <= CAP_Y - 4, f"{name}: off screen"

pts = [pointer_at(i) for i in range(TOTAL + 1)]
steps_px = [dist(pts[i], pts[i + 1]) for i in range(TOTAL)]
max_step = max(steps_px)
assert max_step <= 34, f"pointer jump {max_step:.1f}px at {steps_px.index(max_step)}"
assert dist(pts[0], pts[TOTAL]) < 1e-6, "pointer loop seam mismatch"
for i, (px, py) in enumerate(pts):
    spr, tx, ty = pointer_sprite(px)
    x0 = int(round(px)) - tx
    assert 0 <= x0 and x0 + spr.width <= W, f"pointer cut off frame {i}"

first = render(0).convert("RGB")
seam = render(TOTAL).convert("RGB")
import numpy as np
sd = np.abs(np.asarray(first, dtype=np.int16) - np.asarray(seam, dtype=np.int16))
assert sd.max() <= 2 and sd.mean() < 0.01, f"loop seam max {sd.max()} mean {sd.mean():.4f}"
assert TOTAL / FPS <= MAX_SEC, f"too long {TOTAL / FPS:.1f}s"

# ---- フレーム書き出し ---------------------------------------------------
check_at = {}
for k, (kind, fc, si, pos, name) in enumerate(TARGETS):
    check_at[fc] = f"target_{k:02d}_s{si}_{name}.png"
for si in range(1, N_SC):
    check_at[STARTS[si] - 1] = f"bound_{si - 1}to{si}_before.png"
    check_at[STARTS[si]] = f"bound_{si - 1}to{si}_after.png"
    if SCENES[si]["enter"] == "fade":
        check_at[STARTS[si] + XF // 2] = f"bound_{si - 1}to{si}_mid.png"
check_at[0] = "seam_first.png"
check_at[TOTAL - 1] = "seam_last.png"
check_at[LOOP_START + LOOP_XF // 2] = "bound_loop_mid.png"

groups = []
prev = None
rendered = {}
for i in range(TOTAL):
    im = render(i).convert("RGB")
    if i in check_at:
        im.save(CHECK / check_at[i])
        rendered[i] = im
    arr = np.asarray(im)
    if prev is not None and np.array_equal(arr, prev):
        groups[-1][1] += 1
        continue
    path = FRAMES / f"f{len(groups):05d}.png"
    im.save(path, compress_level=1)
    groups.append([path, 1])
    prev = arr
assert sum(n for _, n in groups) == TOTAL

# コンタクトシート: 各場面のクリック/リング瞬間
tiles = []
for kind, fc, si, pos, name in TARGETS:
    im = rendered[fc].resize((580, 360), Image.LANCZOS)
    d = ImageDraw.Draw(im)
    label = f"s{si} {name} {fc / FPS:.1f}s"
    d.rectangle([0, 0, 8 + font(FONT_B, 17).getlength(label), 26], fill=(32, 33, 36))
    d.text((6, 4), label, font=font(FONT_B, 17), fill=(255, 255, 255))
    tiles.append(im)
cols = 3
rows = math.ceil(len(tiles) / cols)
sheet = Image.new("RGB", (cols * 580, rows * 360), (255, 255, 255))
for i, t in enumerate(tiles):
    sheet.paste(t, ((i % cols) * 580, (i // cols) * 360))
sheet.save(CONTACT)

lst = WORK / "frames.ffconcat"
with open(lst, "w") as fh:
    fh.write("ffconcat version 1.0\n")
    for path, n in groups:
        fh.write(f"file '{path}'\nduration {n / FPS:.6f}\n")
final_delay = groups[-1][1] * 100 // FPS

# ---- GIF 生成 -----------------------------------------------------------
palette = WORK / "palette.png"
chosen = None
attempts = []
for q in LADDER:
    tmp = WORK / f"out_c{q['colors']}_b{q['bayer']}.gif"
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lst),
         "-vf", f"palettegen=max_colors={q['colors']}:stats_mode=full", str(palette)])
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lst),
         "-i", str(palette),
         "-lavfi", f"[0:v][1:v]paletteuse=dither=bayer:bayer_scale={q['bayer']}:diff_mode=rectangle",
         "-fps_mode", "passthrough", "-loop", "0", "-final_delay", str(final_delay), str(tmp)])
    size = tmp.stat().st_size
    attempts.append((size, tmp, q))
    print(f"  try colors={q['colors']} bayer={q['bayer']}: {size / 1048576:.2f} MB")
    if size <= SIZE_SOFT:
        chosen = (size, tmp, q)
        break
if chosen is None:
    chosen = min(attempts, key=lambda t: t[0])
    assert chosen[0] <= SIZE_SOFT, f"GIF too large: {chosen[0] / 1048576:.2f} MB"
shutil.copyfile(chosen[1], OUT)

probe = json.loads(run([
    "ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0",
    "-show_entries", "stream=width,height,nb_read_frames,r_frame_rate:format=duration,size",
    "-of", "json", str(OUT)]))
st, fmt = probe["streams"][0], probe["format"]
assert (st["width"], st["height"]) == (W, H)

print(f"output      : {OUT}")
print(f"contact     : {CONTACT}")
print(f"size        : {int(fmt['size']) / 1048576:.2f} MB "
      f"(colors={chosen[2]['colors']}, bayer={chosen[2]['bayer']})")
print(f"dimensions  : {st['width']}x{st['height']}  scale={S:.4f} "
      f"screen={IMG_W}x{IMG_H} at ({X_OFF},{Y_OFF})")
print(f"duration    : {TOTAL / FPS:.2f}s logical / {float(fmt['duration']):.2f}s ffprobe")
print(f"fps         : {FPS} logical, {TOTAL} frames ({len(groups)} unique)")
print("scene starts: " + ", ".join(f"{s / FPS:.2f}s" for s in STARTS))
print(f"max pointer step: {max_step:.1f}px/frame, loop seam diff max {int(sd.max())}")
print("pointer speeds (avg px/s):")
for label, d, sec, v in SPEEDS:
    print(f"  {label:14s} dist={d:6.0f}px  time={sec:.2f}s  speed={v:.0f}px/s")
print(f"check frames: {CHECK}")
