# Ikonica: papir sa slovom D, donja polovina izoštrena svjetlom skenera. /usr/bin/python3 scripts/icon.py
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
import subprocess, os, shutil
S=1024; F="/System/Library/Fonts/Supplemental/Arial Black.ttf"
im=Image.new("RGBA",(S,S),(0,0,0,0)); m=Image.new("L",(S,S),0); ImageDraw.Draw(m).rounded_rectangle((100,100,924,924),185,fill=255)
bg=Image.new("RGB",(S,S)); d=ImageDraw.Draw(bg)
for y in range(S):
    t=y/S; d.line((0,y,S,y),fill=(int(44-24*t),int(44-24*t),int(46-26*t)))
f=ImageFont.truetype(F,560); t=Image.new("L",(S,S),0); dt=ImageDraw.Draw(t); b=dt.textbbox((0,0),"D",font=f); dt.text(((S-b[2]-b[0])/2,(S-b[3]-b[1])/2-4),"D",font=f,fill=255)
cut=560
blur=t.filter(ImageFilter.GaussianBlur(17)).point(lambda v:int(v*.5)); top=Image.new("L",(S,S),0); top.paste(blur.crop((0,cut,S,S)),(0,cut)); sharp=Image.new("L",(S,S),0); sharp.paste(t.crop((0,0,S,cut)),(0,0))
glow=Image.new("L",(S,S),0); ImageDraw.Draw(glow).rectangle((60,cut-10,964,cut+10),fill=255); glow=glow.filter(ImageFilter.GaussianBlur(48)).point(lambda v:min(255,int(v*2.1)))
bg.paste((255,140,0),(0,0),glow.point(lambda v:int(v*.62))); bg.paste((255,255,255),(0,0),ImageChops.lighter(top,sharp)); ImageDraw.Draw(bg).rectangle((100,cut-8,924,cut+8),fill=(255,179,71))
sh=Image.new("RGBA",(S,S),(0,0,0,0)); sh.putalpha(m.filter(ImageFilter.GaussianBlur(14)).point(lambda v:int(v*.35))); im.alpha_composite(sh,(0,8)); bg=bg.convert("RGBA"); bg.putalpha(m); im.alpha_composite(bg)
im.save("build/icon.png"); im.crop((84,84,940,940)).resize((256,256),Image.LANCZOS).save("build/icon.ico",sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
im.save("build/icon.icns")
