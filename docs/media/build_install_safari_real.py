#!/usr/bin/env python3
"""iPhone導入GIFを実機画面収録から生成する。

素材:
- GitHub→ダウンロード→保存: video/56/...mp4 (44秒)
- App StoreのUserscripts画面: video/75/...mp4
- SafariでGemini→Userscripts許可→同意: video/b7/...mp4
個人情報区間(共有シート連絡先、iCloudファイル一覧、最近使った項目、
アプリライブラリ、設定の氏名/Wi-Fi名)は使わない。ステータスバーは
全フレームで切り落とし、代わりにDynamic Islandだけの上端帯を描く
(時刻・電池は出さない)。このiPhone内のフォルダ一覧はUserscripts以外をぼかす。

レイアウトは下の「共有ジオメトリ」定数だけで決まる。iPhoneフレーム
(チタニウム縁+黒ベゼル+側面ボタン)、画面、Dynamic Island、ポインター
座標はすべてこの定数から計算する。

場面の切り出し:
- SCENES の各場面は (動画, 元開始秒, 元終了秒, 出力秒, 手順, 字幕, ぼかし)。
- 元動画の src_start〜src_end を、出力では out_dur 秒に伸縮して使う
  (ffmpeg: -ss src_start -i video -t out_dur -vf setpts=PTS/((src_end-src_start)/out_dur),fps=FPS)。
- 同じ動画の場面は時刻が単調に進む(重ならない・逆戻りしない)。起動時に assert で確認する。

ポインター速度の統一:
- 全移動区間の平均速度を POINTER_SPEED (キャンバスpx/秒) にそろえる。
  所要時間 = 距離 / POINTER_SPEED。
- 到着はタップの ARRIVE_LEAD 秒前。移動開始 = 到着 - 所要時間。
  開始前は開始位置で静止、到着後はタップまで静止。
- 速度プロファイルは「等速 + 最後の20%で軽く減速」。位置はプロファイルの積分で求める
  (smoothstepは使わない)。ピーク速度は平均の1.2倍以内。
- 所要時間が確保できない区間(場面頭から間に合わない、前のタップ+NEXT_GAP秒から間に合わない)は
  開始位置を対象方向へ寄せて距離を縮め、速度は保ったままにする(その旨をprintする)。
- 起動時に速度表を出し、全区間が POINTER_SPEED ±15% であることを assert する。
"""
import subprocess, shutil, math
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
# (video, src_start, src_end, out_dur, step_index, caption, blur_folders)
# 元動画 src_start〜src_end を出力 out_dur 秒に伸縮する。
# 同一動画の場面は元時刻が単調増加(前の場面の src_end <= 次の src_start)。check_scenes() で assert。
SCENES=[
 (VID_APP,0.2,1.9,1.7,0,"App Storeで「Userscripts」を入れる",False),          # 0
 (VID_GH,3.4,5.4,1.8,1,"GitHubで userscript フォルダを開く",False),            # 1
 (VID_GH,5.4,8.8,2.4,2,"gemini-meter.user.js を開く",False),                   # 2
 (VID_GH,8.8,13.2,3.9,2,"メニューから Download → ダウンロード",False),         # 3
 (VID_GH,16.9,18.9,1.8,3,"ダウンロード完了。共有から「ファイルに保存」",False), # 4
 (VID_GH,36.2,37.6,1.6,4,"このiPhone内 → Userscriptsフォルダ",True),           # 5
 (VID_GH,37.6,40.2,2.0,4,"Userscriptsフォルダを開いて「保存」",False),         # 6
 (VID_GH,40.2,42.2,1.6,4,"保存名は gemini-meter.user.js（.js必須）",False),    # 7
 (VID_B7,2.2,4.7,2.4,5,"SafariでGemini→メニュー→Userscripts",False),          # 8
 (VID_B7,4.7,6.4,1.8,5,"「常に許可」を選ぶ",False),                           # 9
 (VID_B7,6.4,8.8,3.3,5,"「このウェブサイトで常に許可」→バッジ表示",False),     # 10
 (VID_B7,11.4,13.4,2.2,5,"同意すると計測スタート（Neon高・約23倍）",False),    # 11
]
WARN_SCENES=(5,6,7)
# ぼかしを元時刻のこの秒以降は無効にする(タップ後にフォルダ内へ遷移したフレームは鮮明に)
BLUR_SRC_END={5:37.45}
# 締め: 同意後のきれいなバッジ画面を静止表示
CLOSE_VIDEO,CLOSE_SRC,CLOSE_DUR=VID_B7,19.6,1.8

