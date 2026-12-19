#!/usr/bin/env python3
"""実機画面収録から、Neon高 vs ヘリウム標準の左右比較デモGIFを作る。

Claude Code デザイン案（2026-12-19）採用:
- Neon高=濃緑 #0F4D2E、ヘリウム標準=明緑 #2A8A5A で左右を色分け
  （ラベルピル・スマホ枠・背景の淡い面・中央数値・横バーまで統一）
- 中央テキストは側タグ（◀ Neon高 / ヘリウム標準 ▶）＋数値の組で、
  Neonは左揃え・ヘリウムは右揃え。「vs」は短い罫線に置換
- 文字アニメーション: フェード＋スライドイン、カウントアップ、
  結論ピルのポップ、スマホ充電場面の横バー
1160x840、全場面30fps（静止フレームは duration に畳む）。
GIFの遅延は1/100秒単位なので、各フレームの遅延を累積時刻の丸め差
（3,3,4cs の繰り返し）で決め、平均でちょうど30fpsにする。
256色の全体パレット＋誤差拡散ディザ（変化した矩形だけ再ディザ）で書き出す。
中間: 元動画の抽出フレームは /tmp に JPEG(q2)、合成フレームは容量の大きい
~/.cache 側に PNG（無劣化）で置き、終わったら消す。
ステータスバー・アドレスバー・Safariツールバー・連携アカウント名・グリッチ区間は使わない。
画面上端は黒い余白（時刻・電池なし）にして Dynamic Island をそこに置き、内容と重ねない。
ポインターは元動画のピクセル座標で指定し、画面と同じ切り抜き・縮尺で写像する。
"""
import hashlib, math, subprocess, shutil
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
HELIUM = Path.home() / "workspace/user/media_library/video/15/15bf8fa22e08ee98718d1953ad820467e37d3405ceac44fc726c4b75c08966f3.mp4"
NEON = Path.home() / "workspace/user/media_library/video/b0/b04d1158bf9ea526c60633928271a51a4c79a860b109641bd212f290de166182.mp4"
TMP = Path("/tmp/demo-compare-frames")                    # 抽出JPEG（軽い）
OUT_TMP = Path.home() / ".cache/demo-compare-out"          # 合成PNG（/tmp は512MBしかない）
W, H, STAGE = 1160, 840, 760
REG = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
BOLD = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
_fonts = {}
def F(size, bold=False):
    k = (size, bold)
    if k not in _fonts:
        _fonts[k] = ImageFont.truetype(BOLD if bold else REG, size)
    return _fonts[k]

BG = (247, 250, 248); INK = (29, 42, 32); SUB = (85, 102, 90)
BAND = (20, 42, 30); WHITE = (255, 255, 255); LINE = (220, 229, 223)
NEON_C = (15, 77, 46)        # #0F4D2E 濃緑（重い）
HELI_C = (42, 138, 90)       # #2A8A5A 明緑（軽い）
HELI_TAG = (30, 122, 76)     # #1E7A4C
HELI_BAR = (143, 212, 171)   # #8FD4AB
NEON_ZONE = (224, 237, 228)  # 左の淡い面（濃いめ）
HELI_ZONE = (238, 247, 240)  # 右の淡い面（淡め）
BAR_BG = (238, 243, 240)

CX = 580          # 中央列の中心
LX, RX = 408, 752  # 中央列の左右端（Neon左揃え / ヘリウム右揃え）

def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))

def ease(t):
    t = min(1.0, max(0.0, t))
    return 1 - (1 - t) ** 3

def prog(t, t0, t1):
    if t1 <= t0:
        return 1.0 if t >= t0 else 0.0
    return min(1.0, max(0.0, (t - t0) / (t1 - t0)))

# ---- 中央テキストの部品（t=場面開始からの秒） ----

def heading(d, text, t, y, t0=0.0):
    p = ease(prog(t, t0, t0 + 0.3))
    if p <= 0:
        return
    d.text((CX, y + 14 * (1 - p)), text, font=F(22, True),
           fill=mix(BG, INK, p), anchor="mm")

