#!/usr/bin/env python3
"""iPhone導入GIFを実機画面収録から生成する。

素材:
- GitHub→ダウンロード→保存: video/56/...mp4 (44秒)
- App StoreのUserscripts画面: video/75/...mp4
個人情報区間(共有シート連絡先、iCloudファイル一覧、最近使った項目、
アプリライブラリ、設定の氏名/Wi-Fi名)は使わない。ステータスバーは
全フレームで切り落とす。このiPhone内のフォルダ一覧はUserscripts以外をぼかす。
"""
import subprocess, shutil
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parent
WORK = Path("/tmp/safari-gif/build")
VID_GH = Path.home()/"workspace/user/media_library/video/56/56e7a3551246bb4cbcffe4ef00a602f2c189cbcb4da17729881e3b7465bcc997.mp4"
VID_APP = Path.home()/"workspace/user/media_library/video/75/75b91ee6faa7c71b7397bc215c237467c03f1188e76bc3ada47b52d427594a56.mp4"
VID_B7 = Path.home()/"workspace/user/media_library/video/b7/b77a117e73e8638b6c7e41148ec1eba8ab5736ea8b9d4a52b9a4fcea880b20c7.mp4"
SHOT = ROOT.parents[2]/"user/files/70DB3B58-6835-4504-A065-62B96D9D847F-photo-1A0ABEEE-54AB-42D2-9C1D-BDBC0DD74608.jpg"
W,H,STAGE,FPS = 1160,720,640,15
REG="/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
BOLD="/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
_fonts={}
def F(s,b=False):
    k=(s,b)
    if k not in _fonts: _fonts[k]=ImageFont.truetype(BOLD if b else REG,s)
    return _fonts[k]
BG=(243,246,244); INK=(29,42,32); SUB=(85,102,90); GREEN=(31,110,70)
GREEN_D=(24,88,56); SOFT=(227,241,230); LINE=(205,220,210); WHITE=(255,255,255)
BAND=(20,42,30); WARN_BG=(253,243,220); WARN=(146,96,16)

STEPS=[
 "1. Userscriptsアプリを入れる",
 "2. GitHubで userscript フォルダを開く",
 "3. gemini-meter.user.js を Download",
 "4. 「ファイルに保存」→ このiPhone内",
 "5. Userscriptsフォルダへ保存",
 "6. Safariで常に許可→同意→バッジ表示",
]
# (video, start, end, speed, step_index, caption, blur_folders)
SCENES=[
 (VID_APP,0.2,1.9,1.0,0,"App Storeで「Userscripts」を入れる",False),
 (VID_GH,3.4,5.6,1.5,1,"GitHubで userscript フォルダを開く",False),
 (VID_GH,5.6,8.6,1.5,2,"gemini-meter.user.js を開く",False),
 (VID_GH,9.2,13.0,1.5,2,"メニューから Download → ダウンロード",False),
 (VID_GH,16.9,18.9,1.0,3,"ダウンロード完了。共有から「ファイルに保存」",False),
 (VID_GH,36.8,39.6,1.0,4,"このiPhone内 → Userscriptsフォルダ",True),
 (VID_GH,41.9,43.25,1.0,4,"保存名は gemini-meter.user.js（.js必須）",False),
 (VID_B7,2.2,4.3,1.4,5,"SafariでGemini→メニュー→Userscripts",False),
 (VID_B7,4.6,6.3,1.0,5,"「常に許可」を選ぶ",False),
 (VID_B7,6.6,8.7,1.0,5,"「このウェブサイトで常に許可」→バッジ表示",False),
 (VID_B7,10.6,13.3,1.3,5,"同意すると計測スタート（Neon高・約23倍）",False),
]

