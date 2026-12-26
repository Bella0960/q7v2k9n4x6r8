"""Synthetic artwork for local gallery QA only. Not distributed to users."""
from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
import random, math
OUT=Path(__file__).parent
S=2.4
def make(name,w,h,palette,idx):
    bg,ink,light=palette
    im=Image.new('RGB',(round(w*S),round(h*S)),bg)
    d=ImageDraw.Draw(im)
    def xy(t):return tuple(round(x*S) for x in t)
    def rect(t,fill,r=0,outline=None,width=1):
        d.rounded_rectangle(xy(t),radius=round(r*S),fill=fill,outline=outline,width=max(1,round(width*S)))
    def ellipse(t,fill,outline=None,width=1):d.ellipse(xy(t),fill=fill,outline=outline,width=max(1,round(width*S)))
    def line(points,fill,width=1):d.line([xy(p) for p in points],fill=fill,width=max(1,round(width*S)),joint='curve')
    def txt(x,y,t,size,color=ink,serif=False,bold=False):
        family='DejaVuSerif' if serif else 'DejaVuSans'
        font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/'+family+('-Bold' if bold else '')+'.ttf',round(size*S))
        d.text(xy((x,y)),t,font=font,fill=color)
    for y in range(im.height):
        a=y/im.height;c=tuple(round(v*(.97+.03*a)+13*(1-a)) for v in bg);c=tuple(min(255,v) for v in c);d.line((0,y,im.width,y),fill=c)
    random.seed(2026+idx)
    if idx==0:
        for _ in range(38):
            x=random.randrange(5,w-5);y=random.randrange(5,h-5);r=random.randrange(2,6)
            line([(x-r,y),(x+r,y)],'#FFFFFF');line([(x,y-r),(x,y+r)],'#FFFFFF')
        txt(16,22,'P E T I T E   S T A R S',10,ink,bold=True)
        txt(12,46,'10:00',52,ink,bold=True)
        txt(18,108,'A day full of little joys',10)
        rect((15,143,205,274),light,18)
        # Two original rabbits and small decoration.
        for cx,cy,z in [(76,208,1),(144,222,.67)]:
            ellipse((cx-27*z,cy-15*z,cx+27*z,cy+31*z),'#FFF9F7',ink,.75)
            for ex in [-13,13]:ellipse((cx+ex*z-6*z,cy-39*z,cx+ex*z+6*z,cy-7*z),'#FFF9F7',ink,.75)
            for ex in [-8,8]:ellipse((cx+ex*z-1.6*z,cy+3*z,cx+ex*z+1.6*z,cy+6*z),ink)
            ellipse((cx-2*z,cy+9*z,cx+2*z,cy+11*z),ink)
        txt(18,298,'soft moments',20,ink,serif=True)
        txt(20,330,'original study / 01',8)
        rect((16,352,204,374),'#FFF8FA',11);txt(28,358,'MARCH   •   SUN  21',10)
    elif idx==1:
        for _ in range(100):
            x=random.randrange(4,w-4);y=random.randrange(4,h-4);r=random.choice([.7,1.1,1.5])
            ellipse((x-r,y-r,x+r,y+r),'#CFD2ED')
        txt(17,18,'L U N A   /   0 2',9,light)
        txt(19,44,'moon note',25,light,serif=True)
        ellipse((55,98,165,208),'#F9EDD1')
        ellipse((86,83,176,173),bg)
        for i in range(3):ellipse((24+i*8,80+i*3,196-i*8,235-i*3),None,'#A1ACC9',.5)
        txt(20,232,'A letter from the night',11,light)
        txt(20,258,'10:00',25,light,serif=True)
    elif idx==2:
        rect((14,15,w-14,h-15),'#F7F0E5',6, '#CDBFA8',.7)
        txt(25,26,'PAPER ROOM',9,ink,bold=True)
        txt(25,49,'Notes',37,ink,serif=True)
        txt(25,98,'from a quiet morning',10,ink)
        for i in range(3):
            line([(30,135+i*13),(w-30,135+i*13)],'#DBCCB7',.55)
        # Botanical line-study.
        line([(130,228),(137,190),(156,160)],ink,.9)
        for x,y in [(139,183),(145,174),(153,163),(135,199)]:ellipse((x-12,y-7,x+3,y+4),'#C8C5A7',ink,.35)
        for x,y in [(139,186),(146,177),(154,165)]:ellipse((x,y-8,x+13,y+2),'#D6D0B3',ink,.35)
        txt(25,230,'21 / 03',11,ink,serif=True)
    else:
        txt(18,19,'G R E E N   G A R D E N',10,ink,bold=True)
        txt(18,49,'slow days',30,ink,serif=True)
        txt(19,90,'breathe in, breathe out',10,ink)
        rect((16,126,204,260),light,15)
        for offset in [-39,0,38]:
            cx=w/2+offset;cy=210
            line([(cx,cy+30),(cx-2,cy-22)],ink,1.1)
            for j in range(4):
                y=cy-20+j*11
                ellipse((cx-14,y-6,cx+1,y+2),'#A0BC9F',ink,.35);ellipse((cx,y-2,cx+12,y+6),'#B1C9AA',ink,.35)
        txt(18,279,'10:00',35,ink,serif=True)
        txt(19,330,'original study / 04',9,ink)
    im.save(OUT/(name+'.png'),optimize=True)
make('petite-stars',220,396,((251,229,237),'#AF718C','#FFF5F8'),0)
make('moon-note',220,300,((42,52,79),'#C8C4EF','#FFF5D8'),1)
make('paper-letter',220,270,((234,224,207),'#756651','#F9F2E8'),2)
make('green-garden',220,363,((206,224,211),'#53745E','#EDF4E9'),3)
