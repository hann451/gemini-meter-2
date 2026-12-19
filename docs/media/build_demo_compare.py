#!/usr/bin/env python3
"""実機画面収録から、Neon高 vs ヘリウム標準の左右比較デモGIFを作る。

左Neon高・右ヘリウム、中央に比較数値、下にキャプション帯。1160x720。
動きのある場面は18fps、静止場面は低fpsで長めに見せる。
ステータスバー・Safariツールバー・連携アカウント名・グリッチ区間は使わない。
"""
import subprocess, shutil
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
HELIUM = Path.home() / "workspace/user/media_library/video/15/15bf8fa22e08ee98718d1953ad820467e37d3405ceac44fc726c4b75c08966f3.mp4"
NEON = Path.home() / "workspace/user/media_library/video/b0/b04d1158bf9ea526c60633928271a51a4c79a860b109641bd212f290de166182.mp4"
TMP = Path("/tmp/demo-compare-frames")
W, H, STAGE = 1160, 720, 640
REG = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
BOLD = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
_fonts = {}
def F(size, bold=False):
    k = (size, bold)
    if k not in _fonts:
        _fonts[k] = ImageFont.truetype(BOLD if bold else REG, size)
    return _fonts[k]

BG = (243, 246, 244); INK = (29, 42, 32); SUB = (85, 102, 90)
GREEN = (31, 110, 70); BAND = (20, 42, 30); WHITE = (255, 255, 255)
SOFT = (227, 241, 230); MID = (124, 203, 147)

# scene: dict(left=(src,start,end), right=(src,start,end), dur, fps,
#             center=[(text,size,bold,color)], caption)
# start==end は静止画。dur秒に引き伸ばして左右を同期させる。
SCENES = [
    dict(left=(HELIUM, 1.0, 1.0), right=(HELIUM, 17.0, 17.0), dur=4.5, fps=4,
         center=[("23倍", 64, True, GREEN), ("vs", 30, True, SUB),
                 ("2.2倍", 64, True, GREEN),
                 ("同じ質問でも、モードで", 23, False, INK),
                 ("約10倍違う", 23, True, INK)],
         caption="左がNeon高、右がヘリウム標準。倍率がその場で見える"),
    dict(left=(NEON, 6.0, 27.0), right=(HELIUM, 27.0, 40.0), dur=7.0, fps=20,
         center=[("考え中…", 44, True, GREEN),
                 ("計算中は豆電球が", 23, False, INK),
                 ("ビリビリ発光する", 23, False, INK),
                 ("重いモードほど、", 23, False, SUB),
                 ("考え中が長く続く", 23, False, SUB)],
         caption="両方で同じ質問を送信。考え中の様子を並べて見る"),
    dict(left=(NEON, 40.0, 54.0), right=(HELIUM, 41.0, 41.0), dur=6.0, fps=20,
         center=[("約4.9 → 6.9 Wh", 36, True, GREEN),
                 ("考えている間も", 23, False, INK),
                 ("消費は積み上がる", 23, False, INK),
                 ("右はもう確定済み", 23, True, INK),
                 ("約0.81 Wh", 30, True, GREEN)],
         caption="Neon高は回答が長くなるほど推定が増えていく"),
    dict(left=(NEON, 55.5, 55.5), right=(HELIUM, 41.0, 41.0), dur=5.0, fps=4,
         center=[("約6.9 Wh", 48, True, GREEN), ("vs", 28, True, SUB),
                 ("約0.81 Wh", 48, True, GREEN),
                 ("約8.5倍の差", 30, True, INK)],
         caption="この質問の推定。モードの選び方でここまで変わる"),
    dict(left=(NEON, 60.0, 60.0), right=(HELIUM, 44.0, 44.0), dur=5.0, fps=4,
         center=[("今日の合計も", 30, True, INK),
                 ("換算で見える", 30, True, INK),
                 ("スマホ充電およそ4回分", 22, False, SUB),
                 ("電気代 約1.8円", 22, False, SUB)],
         caption="パネルで今日の合計と身近な換算を確認できる"),
    dict(left=(HELIUM, 1.0, 1.0), right=(HELIUM, 17.0, 17.0), dur=4.0, fps=4,
         center=[("重いモードの", 32, True, INK),
                 ("瞬間に見えるから", 32, True, INK),
                 ("軽いモードへ", 32, True, GREEN),
                 ("戻せる", 32, True, GREEN)],
         caption="Gemini電力メーター：使うその場で可視化する"),
]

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
                    "-vf", vf, str(d / "%04d.png")], check=True)
    frames = sorted(d.glob("*.png"))
    # フレーム数を n にそろえる（不足は最後を複製、余分は切る）
    while len(frames) < n:
        frames.append(frames[-1])
    return frames[:n]

