#!/usr/bin/env python3
"""iPhone導入GIFを実機画面収録から生成する。

素材:
- GitHub→ダウンロード→保存: video/56/...mp4 (44秒)
- App StoreのUserscripts画面: video/75/...mp4
個人情報区間(共有シート連絡先、iCloudファイル一覧、最近使った項目、
アプリライブラリ、設定の氏名/Wi-Fi名)は使わない。ステータスバーは
全フレームで切り落とし、代わりにDynamic Islandだけの上端帯を描く
(時刻・電池は出さない)。このiPhone内のフォルダ一覧はUserscripts以外をぼかす。

レイアウトは下の「共有ジオメトリ」定数だけで決まる。iPhoneフレーム
(チタニウム縁+黒ベゼル+側面ボタン)、画面、Dynamic Island、ポインター
座標はすべてこの定数から計算する。
"""
import subprocess, shutil
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

ROOT = Path(__file__).resolve().parent
WORK = Path.home()/".cache/safari-gif/build"  # /tmpは512MBで溢れるため
VID_GH = Path.home()/"workspace/user/media_library/video/56/56e7a3551246bb4cbcffe4ef00a602f2c189cbcb4da17729881e3b7465bcc997.mp4"
VID_APP = Path.home()/"workspace/user/media_library/video/75/75b91ee6faa7c71b7397bc215c237467c03f1188e76bc3ada47b52d427594a56.mp4"
VID_B7 = Path.home()/"workspace/user/media_library/video/b7/b77a117e73e8638b6c7e41148ec1eba8ab5736ea8b9d4a52b9a4fcea880b20c7.mp4"
SHOT = ROOT.parents[2]/"user/files/70DB3B58-6835-4504-A065-62B96D9D847F-photo-1A0ABEEE-54AB-42D2-9C1D-BDBC0DD74608.jpg"
W,H,STAGE,FPS = 1160,720,640,25
CS=100//FPS                     # 1フレームの表示時間(1/100秒単位)。25fpsで4
assert 100%FPS==0, "GIFの表示時間は1/100秒単位。FPSは100の約数(25/20/50)にする"
DIFF_LEVEL=12                   # 画素差がこれ以下は圧縮ノイズとみなす(0-255)
DIFF_PIXELS=40                  # 変化画素がこれ以下なら静止扱い(ポインター区間は対象外)
SOFT_MB,HARD_MB=15,15           # 目標容量 / 上限
# (palettegen, paletteuse) 品質の高い順。SOFT以下になった最初の設定を採用
LADDER=[("max_colors=256","dither=bayer:bayer_scale=2:diff_mode=rectangle"),
        ("max_colors=256","dither=bayer:bayer_scale=3:diff_mode=rectangle"),
        ("max_colors=224","dither=bayer:bayer_scale=3:diff_mode=rectangle")]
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

# ---------------- 共有ジオメトリ ----------------
# 元動画 720x1560 から切り出す範囲(ステータスバー+下部ツールバーを除く)
CROP=(0,100,720,1430)                      # 720x1330
CROP_W,CROP_H=CROP[2]-CROP[0],CROP[3]-CROP[1]
CW=300                                     # 画面内容の幅
CH=round(CW*CROP_H/CROP_W)                 # 554 (比率を維持し歪ませない)
STRIP=36                                   # Dynamic Island用の上端帯
SCREEN_W,SCREEN_H=CW,STRIP+CH              # 300x590
RIM,BEZEL=3,8                              # チタニウム縁, 黒ベゼル
FRAME=RIM+BEZEL
PHONE_W,PHONE_H=SCREEN_W+2*FRAME,SCREEN_H+2*FRAME   # 322x612
PX=60; PY=(STAGE-PHONE_H)//2               # 本体左上
SX,SY=PX+FRAME,PY+FRAME                    # 画面左上
CONTENT_X,CONTENT_Y=SX,SY+STRIP            # 収録内容の左上
SCREEN_R=40; PHONE_R=SCREEN_R+FRAME        # 角丸(同心)
ISL_W,ISL_H,ISL_TOP=96,26,7                # Dynamic Island(画面座標)
TEXT_X=440                                 # 右の手順テキスト開始位置
assert PY>=8 and PY+PHONE_H<=STAGE-8, "phone must fit the stage"
assert PX+PHONE_W+4<TEXT_X-16, "phone must not touch the step list"

