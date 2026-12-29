"""Makes public/img/grid.webp: every piece from the front, scaled to look the same size. Needs Pillow, numpy and scipy."""
import json,sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
C,N=420,7;P=json.load(open('content/pieces.json'));P=P if isinstance(P,list) else P['pieces']
rows=-(-len(P)//N);S=Image.new('RGBA',(C*N,C*rows));f=np.clip(np.minimum(np.arange(900),899-np.arange(900))/50,0,1);F=np.minimum.outer(f,f)
for i,p in enumerate(P):
    a=np.array(Image.open(f"public/img/hd-{p['id']}.webp").convert('RGBA').crop((0,0,900,900)))
    m=nd.binary_opening(a[...,3]>225,iterations=3);l,n=nd.label(m);m=l==1+np.argmax(nd.sum(m,l,range(1,n+1)))
    y,x=np.where(m);w,h=np.ptp(x)+1,np.ptp(y)+1
    k=C*min(.66/np.sqrt(w*h),.78/max(w,h))
    al=a[...,3]*np.where(nd.binary_dilation(m,iterations=4),1,F);a[...,3]=al
    q=Image.fromarray(a).convert('RGBa');s=round(900*k);q=q.resize((s,s),Image.LANCZOS).convert('RGBA')
    cx,cy=(x.min()+x.max())/2*k,(y.min()+y.max())/2*k
    cell=Image.new('RGBA',(C,C));cell.paste(q,(round(C/2-cx),round(C/2-cy)));c=np.array(cell);t=np.clip(np.minimum(np.arange(C),C-1-np.arange(C))/70,0,1);t=t*t*(3-2*t);c[...,3]=c[...,3]*np.where(c[...,3]>225,1,np.outer(t,t));S.paste(Image.fromarray(c),(i%N*C,i//N*C))
    print(p['id'],w,h,round(w*k/C,2),round(h*k/C,2))
S.save('public/img/grid.webp',quality=88,method=6)
