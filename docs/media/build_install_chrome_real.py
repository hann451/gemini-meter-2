#!/usr/bin/env python3
"""Chrome 版インストール手順 GIF を実機スクリーンショットから生成する。

入力: docs/media/real-shots/00-*.png 〜 07-*.png
出力: docs/media/install-chrome.gif（上書き）
チェック用フレーム: /tmp/chrome-gif/check/
"""
import json
import math
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

HERE = Path(__file__).resolve().parent
SHOTS = HERE / "real-shots"
OUT = HERE / "install-chrome.gif"
WORK = Path("/tmp/chrome-gif")
FRAMES = WORK / "frames"
CHECK = WORK / "check"

FONT_R = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
FONT_B = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"

# ---- レイアウト ---------------------------------------------------------
FPS = 25
W, H = 1160, 720
TOP = 58                    # ステップピル帯
SCR_H = 582                 # 実画面
CAP_Y = TOP + SCR_H         # 640
CAP_H = H - CAP_Y           # 80
SRC_W, SRC_H = 1920, 1042
S = 0.75                    # 歪ませない等倍率（1920x1042 -> 1440x782）
IMG_W, IMG_H = round(SRC_W * S), round(SRC_H * S)
MARGIN = 90                 # 対象がこれより端に寄ったらパン

# ---- タイミング（フレーム単位） ----------------------------------------
LEAD = 10
XF = 10                     # 場面切り替え（別画面は DIP_C 経由のフェード、同系統はハードカット＋字幕だけ切替）
CLICK_HOLD = 12
CUT_HOLD = 6                # クリックからハードカットまで
RIPPLE = 14
RING = 18
TAIL = 6
TAIL_END = 10
HOME_HOLD = 4
MAX_STEP = 28.0             # 1フレームあたりのポインター最大移動量(px)
MAX_SEC = 28.0              # 尺の上限(s)
DIP_C = (250, 250, 250)     # 別画面へのフェードはこの色を経由（二重像を出さない）
FLIP_X = W - 40             # ポインター先端がこれより右なら左右反転して描く

SIZE_SOFT = 15 * 1024 * 1024
SIZE_HARD = 25 * 1024 * 1024
LADDER = [
    dict(colors=256, bayer=3),
    dict(colors=256, bayer=4),
    dict(colors=256, bayer=5),
    dict(colors=192, bayer=5),
    dict(colors=160, bayer=5),
    dict(colors=128, bayer=5),
]

# ---- 個人情報の塗りつぶし（素材座標。03 は上部38px切り落とし後の座標） ----------
#   ring: 周囲の背景色 / col: 列ごとの中央値（ピルの形を残す）
#   row : 行ごとの中央値（入力欄の枠線を残す）
BLUR = {
    0: [((922, 9, 997, 24), "ring"),    # ウィンドウタイトル gm-demo
        ((189, 68, 355, 97), "col")],   # パス欄 tmp/gm-demo ピル
    3: [((645, 98, 769, 128), "row")],  # パス欄 /tmp/gm-demo/（元画像 y+38）
}

P0 = (640.0, 430.0)         # ループ起点のポインター位置（キャンバス座標）

# 05〜07 は右端寄せの固定カメラ（バッジと電力メーターパネルの横幅全体が入る）
CAM_R = (IMG_W - W, 60)
PANEL_X = (1500, 1905)      # バッジ＋パネルの横範囲（素材座標、目視）