TI_DARK=(98,97,93); TI_LIGHT=(184,182,176); TI_MID=(136,134,129)
BEZEL_C=(10,10,12)
# Dynamic Island の見え方(暗い上端帯でも島と分かるように縁とハイライトを付ける)
ISL_RIM=(92,95,104)       # 外周の薄い縁取り
ISL_HL=(58,60,68)         # 上辺の細いハイライト
CAM_RING=(44,48,62); CAM_LENS=(18,24,46); CAM_GLINT=(150,170,215)

def screen_xy(u,v):
    """収録内容上の正規化座標(u,v)をキャンバス座標へ。ポインター共通。"""
    return CONTENT_X+u*CW, CONTENT_Y+v*CH

def src_uv(x,y):
    """元動画(720x1560)のピクセル座標 -> 収録内容の正規化座標(u,v)。
    u = (x-CROP[0])/CROP_W = x/720
    v = (y-CROP[1])/CROP_H = (y-100)/1330
    キャンバス上は screen_xy(u,v) = (CONTENT_X+u*CW, CONTENT_Y+v*CH)。"""
    return (x-CROP[0])/CROP_W, (y-CROP[1])/CROP_H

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
 (VID_GH,9.2,13.4,1.5,2,"メニューから Download → ダウンロード",False),
 (VID_GH,16.9,18.9,1.0,3,"ダウンロード完了。共有から「ファイルに保存」",False),
 (VID_GH,36.8,37.45,0.7,4,"このiPhone内 → Userscriptsフォルダ",True),
 (VID_GH,38.2,39.6,1.0,4,"Userscriptsフォルダを開いて「保存」",False),
 (VID_GH,41.9,43.25,1.0,4,"保存名は gemini-meter.user.js（.js必須）",False),
 (VID_B7,2.2,4.3,1.4,5,"SafariでGemini→メニュー→Userscripts",False),
 (VID_B7,4.6,6.3,1.0,5,"「常に許可」を選ぶ",False),
 (VID_B7,6.6,8.7,1.0,5,"「このウェブサイトで常に許可」→バッジ表示",False),
 (VID_B7,10.6,13.3,1.3,5,"同意すると計測スタート（Neon高・約23倍）",False),
]

def src_p(i,t):
    """元動画の時刻 t(秒) -> 場面 i の進行度。extract() は -ss start -t (end-start) に
    setpts=PTS/speed を掛けるので、元動画 start+(end-start)*speed までが進行度0→1に対応する。
    p = (t-start)/((end-start)*speed)"""
    _,s0,e0,sp,*_=SCENES[i]
    return (t-s0)/((e0-s0)*sp)

# タップ地点: 元動画(720x1560)の実測ピクセル座標
CLOUD=src_uv(310,410)          # App Store クラウドDLアイコン
FOLDER=src_uv(167,1186)        # GitHub userscript フォルダ行
FILE=src_uv(200,930)           # gemini-meter.user.js 行
DOTS=src_uv(690,458)           # 「...」メニュー
DOWNLOAD=src_uv(272,316)       # メニュー内 Download
DIALOG=src_uv(556,886)         # ダウンロード確認「ダウンロード」
DLROW=src_uv(282,282)          # ダウンロード一覧の行
US_FOLDER=src_uv(128,476)      # このiPhone内 Userscriptsフォルダ
SAVE=src_uv(632,178)           # 「保存」
TITLE=src_uv(336,148)          # ファイル名タイトル
MENU_US=src_uv(216,814)        # Safariメニュー内 Userscripts
ALWAYS=src_uv(360,981)         # 「常に許可...」
SITE=src_uv(360,896)           # 「このウェブサイトで常に許可」
BADGE=src_uv(525,450)          # 右上バッジ
CHECK=src_uv(640,806)          # 同意チェック
AGREE=src_uv(304,988)          # 同意ボタン

