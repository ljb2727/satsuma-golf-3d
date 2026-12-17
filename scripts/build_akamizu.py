from pathlib import Path
from PIL import Image
import numpy as np, cv2, math, json
cache=Path('data/hires/akamizu')
root=Path('public/akamizu')
data=root/'data'
tex=root/'textures'
for folder in [data,tex]:folder.mkdir(parents=True,exist_ok=True)
def mosaic(layer,x,y,n,ext):
 return np.vstack([np.hstack([np.asarray(Image.open(cache/f'{layer}-{i}-{j}.{ext}').convert('RGB')) for i in range(x,x+n)]) for j in range(y,y+n)])
# Local pixel origin in the GSI z17 mosaic, north up.
a=mosaic('seamlessphoto',113230,52828,10,'jpg')[780:2380,200:1700]
Image.fromarray(a).save(tex/'aerial.jpg',quality=95)
Image.fromarray(mosaic('std',56615,26414,5,'png')[390:1190,100:850]).save(tex/'topo.jpg',quality=95)
r,g,b=mosaic('dem_png',14153,6603,2,'png').astype(float).transpose(2,0,1)
dem=(r*65536+g*256+b)*.01
assert dem.max()<2000
x,y=np.meshgrid(np.linspace(200,1700,301),np.linspace(780,2380,321))
h=cv2.remap(dem,((x+1536)/8-.5).astype('f'),((y+1024)/8-.5).astype('f'),cv2.INTER_LINEAR)
h.astype('<f4').tofile(data/'heightmap.bin')
e=cv2.resize(h,(1500,1600),interpolation=cv2.INTER_CUBIC)
rgb=cv2.applyColorMap(np.uint8(40+155*(e-e.min())/np.ptp(e)),cv2.COLORMAP_TURBO)
rgb[e%5<.18]//=2
cv2.imwrite(str(tex/'elevation.jpg'),rgb)
def lat(y):return math.degrees(math.atan(math.sinh(math.pi*(1-2*(52828+(780+y)/256)/131072))))
def lon(x):return 360*(113230+(200+x)/256)/131072-180
scale=40075016.686*math.cos(math.radians(lat(800)))/33554432
meta=dict(name='Akamizu Golf Resort',subtitle='Aso',centerLat=lat(800),centerLon=lon(750),clubhouseLat=lat(882),clubhouseLon=lon(750),minLat=lat(1600),maxLat=lat(0),minLon=lon(0),maxLon=lon(1500),widthMeters=1500*scale,depthMeters=1600*scale,gridWidth=301,gridHeight=321,minElev=h.min(),maxElev=h.max())
(data/'terrain_meta.json').write_text(json.dumps(meta,indent=2))
print(meta)
# Classify the dormant grass by brightness and local colour.
R,G,B=a.astype(float).transpose(2,0,1)
turf=(R>165)&(G>158)&(B<R-12)
mask=np.zeros((*R.shape,4),np.uint8)
mask[turf]=[140,0,0,165]
mask[(R>227)&(G>218)&(B>197)]=[0,0,230,170]
mask[(G>R)&(G>148)&(B<G-14)]=[0,200,0,170]
Image.fromarray(cv2.GaussianBlur(mask,(5,5),1)).save(tex/'splat_mask.png')
z,x=np.where((cv2.blur(G,(9,9))<84)&(G>R)&(G>B))
rng=np.random.default_rng(23)
idx=rng.choice(len(z),3000,replace=False)
np.column_stack(((x[idx]-750)*scale,np.zeros(len(idx)),(z[idx]-800)*scale,rng.uniform(.8,1.3,len(idx)),rng.integers(2,size=len(idx)))).astype('<f4').tofile(data/'trees.bin')
for path in [Path('public/textures/aerial.jpg'),tex/'aerial.jpg']:
 im=Image.open(path)
 im.thumbnail((800,800))
 im.save(path.parent/'cover.webp',quality=86)