def side_block(d, side, value_text, t, y, t0, count=None, note=None):
    """側タグ＋主数値。side='neon'|'heli'。count=(a,b,fmt,t0,t1) で数値を差し替え。"""
    neon = side == "neon"
    color = NEON_C if neon else HELI_C
    tag_color = NEON_C if neon else HELI_TAG
    tag = "◀ ● Neon高" if neon else "ヘリウム標準 ○ ▶"
    x = LX if neon else RX
    anchor = "lm" if neon else "rm"
    p = ease(prog(t, t0, t0 + 0.3))
    if p <= 0:
        return
    dy = 14 * (1 - p)
    d.text((x, y + dy), tag, font=F(16, True),
           fill=mix(BG, tag_color, p), anchor=anchor)
    if count:
        a, b, fmt, c0, c1, linear = count
        if isinstance(a, list):
            # 区間つなぎのカウント: a=[(v0, v1, s0, s1), ...] を時刻順に線形でたどる
            v = a[0][0]
            for v0, v1, s0, s1 in a:
                if t >= s0:
                    v = v0 + (v1 - v0) * prog(t, s0, s1)
        else:
            cp = prog(t, c0, c1)
            v = a + (b - a) * (cp if linear else ease(cp))
        value_text = fmt.format(v)
    d.text((x, y + 42 + dy), value_text, font=F(44, True),
           fill=mix(BG, color, p), anchor=anchor)
    if note:
        np_ = ease(prog(t, t0 + 0.3, t0 + 0.6))
        if np_ > 0:
            # 数値の外側（Neonは右、ヘリウムは左）に置き、数値に重ねない
            tw = d.textlength(value_text, font=F(44, True))
            pw_ = d.textlength(note, font=F(16, True)) + 24
            px0 = x + tw + 14 if neon else x - tw - 14 - pw_
            d.rounded_rectangle([px0, y + 29, px0 + pw_, y + 55], radius=13,
                                fill=mix(BG, HELI_ZONE, np_),
                                outline=mix(BG, HELI_BAR, np_), width=2)
            d.text((px0 + pw_ / 2, y + 42), note, font=F(16, True),
                   fill=mix(BG, HELI_TAG, np_), anchor="mm")

def divider(d, t, y, t0=0.6):
    p = ease(prog(t, t0, t0 + 0.3))
    if p <= 0:
        return
    half = 60 * p
    d.line([CX - half, y, CX + half, y], fill=mix(BG, LINE, p), width=2)

def conclusion(d, text, t, y, t0):
    p = prog(t, t0, t0 + 0.25)
    if p <= 0:
        return
    # ポップ: 0.9 -> 1.08 -> 1.0
    scale = 0.9 + 0.18 * ease(min(1.0, p * 1.6)) if p < 0.62 else 1.08 - 0.08 * ease((p - 0.62) / 0.38)
    size = max(10, round(24 * scale))
    tw = d.textlength(text, font=F(size, True))
    pw, ph = tw + 44, 44 * scale
    fade = ease(p)
    d.rounded_rectangle([CX - pw / 2, y - ph / 2, CX + pw / 2, y + ph / 2],
                        radius=ph / 2, fill=mix(BG, WHITE, fade),
                        outline=mix(BG, LINE, fade), width=2)
    d.text((CX, y), text, font=F(size, True), fill=mix(BG, INK, fade), anchor="mm")

def note_line(d, text, t, y, t0):
    p = ease(prog(t, t0, t0 + 0.3))
    if p <= 0:
        return
    d.text((CX, y), text, font=F(18), fill=mix(BG, SUB, p), anchor="mm")

def bar(d, side, frac, t, y, t0, dur):
    """横バー。frac=最終割合(0..1)。同じ速さで伸ばす前提で dur を渡す。"""
    neon = side == "neon"
    color = NEON_C if neon else HELI_BAR
    p = prog(t, t0, t0 + dur)
    x0, x1 = LX, RX
    d.rounded_rectangle([x0, y, x1, y + 10], radius=5, fill=BAR_BG)
    w = (x1 - x0) * frac * p
    if w > 10:
        d.rounded_rectangle([x0, y, x0 + w, y + 10], radius=5, fill=color)