# enter: その場面への入り方。fade = 別画面（DIP_C 経由）／cut = 直前のクリックで画面が変わる
SCENES = [
    dict(shot=0, step="ZIPを展開", enter="fade",
         main="GitHubの Code → Download ZIP で入手して展開",
         sub="展開してできたフォルダを開きます",
         actions=[("click", "zip", (374.5, 149.5)),
                  ("click", "folder", (241.5, 150.5))]),
    dict(shot=1, step="デベロッパーモード", enter="fade",
         main="chrome://extensions を開き、デベロッパーモードをON",
         sub="アドレスバーに入力 → 右上のトグルをクリック",
         actions=[("ring", "address", (354.5, 77.5)),
                  ("click", "devmode", (1888.5, 142.5))]),
    dict(shot=2, step="読み込む", enter="cut",
         main="「パッケージ化されていない拡張機能を読み込む」",
         sub="左上のボタンをクリックします",
         actions=[("click", "load", (220.5, 213))]),
    dict(shot=3, step="フォルダを選択", enter="cut",
         main="展開したフォルダの中の extension を選んで「選択」",
         sub="パスの末尾が extension になっていることを確認",
         actions=[("ring", "path", (1029, 113)),
                  ("click", "select", (1437, 896))]),
    dict(shot=4, step="ONを確認", enter="cut",
         main="拡張機能が追加されました",
         sub="カードのトグルがONになっていることを確認",
         actions=[("ring", "card", (688, 390.5)),
                  ("ring", "toggle", (967.5, 616.5))]),
    dict(shot=5, step="バッジ", enter="fade", cam=CAM_R,
         main="Gemini を開くと右上に緑のバッジ → タップ",
         sub="タップすると同意パネルが開きます",
         actions=[("click", "badge", (1782, 225))]),
    dict(shot=6, step="同意", enter="cut", cam=CAM_R,
         main="「くわしい推定を使う」をクリック",
         sub="説明を読んで同意します",
         actions=[("click", "consent", (1624, 626.5))]),
    dict(shot=7, step="計測スタート", enter="cut", cam=CAM_R,
         main="計測スタート",
         sub="使った分の推定がここに表示されます（いまは約0Wh）",
         actions=[("ring", "wh", (1578.5, 376.5), 30)]),
]
N_SC = len(SCENES)

ACCENT = (26, 115, 232)
RING_C = (249, 171, 0)


# ---- 共通 ---------------------------------------------------------------
def font(path, size):
    return ImageFont.truetype(path, size, index=0)


def ease(u):
    u = min(max(u, 0.0), 1.0)
    return u * u * (3 - 2 * u)


def ease_out(u):
    u = min(max(u, 0.0), 1.0)
    return 1 - (1 - u) ** 3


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
def _ramp(n, lo, hi):
    """長さ n の 1 次元マスク。両端 lo / hi px を 0→1 へ直線でなじませる。"""
    v = np.ones(n, dtype=np.float32)
    if lo > 0:
        v[:lo] = np.arange(1, lo + 1, dtype=np.float32) / (lo + 1)
    if hi > 0:
        v[n - hi:] = np.arange(hi, 0, -1, dtype=np.float32) / (hi + 1)
    return v


def conceal_box(img, box, mode):
    """box 内の文字を、推定した背景色で塗る（灰色の矩形として目立たせない）。

    ring: 周囲の色の中央値 / row: 行ごとの中央値 / col: 列ごとの中央値。
    塗りに弱いぼかしをかけ、box の外側 pad px で元画像へなじませる。
    box の内側は mode の方向に一定になるので文字は残らない（最後に assert）。
    """
    pad = 6
    x0, y0, x1, y1 = box
    pad_y = 0 if mode == "col" else pad     # col: ピルの上下の白い余白までは塗らない
    X0, Y0 = max(x0 - pad, 0), max(y0 - pad_y, 0)
    X1, Y1 = min(x1 + pad, img.width), min(y1 + pad_y, img.height)
    a = np.asarray(img.crop((X0, Y0, X1, Y1)), dtype=np.float32)
    h, w = a.shape[:2]
    if mode == "row":
        fill = np.repeat(np.median(a, axis=1, keepdims=True), w, axis=1)
    elif mode == "col":
        fill = np.repeat(np.median(a, axis=0, keepdims=True), h, axis=0)
    elif mode == "ring":
        r = 3
        full = np.asarray(img, dtype=np.float32)
        strips = [full[max(Y0 - r, 0):Y0, X0:X1], full[Y1:Y1 + r, X0:X1],
                  full[Y0:Y1, max(X0 - r, 0):X0], full[Y0:Y1, X1:X1 + r]]
        ring = np.concatenate([s.reshape(-1, 3) for s in strips])
        fill = np.broadcast_to(np.median(ring, axis=0), a.shape).copy()
    else:
        raise ValueError(f"unknown conceal mode: {mode}")
    fill_im = Image.fromarray(np.clip(fill + 0.5, 0, 255).astype(np.uint8)) \
        .filter(ImageFilter.GaussianBlur(1.0))
    mask = np.outer(_ramp(h, y0 - Y0, Y1 - y1), _ramp(w, x0 - X0, X1 - x1))
    img.paste(fill_im, (X0, Y0), Image.fromarray(np.clip(mask * 255 + 0.5, 0, 255).astype(np.uint8)))
    res = np.asarray(img.crop(box), dtype=np.float32)
    if mode == "row":
        spread = res.std(axis=1).max()
    elif mode == "col":
        spread = res.std(axis=0).max()
    else:
        spread = res.reshape(-1, 3).std(axis=0).max()
    assert spread < 2.0, f"conceal {box} ({mode}): residual variation {spread:.2f}"


