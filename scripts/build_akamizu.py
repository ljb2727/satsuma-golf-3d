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
# Same bounds at z18. Retain z17 for the tree sampling grid.
left = 2*200 - 256
top = 2*780 - 6*256
photo = mosaic('seamlessphoto',226461,105662,13,'jpg')[top:top+3200,left:left+3000]
assert photo.shape == (3200,3000,3)
Image.fromarray(photo).save(tex/'aerial.jpg',quality=96,subsampling=0,optimize=True)
Image.fromarray(mosaic('std',56615,26414,5,'png')[390:1190,100:850]).save(tex/'topo.jpg',quality=95)
r,g,b=mosaic('dem_png',14153,6603,2,'png').astype(float).transpose(2,0,1)
dem=(r*65536+g*256+b)*.01
assert dem.max()<2000
x,y=np.meshgrid(np.linspace(200,1700,601),np.linspace(780,2380,641))
h=cv2.remap(dem,((x+1536)/8-.5).astype('f'),((y+1024)/8-.5).astype('f'),cv2.INTER_LINEAR)
h.astype('<f4').tofile(data/'heightmap.bin')
e=cv2.resize(h,(1500,1600),interpolation=cv2.INTER_CUBIC)
rgb=cv2.applyColorMap(np.uint8(40+155*(e-e.min())/np.ptp(e)),cv2.COLORMAP_TURBO)
rgb[e%5<.18]//=2
cv2.imwrite(str(tex/'elevation.jpg'),rgb)
def lat(y):return math.degrees(math.atan(math.sinh(math.pi*(1-2*(52828+(780+y)/256)/131072))))
def lon(x):return 360*(113230+(200+x)/256)/131072-180
scale=40075016.686*math.cos(math.radians(lat(800)))/33554432
meta=dict(name='Akamizu Golf Resort',subtitle='Aso',centerLat=lat(800),centerLon=lon(750),clubhouseLat=lat(882),clubhouseLon=lon(750),minLat=lat(1600),maxLat=lat(0),minLon=lon(0),maxLon=lon(1500),widthMeters=1500*scale,depthMeters=1600*scale,gridWidth=601,gridHeight=641,minElev=h.min(),maxElev=h.max())
(data/'terrain_meta.json').write_text(json.dumps(meta,indent=2))
print(meta)
# Use the same north-up paths as the viewer to exclude fields and buildings.
import re
routes=(Path('src/data/akamizu.ts')).read_text(encoding='utf8')
paths=[np.array(json.loads(raw),np.int32) for raw in re.findall(r'\[\[\d+.*?\]\]',routes)]
assert len(paths)==18
from akamizu_features import GREENS, PONDS, bunkers, raster
shape=photo.shape[:2]
greens=raster(shape,GREENS)
for hole,path in enumerate(paths,1):
 assert cv2.pointPolygonTest(np.array(GREENS[hole-1],'i'),tuple(map(float,path[-1])),True)>4,hole
water=raster(shape,[shore for shore,_ in PONDS])
for _,islands in PONDS:
 if islands:water[raster(shape,islands)>0]=0
sand=bunkers(photo)
corridor=np.zeros(shape,np.uint8)
for path in paths:
 cv2.polylines(corridor,[path*2],False,255,172)
R,G,B=photo.astype('int16').transpose(2,0,1)
turf=(R>158)&(G>150)&(B<R-10)&(corridor>0)
mask=np.zeros((*shape,4),np.uint8)
mask[turf,3]=168
mask[turf,0]=np.clip((G[turf]-172)*5,0,235).astype(np.uint8)
mask[sand>0]=[0,0,255,168]
mask[greens>0]=[0,255,0,168]
mask[water>0]=0
# Remove isolated flecks that survive the blur but are smaller than a bunker.
mask=cv2.GaussianBlur(mask,(9,9),1.65)
_,labels,stats,_=cv2.connectedComponentsWithStats((mask[:,:,2]>127).astype('uint8'))
small=stats[:,cv2.CC_STAT_AREA]<90
small[0]=False
flecks=cv2.dilate(small[labels].astype('uint8'),np.ones((7,7),'uint8'))
mask[flecks>0,2]=0
Image.fromarray(mask).save(tex/'splat_mask.png')
# Preserve the existing tree sample grid, excluding crowns near mapped features.
clear=cv2.dilate(greens | sand | water,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(27,27)))
R,G,B=a.transpose(2,0,1)
z,x=np.where((cv2.blur(G,(9,9))<84)&(clear[::2,::2]==0)&(G>R)&(G>B))
rng=np.random.default_rng(23)
idx=rng.choice(len(z),3000,replace=False)
trees=np.column_stack(((x[idx]-750)*scale,np.zeros(len(idx)),(z[idx]-800)*scale,rng.uniform(.8,1.3,len(idx)),rng.integers(2,size=len(idx))))
# Landmark trees near the corner on 4, the aiming pine on 8 and inside 18.
for x0,y0,kind in [(284,1210,1),(289,1216,1),(295,1218,1),(302,1220,1),(308,1224,1),
                   (378,1394,0),(1026,785,0)]:
 trees=np.vstack([trees,[(x0-750)*scale,0,(y0-800)*scale,1.15,kind]])
trees.astype('<f4').tofile(data/'trees.bin')
for path in [Path('public/textures/aerial.jpg'),tex/'aerial.jpg']:
 im=Image.open(path)
 im.thumbnail((800,800))
 im.save(path.parent/'cover.webp',quality=86)