# 各場面のポインター軌跡 (進行度, 横位置, 縦位置) とタップ時刻(進行度)
# 横・縦は収録内容(CROP後)に対する正規化座標。screen_xy()で変換する。
# タップは到達して静止してから押す（到達キー < タップ）。src_p() の引数は元動画の実測タップ時刻。
POINTERS=[
 ([(0,.50,.45),(.55,*CLOUD),(1,*CLOUD)],[.70]),                                      # 0 App Store: クラウドDLアイコン
 ([(0,.30,.30),(.24,*FOLDER),(1,*FOLDER)],[src_p(1,4.39)]),                           # 1 userscript フォルダ行（元4.39s → p=.300）
 ([(0,.18,.74),(.27,*FILE),(1,*FILE)],[src_p(2,7.09)]),                               # 2 gemini-meter.user.js 行（元7.09s → p=.331）
 ([(0,.88,.30),(.04,*DOTS),(.09,*DOTS),(.20,*DOWNLOAD),(.30,*DOWNLOAD),(.48,*DIALOG),(1,*DIALOG)],
  [src_p(3,9.55),src_p(3,10.70),src_p(3,12.55)]),                                     # 3 「...」(元9.55s→.056)→Download(元10.70s→.238)→ダウンロード(元12.55s→.532)
 ([(0,.70,.45),(.55,*DLROW),(1,*DLROW)],[src_p(4,18.22)]),                            # 4 ダウンロード一覧の行（元18.22s → p=.660）
 ([(0,.35,.20),(.60,*US_FOLDER),(1,*US_FOLDER)],[.78]),                               # 5 Userscriptsフォルダアイコン
 ([(0,.30,.30),(.60,*SAVE),(1,*SAVE)],[.82]),                                         # 6 「保存」
 ([(0,.80,.12),(.50,*TITLE),(1,*TITLE)],[.65]),                                       # 7 ファイル名タイトル
 ([(0,.60,.15),(.68,*MENU_US),(1,*MENU_US)],[src_p(8,4.49)]),                         # 8 メニュー内 Userscripts（元4.49s → p=.779）
 ([(0,*MENU_US),(.66,*ALWAYS),(1,*ALWAYS)],[src_p(9,5.86)]),                          # 9 「常に許可...」（元5.86s → p=.741）
 ([(0,*ALWAYS),(.50,*SITE),(.68,*SITE),(.85,*BADGE),(1,*BADGE)],[src_p(10,7.94),.90]), # 10 このウェブサイトで常に許可（元7.94s → p=.638）→バッジ
 ([(0,*BADGE),(.14,*CHECK),(.22,*CHECK),(.55,*AGREE),(1,*AGREE)],[.18,src_p(11,12.74)]), # 11 チェック(.18)→同意（元12.74s → p=.610）, speed1.3
]
CLOSE_POINTER=([(0,*AGREE),(.35,*BADGE),(1,*BADGE)],[.50,.85])                       # 締め: バッジ「軽い質問の23倍」

# 各タップの出力GIF上の時刻(秒)の目安。場面長=end-start、場面内時刻≈進行度×場面長。
# 正確な値は main() が実フレーム数から計算して表示し、WORK/tap_times.tsv に書く（コンタクトシート抽出用）。
#   場面  対象             元時刻   進行度  出力≈
#   0     cloud            -        .700    1.19
#   1     folder           4.39     .300    2.36
#   2     file             7.09     .331    4.89
#   3     dots             9.55     .056    7.13
#   3     Download         10.70    .238    7.90
#   3     dialog           12.55    .532    9.13
#   4     dlrow            18.22    .660   12.42
#   5     Userscripts      -        .780   13.61
#   6     save             -        .820   14.90
#   7     title            -        .650   16.03
#   8     menu Userscripts 4.49     .779   18.14
#   9     always           5.86     .741   19.86
#   10    site             7.94     .638   21.64
#   10    badge            -        .900   22.19
#   11    check            -        .180   22.89
#   11    agree            12.74    .610   24.05
#   締め  badge            -        .500   26.00
#   締め  badge            -        .850   26.63
TAP_OUTPUT_TIMES=[]            # main() が (場面, タップ番号, 出力秒) を詰める
RIPPLE_LEN=0.16