def scene_factor(i):
    """場面 i の速度倍率 = 元動画の長さ / 出力の長さ。"""
    _,s0,e0,od,*_=SCENES[i]
    return (e0-s0)/od

def src_to_out(i,t):
    """元動画の時刻 t(秒) -> 場面 i の出力内時刻(秒)。"""
    _,s0,e0,od,*_=SCENES[i]
    return (t-s0)*od/(e0-s0)

def check_scenes():
    """同一動画で場面が重ならない・逆戻りしないことを確認する。"""
    last={}
    for i,(vid,s0,e0,od,*_) in enumerate(SCENES):
        assert s0<e0 and od>0, f"場面{i}: 範囲/出力尺が不正 {s0}-{e0} out{od}"
        if vid in last:
            pj,pe=last[vid]
            assert s0>=pe-1e-9, f"場面{i}: 元時刻 {s0} が場面{pj}の終了 {pe} より前(重なり/逆戻り)"
        last[vid]=(i,e0)
    if CLOSE_VIDEO in last:
        assert CLOSE_SRC>=last[CLOSE_VIDEO][1]-1e-9, "締めの静止フレームが逆戻りしている"
    for i in BLUR_SRC_END:
        assert SCENES[i][6], f"場面{i}: BLUR_SRC_END はぼかし場面にだけ指定する"

# タップ地点: 元動画(720x1560)の実測ピクセル座標(変更しない)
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
AGREE=src_uv(304,988)          # 同意ボタン
TARGETS=dict(CLOUD=CLOUD,FOLDER=FOLDER,FILE=FILE,DOTS=DOTS,DOWNLOAD=DOWNLOAD,DIALOG=DIALOG,
             DLROW=DLROW,US_FOLDER=US_FOLDER,SAVE=SAVE,TITLE=TITLE,MENU_US=MENU_US,
             ALWAYS=ALWAYS,SITE=SITE,BADGE=BADGE,AGREE=AGREE)

# 各場面のポインター: (開始位置uv, [(対象名, タップの元動画時刻秒), ...])
# タップ時刻は元動画の実測値。src_to_out() で場面内の出力秒に換算し、軌跡は秒単位で組み立てる。
POINTERS=[
 ((.50,.45),[("CLOUD",1.39)]),                                      # 0 クラウドDL(従来の出力1.19s相当, 倍率1.0)
 ((.30,.30),[("FOLDER",4.39)]),                                     # 1 userscript フォルダ行
 ((.18,.74),[("FILE",7.09)]),                                       # 2 gemini-meter.user.js 行
 ((.88,.30),[("DOTS",9.55),("DOWNLOAD",10.70),("DIALOG",12.55)]),   # 3 「...」→Download→ダウンロード
 ((.70,.45),[("DLROW",18.22)]),                                     # 4 ダウンロード一覧の行
 ((.35,.20),[("US_FOLDER",37.2)]),                                  # 5 Userscriptsフォルダ
 ((.30,.30),[("SAVE",39.7)]),                                       # 6 「保存」
 ((.80,.12),[("TITLE",41.2)]),                                      # 7 ファイル名タイトル
 ((.60,.15),[("MENU_US",4.49)]),                                    # 8 メニュー内 Userscripts
 (MENU_US,[("ALWAYS",5.86)]),                                       # 9 「常に許可...」
 (ALWAYS,[("SITE",7.94),("BADGE",8.65)]),                           # 10 このウェブサイトで常に許可→バッジ
 (BADGE,[("AGREE",12.74)]),                                         # 11 同意(チェックは押さない)
]
# 締め: (開始位置uv, [(対象名, 出力秒), ...]) こちらは静止画なので出力秒で直接指定
CLOSE_POINTER=(AGREE,[("BADGE",1.05),("BADGE",1.55)])
assert len(POINTERS)==len(SCENES)