def load_shot(i):
    cands = sorted(SHOTS.glob(f"{i:02d}-*.png"))
    assert len(cands) == 1, f"shot {i:02d}: {cands}"
    im = Image.open(cands[0]).convert("RGB")
    if i == 3:
        assert im.size == (1920, 1080), f"03 size {im.size}"
        im = im.crop((0, 38, 1920, 1080))
    assert im.size == (SRC_W, SRC_H), f"shot {i:02d} size {im.size}"
    for k, (box, mode) in enumerate(BLUR.get(i, [])):
        conceal_box(im, box, mode)
        x0, y0, x1, y1 = box
        im.crop((max(x0 - 60, 0), max(y0 - 30, 0), min(x1 + 60, SRC_W), min(y1 + 30, SRC_H))) \
          .save(CHECK / f"blur_s{i}_box{k}.png")
    return im.resize((IMG_W, IMG_H), Image.LANCZOS)


# ---- カメラとタイムライン ------------------------------------------------
def fit_cam(cam, p):
    cx, cy = cam
    if p[0] < cx + MARGIN:
        cx = p[0] - MARGIN
    if p[0] > cx + W - MARGIN:
        cx = p[0] - (W - MARGIN)
    if p[1] < cy + MARGIN:
        cy = p[1] - MARGIN
    if p[1] > cy + SCR_H - MARGIN:
        cy = p[1] - (SCR_H - MARGIN)
    cx = min(max(cx, 0), IMG_W - W)
    cy = min(max(cy, 0), IMG_H - SCR_H)
    return (int(round(cx)), int(round(cy)))


def to_canvas(p, cam):
    return (p[0] - cam[0], p[1] - cam[1] + TOP)


def move_frames(d, pan):
    n = int(round(min(max(10 + d / 30, 12), 34)))
    n = max(n, math.ceil(1.5 * d / (MAX_STEP * 0.97)))  # smoothstep の最大速度は平均の1.5倍
    if pan:
        n += 8                                            # パンはゆっくり
    return n


PTR_SEGS = []                     # (f0, f1, p0, p1) キャンバス座標
CAM_SEGS = {i: [] for i in range(N_SC)}
CAM_INIT = {}
EFFECTS = []                      # (kind, f0, f1, pos)
TARGET_CHECKS = []                # (kind, f, scene, src_scaled, name)
STARTS = []

f = 0
ptr = P0
cam = None
for si, sc in enumerate(SCENES):
    STARTS.append(f)
    f += XF if si > 0 else LEAD
    cut_next = si < N_SC - 1 and SCENES[si + 1]["enter"] == "cut"
    if sc["enter"] == "cut":
        # クリック直後のハードカット。カメラは直前場面の最後を引き継ぐ（二重像も位置ずれも出ない）
        assert si > 0 and SCENES[si - 1]["actions"][-1][0] == "click", f"scene {si}: cut must follow a click"
    fixed = "cam" in sc
    if fixed:
        cam = tuple(sc["cam"])
        assert 0 <= cam[0] <= IMG_W - W and 0 <= cam[1] <= IMG_H - SCR_H, f"scene {si}: cam {cam}"
        assert cam[0] <= PANEL_X[0] * S and PANEL_X[1] * S <= cam[0] + W, f"scene {si}: panel cut off"
    elif sc["enter"] != "cut":
        cam = None
    if cam is not None:
        CAM_INIT[si] = cam
    for k, act in enumerate(sc["actions"]):
        kind, name, src = act[0], act[1], act[2]
        p = (src[0] * S, src[1] * S)
        if cam is None:
            cam = fit_cam((0, 0), p)
            CAM_INIT[si] = cam
        new_cam = fit_cam(cam, p)
        assert not fixed or new_cam == cam, f"{name}: outside fixed camera {cam} -> {new_cam}"
        end = to_canvas(p, new_cam)
        pan = new_cam != cam
        n = move_frames(dist(ptr, end), pan)
        PTR_SEGS.append((f, f + n, ptr, end))
        if pan:
            CAM_SEGS[si].append((f, f + n, cam, new_cam))
        f += n
        ptr, cam = end, new_cam
        TARGET_CHECKS.append((kind, f, si, p, name))
        if kind == "click":
            EFFECTS.append(("ripple", f, f + RIPPLE, end))
            last = k == len(sc["actions"]) - 1
            f += CUT_HOLD if (last and cut_next) else CLICK_HOLD
        else:
            dur = act[3] if len(act) > 3 else RING
            EFFECTS.append(("ring", f, f + dur, end))
            f += dur
    if not cut_next:
        f += TAIL if si < N_SC - 1 else TAIL_END