def pointer_at(spec,p):
    keys,taps=spec
    if p<=keys[0][0]: u,v=keys[0][1],keys[0][2]
    elif p>=keys[-1][0]: u,v=keys[-1][1],keys[-1][2]
    else:
        for (p0,u0,v0),(p1,u1,v1) in zip(keys,keys[1:]):
            if p0<=p<=p1:
                t=(p-p0)/max(1e-6,p1-p0); t=t*t*(3-2*t)  # smoothstep
                u,v=u0+(u1-u0)*t,v0+(v1-v0)*t; break
    ripple=None; ru,rv=u,v
    for tp in taps:
        dt=p-tp
        if 0<=dt<RIPPLE_LEN:
            ripple=dt/RIPPLE_LEN
            ru,rv=pointer_at((keys,[]),tp)[:2]  # 波紋はタップ地点に固定
    return u,v,ripple,ru,rv

def draw_pointer(img,spec,p):
    """ポインターは毎フレーム新しいレイヤーに1つだけ描く(残像なし)。"""
    u,v,ripple,ru,rv=pointer_at(spec,p)
    cx,cy=screen_xy(u,v)
    rx,ry=screen_xy(ru,rv)
    ov=Image.new("RGBA",(W,H),(0,0,0,0)); d=ImageDraw.Draw(ov)
    if ripple is not None:
        r=14+28*ripple; a=int(200*(1-ripple))
        d.ellipse([rx-r,ry-r,rx+r,ry+r],outline=(46,160,90,a),width=4)
    r=12 if ripple is None else 10
    d.ellipse([cx-r,cy-r,cx+r,cy+r],fill=(46,160,90,110),outline=(255,255,255,235),width=3)
    d.ellipse([cx-3,cy-3,cx+3,cy+3],fill=(255,255,255,255))
    return Image.alpha_composite(img.convert("RGBA"),ov).convert("RGB")

# ---------------- iPhoneフレーム(静的部分は1回だけ生成) ----------------
_cache={}

def phone_base():
    """背景+影+側面ボタン+チタニウム縁+黒ベゼルを描いた土台画像。"""
    if "base" in _cache: return _cache["base"]
    base=Image.new("RGBA",(W,H),BG+(255,))
    # 影
    sh=Image.new("RGBA",(W,H),(0,0,0,0))
    ImageDraw.Draw(sh).rounded_rectangle([PX+2,PY+8,PX+PHONE_W-2,PY+PHONE_H+4],
        radius=PHONE_R,fill=(20,40,28,70))
    base=Image.alpha_composite(base,sh.filter(ImageFilter.GaussianBlur(10)))
    d=ImageDraw.Draw(base)
    # 側面ボタン(本体の下に描き、縁から3pxだけ出す)
    def btn(x0,x1,y0,y1):
        d.rounded_rectangle([x0,y0,x1,y1],radius=2,fill=TI_MID,outline=TI_DARK)
    L0,L1=PX-3,PX+4
    btn(L0,L1,PY+104,PY+130)   # アクションボタン
    btn(L0,L1,PY+156,PY+202)   # 音量+
    btn(L0,L1,PY+214,PY+260)   # 音量-
    R0,R1=PX+PHONE_W-4,PX+PHONE_W+3
    btn(R0,R1,PY+172,PY+252)   # サイドボタン(電源)
    # 本体: チタニウム縁(暗→明ハイライト→中間)→黒ベゼル
    x0,y0,x1,y1=PX,PY,PX+PHONE_W-1,PY+PHONE_H-1
    d.rounded_rectangle([x0,y0,x1,y1],radius=PHONE_R,fill=TI_DARK)
    d.rounded_rectangle([x0+1,y0+1,x1-1,y1-1],radius=PHONE_R-1,fill=TI_LIGHT)
    d.rounded_rectangle([x0+2,y0+2,x1-2,y1-2],radius=PHONE_R-2,fill=TI_MID)
    d.rounded_rectangle([x0+RIM,y0+RIM,x1-RIM,y1-RIM],radius=PHONE_R-RIM,fill=BEZEL_C)
    _cache["base"]=base.convert("RGB")
    return _cache["base"]