# ---- 場面ごとの中央描画 ----

def center_scene0(d, t):
    heading(d, "軽い質問を1としたとき", t, 190)
    side_block(d, "neon", "約23倍", t, 250, 0.2,
               count=(1, 23, "約{:.0f}倍", 0.2, 0.8, False))
    divider(d, t, 345, 0.7)
    side_block(d, "heli", "約2.2倍", t, 385, 0.5,
               count=(1.0, 2.2, "約{:.1f}倍", 0.5, 1.1, False))
    conclusion(d, "モードで約10倍違う", t, 520, 1.3)

def center_scene1(d, t):
    p = ease(prog(t, 0.0, 0.25))
    dots = "・" * (1 + int(t / 0.25) % 3)
    d.text((CX, 320 + 14 * (1 - p)), f"考え中{dots}", font=F(42, True),
           fill=mix(BG, NEON_C, p), anchor="mm")
    note_line(d, "計算中は豆電球が", t, 390, 0.3)
    note_line(d, "ビリビリ発光する", t, 422, 0.45)

def center_scene2(d, t):
    # 左画面のバッジ表示に合わせる: 元動画40.0〜45.3秒で4.9→5.6、つなぎ(2.6〜2.85秒)の後は6.9
    side_block(d, "neon", "約6.9 Wh", t, 240, 0.0,
               count=([(4.9, 5.6, 0.0, 2.6), (5.6, 6.9, 2.6, 2.85)], None,
                      "約{:.1f} Wh", None, None, True))
    divider(d, t, 335, 0.5)
    side_block(d, "heli", "約0.81 Wh", t, 375, 0.4, note="確定")
    note_line(d, "考えている間も、消費は積み上がる", t, 510, 1.0)

def center_scene3(d, t):
    heading(d, "この質問1回あたり", t, 190)
    side_block(d, "neon", "約6.9 Wh", t, 250, 0.2)
    divider(d, t, 345, 0.6)
    side_block(d, "heli", "約0.81 Wh", t, 385, 0.45)
    note_line(d, "差は約6.1 Wh", t, 490, 1.0)
    conclusion(d, "約8.5倍", t, 545, 1.4)

def center_scene4(d, t):
    if t < 3.0:
        fade_out = 1 - prog(t, 2.8, 3.0)
        heading(d, "電気代にすると（1回）", t, 190)
        side_block(d, "neon", "約0.21円/回", t, 250, 0.2,
                   count=(0, 0.21, "約{:.2f}円/回", 0.2, 0.8, False))
        divider(d, t, 345, 0.7)
        side_block(d, "heli", "約0.025円/回", t, 385, 0.5,
                   count=(0, 0.025, "約{:.3f}円/回", 0.5, 1.1, False))
    else:
        t2 = t - 3.0
        heading(d, "1日10回 × 30日なら", t2, 190, 0.2)
        side_block(d, "neon", "約64円/月", t2, 250, 0.3,
                   count=(0, 64, "約{:.0f}円/月", 0.3, 1.0, False))
        divider(d, t2, 345, 0.8)
        side_block(d, "heli", "約7.5円/月", t2, 385, 0.5,
                   count=(0, 7.5, "約{:.1f}円/月", 0.5, 1.2, False))
        conclusion(d, "差は約57円/月", t2, 520, 1.5)
    note_line(d, "1kWh 31円で換算した推定", t, 620, 0.8)

def center_scene5(d, t):
    heading(d, "スマホ充電にすると（1回）", t, 190)
    # 同じ速さ（1%あたり約0.022秒）で伸ばす。ヘリウムは先に止まる
    side_block(d, "neon", "約46%分", t, 250, 0.2,
               count=(0, 46, "約{:.0f}%分", 0.3, 1.3, True))
    bar(d, "neon", 0.46, t, 322, 0.3, 1.0)
    divider(d, t, 375, 0.6)
    side_block(d, "heli", "約5%分", t, 415, 0.2,
               count=(0, 5, "約{:.0f}%分", 0.3, 0.41, True))
    bar(d, "heli", 0.05, t, 487, 0.3, 0.11)
    note_line(d, "電池15Whで換算した推定", t, 580, 1.5)