# ---------------- ポインター速度統一 ----------------
POINTER_SPEED=280.0     # 目標平均速度(キャンバスpx/秒)
SPEED_TOL=0.15          # 許容誤差 ±15%
ARRIVE_LEAD=0.15        # 到着はタップのこの秒数前
NEXT_GAP=0.10           # 前のタップからこの秒数以降に次の移動を開始
MIN_MOVE_PX=1.0         # これ未満の移動は移動なし(その場でタップ)扱い
EASE_TAIL=0.20          # 最後のこの割合の時間で減速
EASE_END_RATIO=0.40     # 減速後の終端速度 / 等速部の速度
RIPPLE_SEC=0.16         # 波紋の長さ(秒)
TAP_OUTPUT_TIMES=[]     # main() が (場面, タップ番号, 出力秒, 対象名) を詰める

def _ease_peak():
    """等速部の速度(平均速度=1としたとき)。距離=1になるよう正規化。"""
    return 1.0/(1.0-EASE_TAIL*(1.0-EASE_END_RATIO)/2.0)
assert _ease_peak()<=1.2, "ピーク速度が平均の1.2倍を超える"

def ease_s(tau):
    """正規化時間 tau(0-1) -> 正規化距離(0-1)。速度プロファイルの積分。
    0〜(1-TAIL): 速度 vp で等速、(1-TAIL)〜1: vp から vp*END_RATIO へ線形に減速。"""
    tau=min(1.0,max(0.0,tau)); vp=_ease_peak(); c=1.0-EASE_TAIL
    if tau<=c: return vp*tau
    x=tau-c
    return vp*(c+x-(1.0-EASE_END_RATIO)*x*x/(2.0*EASE_TAIL))
assert abs(ease_s(1.0)-1.0)<1e-9

def _dist(a,b): return math.hypot(b[0]-a[0],b[1]-a[1])

def build_track(label,out_dur,start_uv,taps):
    """秒単位のポインター軌跡を作る。taps=[(対象名, 出力秒)]。座標はキャンバスpx。"""
    pos=screen_xy(*start_uv); init=pos
    moves=[]; tap_list=[]; prev_tap=None
    for j,(name,tt) in enumerate(taps):
        tgt=screen_xy(*TARGETS[name])
        assert 0<tt<out_dur, f"場面{label}: タップ{j}({name}) {tt:.3f}s が場面外(0-{out_dur})"
        if prev_tap is not None:
            assert tt>prev_tap, f"場面{label}: タップ{j} が前のタップより前"
        arrive=tt-ARRIVE_LEAD
        earliest=0.0 if prev_tap is None else prev_tap+NEXT_GAP
        d=_dist(pos,tgt)
        if d>=MIN_MOVE_PX:
            dur=d/POINTER_SPEED; t0=arrive-dur; a=pos
            if t0<earliest-1e-9:
                avail=arrive-earliest
                if avail<1.0/FPS:
                    raise SystemExit(f"ERROR: 場面{label} 区間{j}({name}): 移動時間が取れない "
                                     f"(到着{arrive:.3f}s, 開始可能{earliest:.3f}s)")
                nd=avail*POINTER_SPEED; r=nd/d
                a=(tgt[0]+(pos[0]-tgt[0])*r, tgt[1]+(pos[1]-tgt[1])*r)
                assert prev_tap is None, (f"場面{label} 区間{j}({name}): 2区間目以降の開始位置寄せは"
                                          f"ポインターの瞬間移動になるため不可。場面の出力尺を伸ばすこと")
                kind="場面頭"
                print(f"  [寄せ] 場面{label} 区間{j}({name}): {kind}から間に合わないため開始位置を "
                      f"{d-nd:.1f}px 対象寄りへ (距離 {d:.1f}→{nd:.1f}px"
                      + (f", 直前位置から {_dist(pos,a):.1f}px ジャンプ)" if prev_tap is not None else ")"))
                d,dur,t0=nd,avail,earliest
            moves.append(dict(j=j,name=name,t0=t0,t1=arrive,a=a,b=tgt,dist=d))
            if j==0: init=a
        assert tt+RIPPLE_SEC<=out_dur, (f"場面{label} タップ{j}({name}): 波紋が場面末で切れる "
                                        f"({tt:.2f}+{RIPPLE_SEC}>{out_dur})")
        tap_list.append(dict(j=j,name=name,t=tt,xy=tgt))
        pos=tgt; prev_tap=tt
    return dict(label=label,out_dur=out_dur,init=init,moves=moves,taps=tap_list)