def screen_mask():
    if "mask" not in _cache:
        m=Image.new("L",(SCREEN_W,SCREEN_H),0)
        ImageDraw.Draw(m).rounded_rectangle([0,0,SCREEN_W-1,SCREEN_H-1],radius=SCREEN_R,fill=255)
        _cache["mask"]=m
    return _cache["mask"]

def island_layer():
    """Dynamic Island(縁取り+上辺ハイライト+カメラ)を4倍で描いて縮小した RGBA。"""
    if "island" in _cache: return _cache["island"]
    S=4; pad=2
    w,h=(ISL_W+2*pad)*S,(ISL_H+2*pad)*S
    lay=Image.new("RGBA",(w,h),(0,0,0,0)); d=ImageDraw.Draw(lay)
    # 外周の薄い縁取り(1.5px相当)
    o=int(0.5*S)
    d.rounded_rectangle([o,o,w-1-o,h-1-o],radius=(ISL_H//2+pad)*S-o,fill=ISL_RIM+(255,))
    # 本体の黒ピル
    x0,y0=pad*S,pad*S; x1,y1=w-1-pad*S,h-1-pad*S
    d.rounded_rectangle([x0,y0,x1,y1],radius=ISL_H//2*S,fill=(0,0,0,255))
    # 上辺の細いハイライト(左右の丸みの内側だけ)
    r=ISL_H//2*S
    d.line([(x0+r,y0+S),(x1-r,y0+S)],fill=ISL_HL+(255,),width=S)
    # カメラ(右寄り): リング→レンズ→光の点
    cx,cy=x1-14*S,(y0+y1)/2
    d.ellipse([cx-6*S,cy-6*S,cx+6*S,cy+6*S],fill=CAM_RING+(255,))
    d.ellipse([cx-4*S,cy-4*S,cx+4*S,cy+4*S],fill=CAM_LENS+(255,))
    d.ellipse([cx-2.6*S,cy-2.6*S,cx-0.6*S,cy-0.6*S],fill=CAM_GLINT+(255,))
    lay=lay.resize((ISL_W+2*pad,ISL_H+2*pad),Image.LANCZOS)
    _cache["island"]=(lay,pad)
    return _cache["island"]

def render_screen(phone_im):
    """上端帯(内容最上部の色)+Dynamic Island+収録内容。時刻・電池は描かない。"""
    top=phone_im.crop((0,0,phone_im.width,8)).resize((1,1),Image.BOX).getpixel((0,0))
    scr=Image.new("RGB",(SCREEN_W,SCREEN_H),top)
    scr.paste(phone_im.resize((CW,CH),Image.LANCZOS),(0,STRIP))
    lay,pad=island_layer()
    ix=(SCREEN_W-ISL_W)//2
    scr.paste(lay,(ix-pad,ISL_TOP-pad),lay)
    return scr

# ---------------- 素材処理 ----------------
def blur_region(im,box,block=22):
    x0,y0,x1,y1=box; reg=im.crop(box)
    small=reg.resize((max(1,(x1-x0)//block),max(1,(y1-y0)//block)),Image.BILINEAR)
    im.paste(small.resize((x1-x0,y1-y0),Image.BILINEAR).filter(ImageFilter.GaussianBlur(8)),(x0,y0))

def extract(video,start,end,speed,blur,tag):
    d=WORK/tag; d.mkdir(parents=True,exist_ok=True)
    # 注意: -t は出力側の長さ。速度変更後の長さが (end-start) 秒になり、
    # 元動画は start+(end-start)*speed まで使われる。POINTERSはこの挙動で実測調整済みなので変えない。
    subprocess.run(["ffmpeg","-y","-loglevel","error","-ss",str(start),"-i",str(video),
        "-t",str(end-start),"-vf",f"setpts=PTS/{speed},fps={FPS}",
        "-q:v","2",str(d/"%04d.jpg")],check=True)
    frames=[]
    for p in sorted(d.glob("*.jpg")):
        im=Image.open(p).convert("RGB")  # 720x1560
        if blur:  # フォルダ一覧: Userscriptsのマス(x<240,y285-600: アイコン+ラベル+項目数)だけ鮮明に残す
            blur_region(im,(0,190,720,285))     # 上段見出し・パス
            blur_region(im,(240,285,720,1420))  # 右側の他フォルダ
            blur_region(im,(0,600,240,1420))    # 左列の下段フォルダ(ラベル y547-575 より下から)
        frames.append(im.crop(CROP))  # ステータスバー+Safariツールバー切り落とし
    return frames

def compose(phone_im,step,caption,warn=False,pointer=None,progress=0):
    img=phone_base().copy()
    img.paste(render_screen(phone_im),(SX,SY),screen_mask())
    if pointer is not None: img=draw_pointer(img,pointer,progress)
    d=ImageDraw.Draw(img)
    # steps right
    x=TEXT_X; y=54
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

# ---------------- 静止フレーム間引き + 可変ディレイGIF ----------------
def pointer_state(spec,p):
    """ポインターの見た目を決める値。前フレームと違えば「動いている」。"""
    u,v,ripple,_,_=pointer_at(spec,p)
    return (round(u,4),round(v,4),None if ripple is None else round(ripple,3))

def frame_changed(a,b):
    d=ImageChops.difference(a,b).convert("L").point(lambda x:255 if x>DIFF_LEVEL else 0)
    return d.histogram()[255]>DIFF_PIXELS

def encode_gif(src_dir,pal_opts,use_opts,dst):
    pal=WORK/"pal.png"
    subprocess.run(["ffmpeg","-y","-loglevel","error","-framerate",str(FPS),
        "-i",str(src_dir/"%04d.png"),"-vf",f"palettegen={pal_opts}",str(pal)],check=True)
    subprocess.run(["ffmpeg","-y","-loglevel","error","-framerate",str(FPS),
        "-i",str(src_dir/"%04d.png"),"-i",str(pal),
        "-lavfi",f"[0:v][1:v]paletteuse={use_opts}","-loop","0",str(dst)],check=True)

def set_gif_delays(path,delays_cs):
    """GIF構造を正しくたどり、各フレームのGCE表示時間を上書きする(LZWデータ内は触らない)。"""
    b=bytearray(path.read_bytes())
    assert b[:6] in (b"GIF87a",b"GIF89a"), "not a GIF"
    i=13
    if b[10]&0x80: i+=3*(2<<(b[10]&7))          # グローバルカラーテーブル
    gce=[]
    while True:
        t=b[i]
        if t==0x3B: break                         # trailer
        if t==0x21:                               # 拡張ブロック
            if b[i+1]==0xF9: gce.append(i+4)      # 21 F9 04 packed [delay lo] [delay hi] ...
            i+=2
            while b[i]: i+=b[i]+1
            i+=1
        elif t==0x2C:                             # 画像ディスクリプタ
            pk=b[i+9]; i+=10
            if pk&0x80: i+=3*(2<<(pk&7))          # ローカルカラーテーブル
            i+=1                                  # LZW最小コードサイズ
            while b[i]: i+=b[i]+1
            i+=1
        else: raise ValueError(f"unexpected GIF block 0x{t:02x} at {i}")
    if len(gce)!=len(delays_cs):
        raise RuntimeError(f"GCE数 {len(gce)} != 採用フレーム数 {len(delays_cs)}")
    for pos,cs in zip(gce,delays_cs): b[pos:pos+2]=int(cs).to_bytes(2,"little")
    path.write_bytes(bytes(b))

def read_gif_delays_ms(path):
    im=Image.open(path); d=[]
    for f in range(im.n_frames):
        im.seek(f); d.append(im.info.get("duration",0))
    return d

def main():
    if WORK.exists(): shutil.rmtree(WORK)
    out=WORK/"out"; out.mkdir(parents=True)
    print("geometry: phone",(PX,PY,PHONE_W,PHONE_H),"screen",(SX,SY,SCREEN_W,SCREEN_H),
          "content",(CONTENT_X,CONTENT_Y,CW,CH))
    hold=[]                 # 採用フレームごとの表示コマ数(1コマ=1/FPS秒)
    st={"last":None,"src":0,"pinned":0}
    def emit(img,pinned):
        st["src"]+=1; st["pinned"]+=pinned
        if st["last"] is None or pinned or frame_changed(img,st["last"]):
            img.save(out/f"{len(hold):04d}.png"); hold.append(1); st["last"]=img
        else:
            hold[-1]+=1     # 静止: 直前の採用フレームの表示を1コマ延ばす
    def run_scene(frames,step,cap,spec,warn=False,label=None):
        n=len(frames); prev=None
        for ti,tp in enumerate(spec[1]):           # タップの出力時刻(秒)を記録
            TAP_OUTPUT_TIMES.append((label,ti,(st["src"]+tp*max(1,n-1))/FPS))
        for k,fr in enumerate(frames):
            prog=k/max(1,n-1)                       # 進行度はフレーム数で正規化。FPSを変えても内容との対応は同じ
            ps=pointer_state(spec,prog)
            pinned=(k==0) or (ps!=prev) or (ps[2] is not None)   # 場面頭・移動中・波紋中は間引かない
            prev=ps
            emit(compose(fr,step,cap,warn=warn,pointer=spec,progress=prog),pinned)
    for i,(vid,s,e,sp,step,cap,blur) in enumerate(SCENES):
        run_scene(extract(vid,s,e,sp,blur,f"s{i}"),step,cap,POINTERS[i],warn=(i in (5,6,7)),label=i)
    # closing: freeze clean 23x badge frame (panel scroll glitch 14-18s unused)
    fr=extract(VID_B7,19.6,19.8,1.0,False,"end")[0]
    run_scene([fr]*int(1.8*FPS),5,"同意→右上にバッジ、計測スタート",CLOSE_POINTER,label="close")
    with open(WORK/"tap_times.tsv","w") as f:
        for sc,ti,t in TAP_OUTPUT_TIMES:
            print(f"  tap scene {sc} #{ti}: {t:.2f}s"); f.write(f"{sc}\t{ti}\t{t:.3f}\n")

    assert sum(hold)==st["src"]
    delays=[h*CS for h in hold]
    print(f"src frames {st['src']} ({st['src']/FPS:.2f}s @ {FPS}fps), kept {len(hold)}, "
          f"pinned {st['pinned']}, longest hold {max(delays)/100:.2f}s")

    chosen=None; tried=[]
    for j,(po,uo) in enumerate(LADDER):
        tmp=WORK/f"try{j}.gif"
        encode_gif(out,po,uo,tmp)
        set_gif_delays(tmp,delays)
        mb=tmp.stat().st_size/1e6; tried.append((mb,j,tmp))
        print(f"  [{j}] {po} {uo} -> {mb:.2f} MB")
        if mb<=SOFT_MB: chosen=(mb,j,tmp); break
    if chosen is None:
        ok=[t for t in tried if t[0]<=HARD_MB]
        if not ok: raise SystemExit(f"ERROR: 全設定で {HARD_MB}MB 超過: {[round(t[0],2) for t in tried]}")
        chosen=min(ok,key=lambda t:t[1])          # 上限内で最も高品質
    mb,j,tmp=chosen
    dst=ROOT/"install-safari.gif"; shutil.copyfile(tmp,dst)

    got=read_gif_delays_ms(dst)                    # 書き込んだ表示時間を読み戻して検証
    if got!=[d*10 for d in delays]:
        bad=next(k for k,(a,b) in enumerate(zip(got,[d*10 for d in delays])) if a!=b)
        raise SystemExit(f"ERROR: delay mismatch at frame {bad}: {got[bad]}ms")
    print(f"chosen [{j}] {LADDER[j]}  size {mb:.2f} MB  frames {len(got)}  "
          f"dur {sum(got)/1000:.2f}s (expected {st['src']/FPS:.2f}s)")

if __name__=="__main__":
    main()