def center_scene6(d, t):
    lines = [("重いモードの", INK), ("瞬間に見えるから", INK),
             ("軽いモードへ", HELI_C), ("戻せる", HELI_C)]
    y = 250
    for i, (text, color) in enumerate(lines):
        p = ease(prog(t, i * 0.15, i * 0.15 + 0.3))
        if p > 0:
            d.text((CX, y + 14 * (1 - p)), text, font=F(32, True),
                   fill=mix(BG, color, p), anchor="mm")
        y += 56

SCENES = [
    dict(left=(HELIUM, 1.0, 1.0), right=(HELIUM, 17.0, 17.0), dur=4.0,
         center=center_scene0,
         caption="左がNeon高、右がヘリウム標準。倍率がその場で見える"),
    # Neon 14.0〜14.5秒はアプリ案内バナーの無い別レイアウトで画面が跳ぶため、15秒から使う
    dict(left=(NEON, 15.0, 21.0), right=(HELIUM, 31.0, 37.0), dur=2.0,
         center=center_scene1,
         caption="送信直後から、考え中の消費が見える"),
    # Neon 45.4〜54.3秒は電力メーターのパネルが本文に重なるグリッチ区間なので使わない。
    # パネルが出る前(40.0〜45.3秒)と閉じた後(54.6〜55.5秒)だけを使い、0.25秒のクロスフェードでつなぐ
    dict(left=(NEON, 40.0, 55.5), right=(HELIUM, 41.0, 41.0), dur=3.5,
         left_parts=[(40.0, 45.3, 2.6), (54.6, 55.5, 0.9)], xfade=0.25,
         center=center_scene2,
         caption="Neon高は回答が長くなるほど推定が増えていく"),
    dict(left=(NEON, 55.5, 55.5), right=(HELIUM, 41.0, 41.0), dur=5.0,
         center=center_scene3,
         caption="この質問の推定。モードの選び方でここまで変わる"),
    dict(left=(NEON, 55.5, 55.5), right=(HELIUM, 41.0, 41.0), dur=6.5,
         center=center_scene4,
         caption="電気代に換算しても、差は積み上がる"),
    dict(left=(NEON, 55.5, 55.5), right=(HELIUM, 41.0, 41.0), dur=5.0,
         center=center_scene5,
         caption="1回の質問で、ここまで差が出る"),
    dict(left=(HELIUM, 1.0, 1.0), right=(HELIUM, 17.0, 17.0), dur=4.0,
         center=center_scene6,
         caption="Gemini電力メーター：使うその場で可視化する"),
]
FPS = 30
JPG_Q = ["-q:v", "2"]   # 中間JPEG（mjpeg q2 ≒ 品質95相当）
DITHER = "floyd_steinberg"

def extract(tag, src, start, end, dur, fps):
    d = TMP / tag
    d.mkdir(parents=True, exist_ok=True)
    n = max(1, round(dur * fps))
    if end <= start:
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", str(start),
                        "-i", str(src), "-vframes", "1", str(d / "0000.png")], check=True)
        return [d / "0000.png"] * n
    speed = (end - start) / dur
    vf = f"trim=start={start}:end={end},setpts=(PTS-STARTPTS)/{speed},fps={fps}"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src),
                    "-vf", vf, *JPG_Q, str(d / "%04d.jpg")], check=True)
    frames = sorted(d.glob("*.jpg"))
    while len(frames) < n:
        frames.append(frames[-1])
    return frames[:n]