def track_xy(tr,t):
    """出力秒 t のポインター位置(キャンバスpx)。開始前は静止、移動後は到着点で静止。"""
    pos=tr["init"]
    for m in tr["moves"]:
        if t<m["t0"]: return pos
        if t<m["t1"]:
            s=ease_s((t-m["t0"])/(m["t1"]-m["t0"]))
            return (m["a"][0]+(m["b"][0]-m["a"][0])*s, m["a"][1]+(m["b"][1]-m["a"][1])*s)
        pos=m["b"]
    return pos

def measure_move(tr,m,n=400):
    """実装した位置関数を細かくサンプルして平均速度・ピーク速度を測る。"""
    dt=(m["t1"]-m["t0"])/n
    pts=[track_xy(tr,m["t0"]+dt*i) for i in range(n)]+[m["b"]]
    steps=[_dist(p,q) for p,q in zip(pts,pts[1:])]
    return sum(steps)/(m["t1"]-m["t0"]), max(steps)/dt

def build_all_tracks():
    tracks=[]
    for i,(start_uv,taps) in enumerate(POINTERS):
        od=SCENES[i][3]; s0,e0=SCENES[i][1],SCENES[i][2]
        for name,ts in taps:
            assert s0<=ts<=e0, f"場面{i}: タップ元時刻 {ts} が範囲 {s0}-{e0} の外"
        tracks.append(build_track(i,od,start_uv,[(n,src_to_out(i,ts)) for n,ts in taps]))
    close=build_track("close",CLOSE_DUR,CLOSE_POINTER[0],CLOSE_POINTER[1])
    # 速度表
    print(f"pointer speed table (target {POINTER_SPEED:.0f}px/s ±{SPEED_TOL*100:.0f}%, "
          f"peak<=1.2x avg)")
    print("  場面   区間 対象        距離px  所要s  開始s  到着s  平均px/s  ピークpx/s")
    for tr in tracks+[close]:
        for m in tr["moves"]:
            avg,peak=measure_move(tr,m)
            print(f"  {str(tr['label']):6s} {m['j']:3d}  {m['name']:10s} {m['dist']:7.1f} "
                  f"{m['t1']-m['t0']:6.3f} {m['t0']:6.3f} {m['t1']:6.3f} {avg:9.1f} {peak:10.1f}")
            assert abs(avg/POINTER_SPEED-1.0)<=SPEED_TOL, \
                f"場面{tr['label']} 区間{m['j']}: 平均速度 {avg:.1f} が範囲外"
            assert peak<=1.2*avg*1.01, f"場面{tr['label']} 区間{m['j']}: ピーク {peak:.1f} が平均の1.2倍超"
    return tracks,close

def pointer_at(tr,t):
    """出力秒 t -> (x, y, 波紋進行度 or None, 波紋x, 波紋y)。波紋はタップ地点に固定。"""
    x,y=track_xy(tr,t)
    ripple=None; rx,ry=x,y
    for tp in tr["taps"]:
        dt=t-tp["t"]
        if 0<=dt<RIPPLE_SEC:
            ripple=dt/RIPPLE_SEC; rx,ry=tp["xy"]
    return x,y,ripple,rx,ry

def draw_pointer(img,tr,t):
    """ポインターは毎フレーム新しいレイヤーに1つだけ描く(残像なし)。"""
    cx,cy,ripple,rx,ry=pointer_at(tr,t)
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