# 最後: 起点へ戻ってから 07 -> 00 へクロスフェード
n = move_frames(dist(ptr, P0), False)
PTR_SEGS.append((f, f + n, ptr, P0))
f += n + HOME_HOLD
f += XF
TOTAL = f


def pointer_at(fr):
    p = P0
    for f0, f1, a, b in PTR_SEGS:
        if fr >= f1:
            p = b
            continue
        if fr >= f0:
            return lerp(a, b, ease((fr - f0) / (f1 - f0)))
        break
    return p


def cam_at(si, fr):
    if si == 0 and fr >= TOTAL - XF:
        fr = 0                    # ループ継ぎ目では 00 の初期カメラ
    c = CAM_INIT[si]
    for f0, f1, c0, c1 in CAM_SEGS[si]:
        if fr >= f1:
            c = c1
            continue
        if fr >= f0:
            return lerp(c0, c1, ease((fr - f0) / (f1 - f0)))
        break
    return c


def scene_state(fr):
    """(old, new, alpha)。alpha=1 で new のみ。"""
    if fr >= TOTAL - XF:
        return (N_SC - 1, 0, ease((fr - (TOTAL - XF)) / XF))
    for si in range(N_SC - 1, -1, -1):
        if fr >= STARTS[si]:
            if si > 0 and fr < STARTS[si] + XF:
                return (si - 1, si, ease((fr - STARTS[si]) / XF))
            return (None, si, 1.0)
    return (None, 0, 1.0)