def extract_parts(tag, src, parts, xfade, dur, fps):
    """複数区間をつなぐ。parts=[(start, end, 出力秒), ...]。
    2区間目以降の頭 xfade 秒は、前区間の最終フレームからクロスフェードする。"""
    frames = []
    for k, (s0, s1, pdur) in enumerate(parts):
        fr = extract(f"{tag}{k}", src, s0, s1, pdur, fps)
        if frames and xfade > 0:
            nx = max(1, round(xfade * fps))
            last = Image.open(frames[-1]).convert("RGB")
            d = TMP / f"{tag}{k}x"
            d.mkdir(parents=True, exist_ok=True)
            for j in range(min(nx, len(fr))):
                a = (j + 1) / (nx + 1)
                b = Image.blend(last, Image.open(fr[j]).convert("RGB"), a)
                q = d / f"{j:04d}.jpg"
                b.save(q, quality=95)
                fr[j] = q
        frames.extend(fr)
    n = max(1, round(dur * fps))
    while len(frames) < n:
        frames.append(frames[-1])
    return frames[:n]

# 元動画(720x1566)から使う範囲: アドレスバー(〜y190)とSafariツールバー(y1428〜)を除く
CROP = (0, 196, 720, 1424)
SCR_H = 620          # 画面の高さ
PAD = 40             # 画面上端の黒い余白（Dynamic Island 用。時刻・電池は描かない）
CONTENT_H = SCR_H - PAD
SCALE = CONTENT_H / (CROP[3] - CROP[1])          # 縦横同じ縮尺（歪ませない）
SCR_W = round((CROP[2] - CROP[0]) * SCALE)
PHONE_Y = 100

def phone(frame_path):
    im = Image.open(frame_path).convert("RGB").crop(CROP)
    im = im.resize((SCR_W, CONTENT_H), Image.LANCZOS)
    scr = Image.new("RGB", (SCR_W, SCR_H), (1, 0, 1))
    scr.paste(im, (0, PAD))
    mask = Image.new("L", (SCR_W, SCR_H), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, SCR_W - 1, SCR_H - 1], radius=36, fill=255)
    return scr, mask, SCR_W, SCR_H

def draw_phone(img, d, frame_path, cx, label, neon):
    ph_im, mask, pw, ph = phone(frame_path)
    x, y = cx - pw // 2, PHONE_Y
    tw = d.textlength(label, font=F(24, True))
    lx0, lx1 = cx - tw / 2 - 26, cx + tw / 2 + 26
    if neon:
        d.rounded_rectangle([lx0, 22, lx1, 68], radius=23, fill=NEON_C)
        d.text((cx, 45), label, font=F(24, True), fill=WHITE, anchor="mm")
        ring = NEON_C
    else:
        d.rounded_rectangle([lx0, 22, lx1, 68], radius=23, fill=WHITE,
                            outline=HELI_C, width=2)
        d.text((cx, 45), label, font=F(24, True), fill=HELI_TAG, anchor="mm")
        ring = HELI_BAR
    # 実機iPhone風: 側面ボタン -> 色フレーム -> 黒ベゼル -> 画面 -> Dynamic Island
    # 角丸は同心（画面36 / ベゼル46 / フレーム50）
    btn = (52, 60, 56)
    d.rounded_rectangle([x - 17, y + 112, x - 12, y + 140], radius=2, fill=btn)   # アクションボタン
    d.rounded_rectangle([x - 17, y + 160, x - 12, y + 214], radius=2, fill=btn)   # 音量+
    d.rounded_rectangle([x - 17, y + 226, x - 12, y + 280], radius=2, fill=btn)   # 音量-
    d.rounded_rectangle([x + pw + 12, y + 176, x + pw + 17, y + 258], radius=2, fill=btn)  # 電源
    d.rounded_rectangle([x - 14, y - 14, x + pw + 13, y + ph + 13], radius=50, fill=ring)
    d.rounded_rectangle([x - 10, y - 10, x + pw + 9, y + ph + 9], radius=46, fill=(8, 10, 9))
    img.paste(ph_im, (x, y), mask)
    # Dynamic Island: 上端の黒い余白の中に収め、画面内容とは重ねない
    iw, ih = 98, 28
    ix, iy = cx - iw // 2, y + 7
    # 黒い余白の上でも形が分かるよう、ごく細い縁取りを付ける
    d.rounded_rectangle([ix - 1, iy - 1, ix + iw + 1, iy + ih + 1], radius=ih // 2 + 1,
                        fill=(0, 0, 0), outline=(58, 62, 60), width=1)
    d.ellipse([ix + iw - 23, iy + 9, ix + iw - 13, iy + 19], fill=(26, 32, 42))
    d.ellipse([ix + iw - 20, iy + 12, ix + iw - 16, iy + 16], fill=(50, 66, 90))
    return x, y, pw, ph