def extract(video,src_start,src_end,out_dur,blur,tag,blur_src_end=None):
    """元動画 src_start〜src_end を出力 out_dur 秒に伸縮して FPS で取り出す。
    -t は出力側の長さ。setpts の倍率 (src_end-src_start)/out_dur により、
    出力 out_dur 秒がちょうど元動画 src_start〜src_end に対応する。"""
    d=WORK/tag; d.mkdir(parents=True,exist_ok=True)
    factor=(src_end-src_start)/out_dur
    subprocess.run(["ffmpeg","-y","-loglevel","error","-ss",f"{src_start:.3f}","-i",str(video),
        "-t",f"{out_dur:.3f}","-vf",f"setpts=PTS/{factor:.6f},fps={FPS}",
        "-q:v","2",str(d/"%04d.jpg")],check=True)
    frames=[]
    for k,p in enumerate(sorted(d.glob("*.jpg"))):
        im=Image.open(p).convert("RGB")  # 720x1560
        src_t=src_start+(k/FPS)*factor   # このフレームの元動画時刻
        if blur and (blur_src_end is None or src_t<blur_src_end):
            # フォルダ一覧: Userscriptsのマス(x<240,y285-600: アイコン+ラベル+項目数)だけ鮮明に残す
            blur_region(im,(0,190,720,285))     # 上段見出し・パス
            blur_region(im,(240,285,720,1420))  # 右側の他フォルダ
            blur_region(im,(0,600,240,1420))    # 左列の下段フォルダ(ラベル y547-575 より下から)
        frames.append(im.crop(CROP))  # ステータスバー+Safariツールバー切り落とし
    exp=round(out_dur*FPS)
    if abs(len(frames)-exp)>1:
        print(f"  [注意] {tag}: フレーム数 {len(frames)} (期待 {exp})")
    if not frames: raise SystemExit(f"ERROR: {tag}: フレームが取れない")
    return frames

def compose(phone_im,step,caption,warn=False,track=None,t=0.0):
    img=phone_base().copy()
    img.paste(render_screen(phone_im),(SX,SY),screen_mask())
    if track is not None: img=draw_pointer(img,track,t)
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
def pointer_state(tr,t):
    """ポインターの見た目を決める値。前フレームと違えば「動いている」。"""
    x,y,ripple,_,_=pointer_at(tr,t)
    return (round(x,1),round(y,1),None if ripple is None else round(ripple,3))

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
    check_scenes()
    tracks,close_track=build_all_tracks()     # 抽出前に速度表を出して assert(早期失敗)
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
    def run_scene(frames,step,cap,track,warn=False):
        """track は場面の出力尺(秒)で組み立て済み。フレーム k の場面内時刻は k/FPS 秒。"""
        base=st["src"]/FPS; prev=None
        for tp in track["taps"]:                  # タップの出力GIF時刻(秒)を記録
            TAP_OUTPUT_TIMES.append((track["label"],tp["j"],base+tp["t"],tp["name"]))
        for k,fr in enumerate(frames):
            t=k/FPS
            ps=pointer_state(track,t)
            pinned=(k==0) or (ps!=prev) or (ps[2] is not None)   # 場面頭・移動中・波紋中は間引かない
            prev=ps
            emit(compose(fr,step,cap,warn=warn,track=track,t=t),pinned)
    for i,(vid,s0,e0,od,step,cap,blur) in enumerate(SCENES):
        frames=extract(vid,s0,e0,od,blur,f"s{i}",BLUR_SRC_END.get(i))
        run_scene(frames,step,cap,tracks[i],warn=(i in WARN_SCENES))
    # closing: freeze clean 23x badge frame (panel scroll glitch 14-18s unused)
    fr=extract(CLOSE_VIDEO,CLOSE_SRC,CLOSE_SRC+0.2,0.2,False,"end")[0]
    run_scene([fr]*round(CLOSE_DUR*FPS),5,"同意→右上にバッジ、計測スタート",close_track)
    with open(WORK/"tap_times.tsv","w") as f:
        for sc,ti,t,name in TAP_OUTPUT_TIMES:
            print(f"  tap scene {sc} #{ti} {name}: {t:.2f}s"); f.write(f"{sc}\t{ti}\t{t:.3f}\n")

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