# ---- 描画部品 -----------------------------------------------------------
def make_pointer():
    k, pad, sc = 4, 8, 1.15
    pts = [(0, 0), (0, 21), (5, 16.5), (8.6, 24.5), (11.6, 23.2), (8.1, 15.4), (14.6, 15.4)]
    size = (int((16 * sc + 2 * pad)), int((26 * sc + 2 * pad)))
    big = Image.new("RGBA", (size[0] * k, size[1] * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    d.polygon([((x * sc + pad) * k, (y * sc + pad) * k) for x, y in pts],
              fill=(255, 255, 255, 255), outline=(20, 20, 20, 255), width=6)
    spr = big.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")
    shadow = Image.new("RGBA", size, (0, 0, 0, 0))
    sh_a = spr.getchannel("A").point(lambda v: int(v * 0.35)).filter(ImageFilter.GaussianBlur(1.5))
    shadow.putalpha(sh_a)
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
    main_f = fit_font(FONT_B, 25, sc["main"], W - 48)
    sub_f = fit_font(FONT_R, 15, sc["sub"], W - 48)
    return text_layer((W, CAP_H), [
        (sc["main"], main_f, (255, 255, 255), (W / 2, 29)),
        (sc["sub"], sub_f, (189, 193, 198), (W / 2, 60)),
    ])


def make_steps(active):
    for fs in range(15, 10, -1):
        fb = font(FONT_B, fs)
        labels = [f"{i + 1} {sc['step']}" for i, sc in enumerate(SCENES)]
        widths = [fb.getlength(t) + 24 for t in labels]
        gap = 8
        total = sum(widths) + gap * (len(widths) - 1)
        if total <= W - 24:
            break
    else:
        raise AssertionError("step pills do not fit")
    im = Image.new("RGB", (W, TOP), (255, 255, 255))
    d = ImageDraw.Draw(im)
    d.line([(0, TOP - 1), (W, TOP - 1)], fill=(218, 220, 224))
    x = (W - total) / 2
    for i, (t, w) in enumerate(zip(labels, widths)):
        if i == active:
            bg, fg = ACCENT, (255, 255, 255)
        elif i < active:
            bg, fg = (232, 240, 254), ACCENT
        else:
            bg, fg = (241, 243, 244), (95, 99, 104)
        d.rounded_rectangle([x, 14, x + w, TOP - 14], radius=(TOP - 28) // 2, fill=bg)
        d.text((x + w / 2, TOP / 2), t, font=fb, fill=fg, anchor="mm")
        x += w + gap
    return im


# ---- 準備 ---------------------------------------------------------------
for d_ in (FRAMES, CHECK):
    shutil.rmtree(d_, ignore_errors=True)
    d_.mkdir(parents=True, exist_ok=True)

IMGS = {sc["shot"]: load_shot(sc["shot"]) for sc in SCENES}
POINTER, PTR_PAD = make_pointer()
POINTER_FLIP = ImageOps.mirror(POINTER)       # 右端用（尾が左側に出る）
PTR_FLIP_TIP = POINTER.width - PTR_PAD
CAPTIONS = [make_caption(sc) for sc in SCENES]
STEPS = [make_steps(i) for i in range(N_SC)]

BASE = Image.new("RGBA", (W, H), (32, 33, 36, 255))
DIP = Image.new("RGB", (W, SCR_H), DIP_C)
_screen_cache = {}


def pointer_sprite(px):
    """(sprite, 先端x, 先端y)。右端に近いときは左右反転して尾が切れないようにする。"""
    if px > FLIP_X:
        return POINTER_FLIP, PTR_FLIP_TIP, PTR_PAD
    return POINTER, PTR_PAD, PTR_PAD


def screen(si, cam):
    key = (si, int(round(cam[0])), int(round(cam[1])))
    if key not in _screen_cache:
        if len(_screen_cache) > 64:
            _screen_cache.clear()
        cx, cy = key[1], key[2]
        _screen_cache[key] = IMGS[SCENES[si]["shot"]].crop((cx, cy, cx + W, cy + SCR_H))
    return _screen_cache[key]


def render(fr):
    old, new, a = scene_state(fr)
    canvas = BASE.copy()

    # 実画面: 同系統はハードカット（new を即表示）、別画面は DIP_C を経由（二重像を作らない）
    scr = screen(new, cam_at(new, fr))
    if old is not None and a < 1 and SCENES[new]["enter"] == "fade":
        if a < 0.5:
            scr = Image.blend(screen(old, cam_at(old, fr)), DIP, ease(a * 2))
        else:
            scr = Image.blend(DIP, scr, ease(a * 2 - 1))
    canvas.paste(scr.convert("RGBA"), (0, TOP))

    # ステップ帯
    if old is not None and a < 1:
        band = STEPS[old] if a <= 0 else Image.blend(STEPS[old], STEPS[new], a)
    else:
        band = STEPS[new]
    canvas.paste(band.convert("RGBA"), (0, 0))

    # キャプション（旧: フェードアウト / 新: フェード＋スライドイン）
    if old is not None and a < 1:
        k_old = 1 - ease(min(1.0, a * 2))
        k_new = ease((a - 0.3) / 0.7)
        if k_old > 0:
            composite(canvas, with_alpha(CAPTIONS[old], k_old), 0, CAP_Y)
        if k_new > 0:
            composite(canvas, with_alpha(CAPTIONS[new], k_new), 0, CAP_Y + int(round((1 - k_new) * 16)))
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

    # ポインター（先端 = pointer_at。右端では左右反転）
    px, py = pointer_at(fr)
    spr, tx, ty = pointer_sprite(px)
    composite(canvas, spr, int(round(px)) - tx, int(round(py)) - ty)
    return canvas


# ---- assert ------------------------------------------------------------
# 1) クリック／注目の瞬間、ポインター先端が対象中心にある
for kind, fc, si, p, name in TARGET_CHECKS:
    old, new, a = scene_state(fc)
    assert old is None and new == si, f"{name}: target frame {fc} is inside a transition"
    expect = to_canvas(p, cam_at(si, fc))
    got = pointer_at(fc)
    assert dist(expect, got) < 0.01, f"{name}: pointer {got} != target {expect}"
    assert 8 <= got[0] <= W - 8 and TOP + 8 <= got[1] <= CAP_Y - 8, f"{name}: off screen {got}"

# 2) ポインターが跳ばない（ループ継ぎ目も含む）
pts = [pointer_at(i) for i in range(TOTAL + 1)]
steps_px = [dist(pts[i], pts[i + 1]) for i in range(TOTAL)]
max_step = max(steps_px)
assert max_step <= MAX_STEP, f"pointer jump {max_step:.1f}px at frame {steps_px.index(max_step)}"
assert dist(pts[0], pts[TOTAL]) < 1e-6, "pointer loop seam mismatch"
for i, (px, py) in enumerate(pts):
    spr, tx, ty = pointer_sprite(px)
    x0 = int(round(px)) - tx
    assert 0 <= x0 and x0 + spr.width <= W, f"pointer sprite cut off at frame {i} (x={px:.1f})"

# 3) ループ継ぎ目: f=TOTAL の状態が f=0 と一致
first = np.asarray(render(0).convert("RGB"), dtype=np.int16)
seam = np.asarray(render(TOTAL).convert("RGB"), dtype=np.int16)
seam_diff = np.abs(first - seam)
assert seam_diff.max() <= 2 and seam_diff.mean() < 0.01, \
    f"loop seam mismatch: max {seam_diff.max()} mean {seam_diff.mean():.4f}"
assert 20 * FPS <= TOTAL <= MAX_SEC * FPS, f"unexpected length {TOTAL / FPS:.2f}s"

# ---- フレーム書き出し（同一フレームは遅延マージ） ---------------------------
check_at = {}
for k, (kind, fc, si, p, name) in enumerate(TARGET_CHECKS):
    check_at[fc] = f"{kind}_{k:02d}_s{si}_{name}.png"
for si in range(1, N_SC):
    if SCENES[si]["enter"] == "cut":
        check_at[STARTS[si] - 1] = f"cut_{si - 1}to{si}_before.png"
        check_at[STARTS[si]] = f"cut_{si - 1}to{si}_after.png"
    else:
        for q in (XF // 4, XF // 2, 3 * XF // 4):
            check_at[STARTS[si] + q] = f"xf_{si - 1}to{si}_{q:02d}.png"
for q in (XF // 4, XF // 2, 3 * XF // 4):
    check_at[TOTAL - XF + q] = f"xf_{N_SC - 1}to0_{q:02d}.png"
check_at[0] = "seam_first.png"
check_at[TOTAL - 1] = "seam_last.png"

groups = []
prev = None
for i in range(TOTAL):
    im = render(i).convert("RGB")
    if i in check_at:
        im.save(CHECK / check_at[i])
    arr = np.asarray(im)
    if prev is not None and np.array_equal(arr, prev):
        groups[-1][1] += 1
        continue
    path = FRAMES / f"f{len(groups):05d}.png"
    im.save(path, compress_level=1)
    groups.append([path, 1])
    prev = arr

assert sum(n for _, n in groups) == TOTAL

lst = WORK / "frames.ffconcat"
with open(lst, "w") as fh:
    fh.write("ffconcat version 1.0\n")
    for path, n in groups:
        fh.write(f"file '{path}'\nduration {n / FPS:.6f}\n")
final_delay = groups[-1][1] * 100 // FPS

# ---- GIF 生成（品質ラダー） ---------------------------------------------
palette = WORK / "palette.png"
attempts = []
chosen = None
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
    if chosen[0] > SIZE_HARD:
        raise SystemExit(f"GIF too large even at lowest quality: {chosen[0] / 1048576:.2f} MB")
    print(f"  note: could not reach 15MB, using smallest ({chosen[0] / 1048576:.2f} MB)")
shutil.copyfile(chosen[1], OUT)

# ---- 検証出力 -----------------------------------------------------------
probe = json.loads(run([
    "ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0",
    "-show_entries", "stream=width,height,nb_read_frames:format=duration,size",
    "-of", "json", str(OUT)]))
st = probe["streams"][0]
fmt = probe["format"]
assert (st["width"], st["height"]) == (W, H), f"gif size {st['width']}x{st['height']}"
gif_dur = float(fmt.get("duration", "nan"))
logical_dur = TOTAL / FPS
if not math.isnan(gif_dur) and abs(gif_dur - logical_dur) > 0.05:
    print(f"  WARNING: gif duration {gif_dur:.2f}s != logical {logical_dur:.2f}s")

print(f"output      : {OUT}")
print(f"size        : {int(fmt['size']) / 1048576:.2f} MB "
      f"(colors={chosen[2]['colors']}, bayer_scale={chosen[2]['bayer']})")
print(f"dimensions  : {st['width']}x{st['height']}")
print(f"duration    : {logical_dur:.2f} s (ffprobe {gif_dur:.2f} s)")
print(f"fps         : {FPS} (logical; static frames merged by delay)")
print(f"frames      : {TOTAL} logical / {st.get('nb_read_frames')} in GIF ({len(groups)} unique)")
print(f"scene starts: " + ", ".join(f"{s / FPS:.2f}s" for s in STARTS))
print("transitions : " + ", ".join(f"{si - 1}->{si % N_SC} {SCENES[si % N_SC]['enter']}" for si in range(1, N_SC + 1)))
print(f"max pointer step: {max_step:.1f}px/frame, loop seam diff max {int(seam_diff.max())}")
print(f"check frames: {CHECK}")