def phone(frame_path):
    im = Image.open(frame_path).convert("RGB")
    im = im.crop((0, 112, im.width, 1452))  # ステータス/URL/ツールバーを切る
    ph = 528
    pw = int(im.width * ph / im.height)
    im = im.resize((pw, ph), Image.LANCZOS)
    mask = Image.new("L", (pw, ph), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, pw, ph], radius=34, fill=255)
    return im, mask, pw, ph

def draw_phone(img, d, frame_path, cx, label, filled):
    ph_im, mask, pw, ph = phone(frame_path)
    x, y = cx - pw // 2, 84
    # ラベルピル
    tw = d.textlength(label, font=F(24, True))
    lx0, lx1 = cx - tw / 2 - 26, cx + tw / 2 + 26
    if filled:
        d.rounded_rectangle([lx0, 22, lx1, 68], radius=23, fill=GREEN)
        d.text((cx, 45), label, font=F(24, True), fill=WHITE, anchor="mm")
    else:
        d.rounded_rectangle([lx0, 22, lx1, 68], radius=23, fill=SOFT,
                            outline=GREEN, width=2)
        d.text((cx, 45), label, font=F(24, True), fill=GREEN, anchor="mm")
    d.rounded_rectangle([x - 6, y - 6, x + pw + 6, y + ph + 6], radius=40,
                        fill=(18, 24, 20))
    img.paste(ph_im, (x, y), mask)

def compose(left_path, right_path, scene):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    draw_phone(img, d, left_path, 215, "Neon 高", True)
    draw_phone(img, d, right_path, 945, "ヘリウム 標準", False)
    # 中央の比較テキスト（縦中央そろえ）
    lines = scene["center"]
    heights = [int(size * 1.45) for _, size, _, _ in lines]
    y = (STAGE - sum(heights)) // 2 + 20
    for (text, size, bold, color), lh in zip(lines, heights):
        d.text((580, y + lh // 2), text, font=F(size, bold), fill=color, anchor="mm")
        y += lh
    # キャプション帯
    d.rectangle([0, STAGE, W, H], fill=BAND)
    d.ellipse([36, STAGE + 34, 48, STAGE + 46], fill=MID)
    d.text((64, STAGE + 40), scene["caption"], font=F(26, True), fill=WHITE, anchor="lm")
    d.text((W - 36, STAGE + 40), "Gemini電力メーター", font=F(19),
           fill=(170, 200, 180), anchor="rm")
    return img

def main():
    if TMP.exists():
        shutil.rmtree(TMP)
    TMP.mkdir(parents=True)
    out = TMP / "out"; out.mkdir()
    entries = []  # (path, duration)
    n = 0
    for i, scene in enumerate(SCENES):
        lf = extract(f"s{i}L", *scene["left"], scene["dur"], scene["fps"])
        rf = extract(f"s{i}R", *scene["right"], scene["dur"], scene["fps"])
        for lp, rp in zip(lf, rf):
            img = compose(lp, rp, scene)
            p = out / f"{n:04d}.png"
            img.save(p)
            entries.append((p, 1.0 / scene["fps"]))
            n += 1
        print(i, len(lf), "frames @", scene["fps"], "fps")
    total = sum(dur for _, dur in entries)
    print("total", n, "frames =", round(total, 1), "s")
    lst = TMP / "list.txt"
    with open(lst, "w") as f:
        for p, dur in entries:
            f.write(f"file '{p}'\nduration {dur:.4f}\n")
        f.write(f"file '{entries[-1][0]}'\n")
    pal = TMP / "pal.png"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0",
                    "-i", str(lst),
                    "-vf", "palettegen=max_colors=224:stats_mode=diff", str(pal)], check=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0",
                    "-i", str(lst), "-i", str(pal),
                    "-lavfi", "paletteuse=dither=bayer:bayer_scale=3",
                    "-vsync", "vfr", str(ROOT / "demo.gif")], check=True)
    print("wrote", ROOT / "demo.gif", (ROOT / "demo.gif").stat().st_size)

if __name__ == "__main__":
    main()