def to_screen(geom, sx, sy):
    # 元動画のピクセル座標 -> 合成画像の座標（phone() と同じ切り抜き・縮尺）
    x, y, pw, ph = geom
    return x + (sx - CROP[0]) * SCALE, y + PAD + (sy - CROP[1]) * SCALE

# ポインター（タッチインジケーター）の行き先。元動画(720x1566)で実測したピクセル座標
# 数字・豆電球を隠さないよう、押す位置はそれぞれの部品の端（単位や▾）に寄せる
BADGE = (655, 450)    # 右上の倍率バッジ（緑のピル x362〜697, y408〜491）の右端寄り
MODE = (262, 366)     # 左上のモード表示「Neon 高 ▾」の▾（▾はx239〜254、「高」x201〜226を隠さない）
SEND = (619, 1305)    # 入力欄右端の送信/停止ボタン
ANSWER = (360, 760)   # 回答本文
PANEL = (650, 968)    # 開いた電力メーター内「今のモード：…約N倍」の行末の右
# (時刻, 元x, 元y, タップするか)。各場面の最初の位置は前の場面の最後の位置と同じにして跳ばせない
# （最後の場面の終わりも最初の場面の始まりと同じ位置にし、ループでも跳ばない）
POINTERS = [
    # scene0 倍率: モード表示 -> バッジをタップ -> パネルの倍率 -> 次の送信ボタンへ
    ([(0.0, *MODE, False), (0.8, *BADGE, True), (2.0, *BADGE, False),
      (2.8, *PANEL, False), (3.4, *PANEL, False), (4.0, *SEND, False)],
     [(0.0, *BADGE, False), (1.1, *BADGE, True), (2.2, *BADGE, False),
      (2.9, *PANEL, False), (3.4, *PANEL, False), (4.0, *SEND, False)]),
    # scene1 考え中: 送信ボタンをタップ -> バッジへ
    ([(0.0, *SEND, True), (0.8, *BADGE, False), (2.0, *BADGE, False)],
     [(0.0, *SEND, True), (0.8, *BADGE, False), (2.0, *BADGE, False)]),
    # scene2 積み上がり: パネルは開かない（開閉区間はグリッチのため不使用）。
    # 左はバッジに添えたまま、増えていく推定を指し続ける（タップなし）
    ([(0.0, *BADGE, False), (3.5, *BADGE, False)],
     [(0.0, *BADGE, False), (0.6, *BADGE, True), (3.5, *BADGE, False)]),
    # scene3 1回あたり: 回答 -> バッジをタップ
    ([(0.0, *BADGE, False), (1.6, *ANSWER, False), (3.2, *BADGE, True), (5.0, *BADGE, False)],
     [(0.0, *BADGE, False), (1.6, *ANSWER, False), (3.2, *BADGE, True), (5.0, *BADGE, False)]),
    # scene4 電気代: バッジ、後半で再タップ
    ([(0.0, *BADGE, False), (0.3, *BADGE, True), (3.3, *BADGE, True), (6.5, *BADGE, False)],
     [(0.0, *BADGE, False), (0.3, *BADGE, True), (3.3, *BADGE, True), (6.5, *BADGE, False)]),
    # scene5 スマホ充電: バッジ
    ([(0.0, *BADGE, False), (0.3, *BADGE, True), (5.0, *BADGE, False)],
     [(0.0, *BADGE, False), (0.3, *BADGE, True), (5.0, *BADGE, False)]),
    # scene6 締め: 左はモード表示をタップ（軽いモードへ戻せる）、右はバッジをタップ
    ([(0.0, *BADGE, False), (1.0, *MODE, True), (4.0, *MODE, False)],
     [(0.0, *BADGE, False), (1.2, *BADGE, True), (4.0, *BADGE, False)]),
]
RIPPLE = 0.5