def blur_region(im,box,block=22):
    x0,y0,x1,y1=box; reg=im.crop(box)
    small=reg.resize((max(1,(x1-x0)//block),max(1,(y1-y0)//block)),Image.BILINEAR)
    im.paste(small.resize((x1-x0,y1-y0),Image.BILINEAR).filter(ImageFilter.GaussianBlur(8)),(x0,y0))

def extract(video,start,end,speed,blur,tag):
    d=WORK/tag; d.mkdir(parents=True,exist_ok=True)
    dur=(end-start)/speed
    subprocess.run(["ffmpeg","-y","-loglevel","error","-ss",str(start),"-i",str(video),
        "-t",str(end-start),"-vf",f"setpts=PTS/{speed},fps={FPS}",
        str(d/"%04d.jpg")],check=True)
    frames=[]
    for p in sorted(d.glob("*.jpg")):
        im=Image.open(p).convert("RGB")  # 720x1560
        if blur:  # フォルダ一覧: Userscriptsのマス以外をぼかす
            blur_region(im,(0,170,720,345))
            blur_region(im,(245,470,720,1420))
            blur_region(im,(0,845,245,1420))
        im=im.crop((0,100,720,1430))  # ステータスバー+Safariツールバー切り落とし
        frames.append(im)
    return frames

def compose(phone_im,step,caption,warn=False):
    img=Image.new("RGB",(W,H),BG); d=ImageDraw.Draw(img)
    # phone left
    px,py,pw,ph=52,16,336,608
    d.rounded_rectangle([px,py,px+pw,py+ph],radius=42,fill=(24,28,26))
    inner=phone_im.resize((pw-16,ph-16),Image.LANCZOS).convert("RGBA")
    mask=Image.new("L",(pw-16,ph-16),0)
    ImageDraw.Draw(mask).rounded_rectangle([0,0,pw-17,ph-17],radius=34,fill=255)
    img.paste(inner,(px+8,py+8),mask)
    d=ImageDraw.Draw(img)
    # steps right
    x=440; y=54
    d.text((x,y),"iPhone（Safari）への入れ方",font=F(34,True),fill=INK); y+=64
    for i,s in enumerate(STEPS):
        active=(i==step)
        if active:
            d.rounded_rectangle([x-16,y-8,1120,y+52],radius=14,fill=SOFT)
        d.text((x,y),s,font=F(27,active),fill=GREEN_D if active else SUB)
        y+=62
    if warn:
        y+=14
        d.rounded_rectangle([x-16,y,1120,y+104],radius=14,fill=WARN_BG)
        d.text((x,y+14),"注意: 保存名が「gemini-meter.user」",font=F(25,True),fill=WARN)
        d.text((x,y+56),"になったら .js を付けて直す",font=F(25,True),fill=WARN)
    # caption band
    d.rectangle([0,STAGE,W,H],fill=BAND)
    d.ellipse([36,STAGE+30,48,STAGE+42],fill=(124,203,147))
    d.text((64,STAGE+40),caption,font=F(27,True),fill=WHITE,anchor="lm")
    d.text((W-36,STAGE+40),"Safariへの入れ方",font=F(19),fill=(170,200,180),anchor="rm")
    return img

def main():
    if WORK.exists(): shutil.rmtree(WORK)
    out=WORK/"out"; out.mkdir(parents=True)
    n=0
    for i,(vid,s,e,sp,step,cap,blur) in enumerate(SCENES):
        for fr in extract(vid,s,e,sp,blur,f"s{i}"):
            compose(fr,step,cap,warn=(i in (5,6))).save(out/f"{n:04d}.png"); n+=1
    # closing: freeze clean 23x badge frame (panel scroll glitch 14-18s unused)
    fr=extract(VID_B7,19.6,19.8,1.0,False,"end")[0]
    for _ in range(int(1.8*FPS)):
        compose(fr,5,"同意→右上にバッジ、計測スタート").save(out/f"{n:04d}.png"); n+=1
    print("frames",n,"dur",round(n/FPS,1))
    pal=WORK/"pal.png"
    subprocess.run(["ffmpeg","-y","-loglevel","error","-framerate",str(FPS),
        "-i",str(out/"%04d.png"),"-vf","palettegen=max_colors=224",str(pal)],check=True)
    subprocess.run(["ffmpeg","-y","-loglevel","error","-framerate",str(FPS),
        "-i",str(out/"%04d.png"),"-i",str(pal),
        "-lavfi","paletteuse=dither=bayer:bayer_scale=3",
        str(ROOT/"install-safari.gif")],check=True)
    print("size MB",round((ROOT/"install-safari.gif").stat().st_size/1e6,2))

if __name__=="__main__":
    main()
