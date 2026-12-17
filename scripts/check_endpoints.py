"""Check both endpoints and the first 40 m against the source orthophoto.
Brightness is a screening heuristic for forest/shadow, not a turf classifier.
Run after build_course_details.py. Inspect the labelled contact sheets too.
"""
from pathlib import Path
import cv2
import numpy as np
from PIL import Image
from build_course_details import paths_for

out = Path('data/hires')
out.mkdir(parents=True, exist_ok=True)
for aka in (True, False):
    name = 'akamizu' if aka else 'satsuma'
    root = Path('public/akamizu' if aka else 'public')
    aerial = cv2.imread(str(root / 'textures/aerial.jpg'))
    mask = np.array(Image.open(root / 'textures/splat_mask.png'))
    if aka:
        from akamizu_features import GREENS, PONDS, SAND, raster
        assert aerial.shape[:2] == mask.shape[:2]
        putting = (mask[:,:,1]>127).astype('uint8')
        sand = (mask[:,:,2]>127).astype('uint8')
        water = raster(gray_shape := mask.shape[:2], [p for p,_ in PONDS])
        for _,islands in PONDS:
            if islands:
                water[raster(gray_shape,islands)>0]=0
        assert not np.any((putting | sand) & (water>0))
        assert cv2.connectedComponents(putting)[0]-1 == len(GREENS)
        assert cv2.connectedComponents(sand)[0]-1 == len(SAND)
        for x,y in SAND:
            assert sand[2*y-12:2*y+13,2*x-12:2*x+13].any(), (x,y)
        print(len(GREENS), 'greens,',len(SAND),'bunkers,',len(PONDS),'ponds')
    # Akamizu's display grade darkens the tee approach on hole 10.
    # Run the original brightness threshold on the source used for classification.
    if aka and (out / 'akamizu/seamlessphoto-226461-105662.jpg').exists():
        from akamizu_source import source_photo
        gray = cv2.cvtColor(source_photo(), cv2.COLOR_RGB2GRAY)
    else:
        gray = cv2.cvtColor(aerial, cv2.COLOR_BGR2GRAY)
    size = np.array(gray.shape[::-1])
    scale = (1500*1.002652 if aka else 2074.88)/size[0]
    tiles = []
    for i, path in enumerate(paths_for(aka), 1):
        segments = np.linalg.norm(np.diff(path, axis=0), axis=1)
        assert min(segments) > 0
        distances = np.r_[0, np.cumsum(segments)]
        shot = np.stack([np.interp(np.arange(41), distances, axis) for axis in path.T], axis=1)
        pixels = np.rint(shot/scale + size/2).astype('i')
        values = gray[pixels[:,1],pixels[:,0]]
        assert np.percentile(values,10) > 115, (name, i, 'dark tee approach')
        pair = []
        for k in (0,-1):
            center = path[k]/scale + size/2
            mx,my = np.rint(center/size * mask.shape[1::-1]).astype('i')
            if k == -1:
                assert mask[my,mx,1]>180, (name,i,'pin outside green')
            else:
                assert mask[my,mx,2]<100 and mask[my,mx,1]<100, (name,i,'tee overlaps sand or green')
                if aka:
                    assert mask[my,mx,0] > 127, (name, i, 'missing tee pad')
            tile = cv2.getRectSubPix(aerial, (143,143),tuple(map(float, center)))
            if k == 0:
                cv2.polylines(tile,[pixels-np.rint(center).astype('i')+71],False,(0,220,255),1)
            color = (255,230,0) if k else (0,40,255)
            cv2.circle(tile,(71,71),6,color,1)
            cv2.putText(tile,str(i),(6,22),0,.6,(0,0,0),3)
            cv2.putText(tile,str(i),(6,22),0,.6,color,1)
            pair.append(tile)
        tiles.append(np.hstack(pair))
    sheet = np.vstack([np.hstack(tiles[j:j+3]) for j in range(0,18,3)])
    assert cv2.imwrite(str(out / (name+'-endpoints.jpg')),sheet,[1,96])
    print(name,len(tiles),'tees, approaches and greens checked')