def smooth(t):
    # ease-in-out（移動の出だしと着地をなめらかに）
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)

def pointer_pos(keys, t):
    if t <= keys[0][0]:
        return keys[0][1], keys[0][2]
    for (t0, x0, y0, _), (t1, x1, y1, _) in zip(keys, keys[1:]):
        if t <= t1:
            p = smooth(prog(t, t0, t1))
            return x0 + (x1 - x0) * p, y0 + (y1 - y0) * p
    return keys[-1][1], keys[-1][2]

def draw_pointer(img, geom, keys, t, neon):
    cx, cy = to_screen(geom, *pointer_pos(keys, t))
    color = NEON_C if neon else HELI_C
    ov = Image.new("RGBA", img.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    # タップ波紋: タップした位置に固定して広がる（ポインターに引きずられない）
    for kt, kx, ky, tap in keys:
        if tap and 0 <= t - kt < RIPPLE:
            p = (t - kt) / RIPPLE
            tx, ty = to_screen(geom, kx, ky)
            r = 15 + 30 * ease(p)
            od.ellipse([tx - r, ty - r, tx + r, ty + r],
                       outline=WHITE + (round(150 * (1 - p)),), width=5)
            od.ellipse([tx - r, ty - r, tx + r, ty + r],
                       outline=color + (round(230 * (1 - p)),), width=3)
    # 押した瞬間は少し縮む（0.12秒で最小、0.24秒で戻る）
    press = 0.0
    for kt, _, _, tap in keys:
        if tap and 0 <= t - kt < 0.24:
            press = max(press, 1 - abs((t - kt) - 0.12) / 0.12)
    r = 15 - 3 * press
    od.ellipse([cx - r, cy - r, cx + r, cy + r],
               fill=(255, 255, 255, 70), outline=color + (240,), width=3)
    od.ellipse([cx - 3.5, cy - 3.5, cx + 3.5, cy + 3.5], fill=color + (255,))
    img.paste(Image.alpha_composite(img.convert("RGBA"), ov).convert("RGB"), (0, 0))

def compose(left_path, right_path, scene, t):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    # 左右の淡い面（Neon側が濃いめ、ヘリウム側が淡め）
    d.rounded_rectangle([8, 8, 388, STAGE - 8], radius=28, fill=NEON_ZONE)
    d.rounded_rectangle([772, 8, W - 8, STAGE - 8], radius=28, fill=HELI_ZONE)
    lg = draw_phone(img, d, left_path, 198, "Neon 高", True)
    rg = draw_phone(img, d, right_path, 962, "ヘリウム 標準", False)
    si = scene.get("_i", 0)
    draw_pointer(img, lg, POINTERS[si][0], t, True)
    draw_pointer(img, rg, POINTERS[si][1], t, False)
    d = ImageDraw.Draw(img)
    # 推定の明示（常時）
    tw = d.textlength("数値はすべて推定", font=F(15, True))
    d.rounded_rectangle([CX - tw / 2 - 16, 28, CX + tw / 2 + 16, 62],
                        radius=17, fill=WHITE, outline=LINE, width=2)
    d.text((CX, 45), "数値はすべて推定", font=F(15, True), fill=SUB, anchor="mm")
    scene["center"](d, t)
    # キャプション帯
    d.rectangle([0, STAGE, W, H], fill=BAND)
    d.ellipse([36, STAGE + 34, 48, STAGE + 46], fill=HELI_BAR)
    d.text((64, STAGE + 40), scene["caption"], font=F(26, True), fill=WHITE, anchor="lm")
    d.text((W - 36, STAGE + 40), "Gemini電力メーター", font=F(19),
           fill=(170, 200, 180), anchor="rm")
    return img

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

# UIの単色（背景・文字・色分け）はパレットに完全一致で入れ、平らな面にディザを乗せない
UI_COLORS = [BG, INK, SUB, BAND, WHITE, LINE, NEON_C, HELI_C, HELI_TAG, HELI_BAR,
             NEON_ZONE, HELI_ZONE, BAR_BG, (170, 200, 180), (8, 10, 9), (52, 60, 56),
             (58, 62, 60), (26, 32, 42), (50, 66, 90)]

def fill_palette(pal_path):
    """palettegen の重複エントリを、欠けているUI色で埋めて256色を全部別の色にする。
    重複が足りなければ、そのUI色に最も近いエントリを完全一致の色に差し替える。"""
    im = Image.open(pal_path)
    mode = im.mode
    px = [tuple(c[:3]) for c in im.convert("RGB").getdata()]
    seen, dup = set(), []
    for i, c in enumerate(px):
        if c in seen:
            dup.append(i)
        seen.add(c)
    keep = set()
    for ui in UI_COLORS:
        if ui in px:
            keep.add(px.index(ui))
            continue
        if dup:
            k = dup.pop(0)
        else:
            k = min((i for i in range(len(px)) if i not in keep),
                    key=lambda i: sum((a - b) ** 2 for a, b in zip(px[i], ui)))
        px[k] = ui
        keep.add(k)
    # それでも残った重複は、使われにくい中間の灰緑で埋める（同色を2つ持たない）
    for k in dup:
        c = (128, 140, 132)
        while c in px:
            c = (c[0] + 1, c[1], c[2])
        px[k] = c
    out = Image.new("RGB", im.size)
    out.putdata(px)
    out.convert(mode).save(pal_path)
    print("palette unique colors", len(set(px)))

def main():
    for t in (TMP, OUT_TMP):
        if t.exists():
            shutil.rmtree(t)
    TMP.mkdir(parents=True)
    out = OUT_TMP; out.mkdir(parents=True)
    entries = []  # [path, 連続フレーム数]
    n = 0
    prev_hash = None
    for i, scene in enumerate(SCENES):
        scene["_i"] = i
        if "left_parts" in scene:
            lf = extract_parts(f"s{i}L", scene["left"][0], scene["left_parts"],
                               scene["xfade"], scene["dur"], FPS)
        else:
            lf = extract(f"s{i}L", *scene["left"], scene["dur"], FPS)
        rf = extract(f"s{i}R", *scene["right"], scene["dur"], FPS)
        for j, (lp, rp) in enumerate(zip(lf, rf)):
            img = compose(lp, rp, scene, j / FPS)
            h = hashlib.md5(img.tobytes()).hexdigest()
            if h == prev_hash and entries:
                entries[-1][1] += 1  # 静止フレームは畳む
                continue
            prev_hash = h
            p = out / f"{n:04d}.png"
            img.save(p, compress_level=1)
            entries.append([p, 1])
            n += 1
        for d in TMP.glob(f"s{i}[LR]*"):
            shutil.rmtree(d, ignore_errors=True)
        print(i, "scene done", n, "unique frames so far", flush=True)
    total = sum(c for _, c in entries) / FPS
    print("total", n, "unique frames =", round(total, 2), "s")
    lst = out / "list.txt"
    with open(lst, "w") as f:
        for p, c in entries:
            f.write(f"file '{p}'\nduration {c / FPS:.6f}\n")
        # 末尾の file 行の重複は付けない（passthrough だと余分な1フレームになる）
    pal = out / "pal.png"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0",
                    "-i", str(lst),
                    "-vf", "palettegen=max_colors=256:reserve_transparent=0:stats_mode=full",
                    str(pal)], check=True)
    fill_palette(pal)
    gif = ROOT / "demo.gif"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0",
                    "-i", str(lst), "-i", str(pal),
                    "-lavfi", f"paletteuse=dither={DITHER}:diff_mode=rectangle",
                    # transdiff の透明色は各フレームで未使用の番号を借りるので、色数は減らない
                    "-fps_mode", "passthrough", "-loop", "0", str(gif)], check=True)
    patch_gif_delays(gif, gif_delays([c for _, c in entries]))
    shutil.rmtree(TMP, ignore_errors=True)
    shutil.rmtree(OUT_TMP, ignore_errors=True)
    print("wrote", gif, gif.stat().st_size)

if __name__ == "__main__":
    main()
