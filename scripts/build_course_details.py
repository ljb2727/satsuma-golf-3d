"""Bake simulator relief after building the two source terrain datasets.

Distances in metres. Green contours, sand depth and tree offsets are visual
estimates from the official diagrams and flyovers, not survey measurements.
"""
from pathlib import Path
import json
import re

import cv2
import numpy as np
from PIL import Image


def paths_for(aka):
    source = Path('src/data/' + ('akamizu.ts' if aka else 'holes.ts')).read_text('utf8')
    pattern = r'\[\[\d+.*?\]\]' if aka else r'waypoints: (\[\[.*?\]\])'
    paths = [np.array(json.loads(s), float) for s in re.findall(pattern, source)]
    assert len(paths) == (27 if aka else 18)
    return [(p - [750, 800]) * 1.002652 for p in paths] if aka else paths


from akamizu_features import GREENS, PONDS, smooth


def world(points):
    return (smooth(points) - [750,800]) * 1.002652


def build(aka):
    root = Path('public/akamizu' if aka else 'public')
    data = root / 'data'
    meta = json.loads((data / 'terrain_meta.json').read_text('utf8'))
    width, depth = meta['widthMeters'], meta['depthMeters']
    nx, nz = meta['gridWidth'], meta['gridHeight']
    x, z = np.meshgrid(np.linspace(-width/2, width/2, nx), np.linspace(-depth/2, depth/2, nz))
    h = np.fromfile(data / 'heightmap.bin', '<f4').reshape(nz, nx)
    mask = np.array(Image.open(root / 'textures/splat_mask.png'))
    rows, cols = mask.shape[:2]
    paths = paths_for(aka)
    # Broad approaches become level near the pin. Keep the measured centre.
    if not aka:
        for i, path in enumerate(paths, 1):
            dx, dz = path[-1] - path[-2]
            dx, dz = np.array([dx, dz]) / np.hypot(dx, dz)
            u, v = x - path[-1, 0], z - path[-1, 1]
            along, right = u*dx + v*dz, v*dx - u*dz
            r = np.hypot(along/15, right/16)
            blend = np.clip((1.45-r)/.65, 0, 1)
            blend *= blend * (3 - 2*blend)
            center = h.flat[np.argmin(u*u + v*v)]
            surface = center + .012*along
            if i in (3, 11, 12, 13, 16):
                axis = -right if i == 3 else along
                surface += (.4 if i == 16 else .27) * np.tanh(axis/3)
            h += blend * (surface - h)
    else:
        # Match the apron transition to the actual putting outline, including
        # secondary greens. Elevations remain interpolations of the GSI DEM.
        def grid_mask(points):
            layer = np.zeros_like(h, dtype='uint8')
            poly = np.rint((points/[width,depth]+.5)*[nx-1,nz-1]).astype('i')
            cv2.fillPoly(layer,[poly],1)
            return layer
        for outline in GREENS:
            inside = grid_mask(world(outline))
            level = np.median(h[inside>0])
            distance = cv2.distanceTransform(1-inside,cv2.DIST_L2,5)
            h += .88*np.clip(1-distance/3,0,1)*(level-h)
    # Sample a softened coverage map so narrow sand edges don't create spikes.
    sand = cv2.GaussianBlur(mask[:,:,2].astype('f')/255, (0,0), 1.7)
    h -= .85 * cv2.remap(sand, ((x/width+.5)*cols-.5).astype('f'),
                         ((z/depth+.5)*rows-.5).astype('f'), cv2.INTER_LINEAR)
    # A small level tee, aligned with the first shot rather than the pin.
    for path in paths:
        delta = path[1] - path[0]
        dx, dz = delta / np.linalg.norm(delta)
        u, v = x - path[0, 0], z - path[0, 1]
        along, right = u*dx + v*dz, v*dx - u*dz
        blend = np.clip(2 - np.hypot(along/7, right/5), 0, 1)
        h += blend * (h.flat[np.argmin(u*u + v*v)] - h)
    if aka:
        ponds = []
        for i,(outer,holes) in enumerate(PONDS,1):
            poly = world(outer)
            islands = [world(ring) for ring in holes]
            inside = grid_mask(poly)
            level = float(np.median(h[inside>0]))
            # Blend the banks using continuous distance to the traced shore
            # rather than a staircase of cells on the elevation grid.
            exterior = np.ones(mask.shape[:2], dtype='uint8')
            edge = np.rint((poly/[width,depth]+.5)*[cols,rows]).astype('i')
            cv2.fillPoly(exterior,[edge],0)
            distance = cv2.remap(cv2.distanceTransform(exterior,cv2.DIST_L2,5),
                                 ((x/width+.5)*cols).astype('f'), ((z/depth+.5)*rows).astype('f'),
                                 cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE) * width/cols
            blend = np.clip(1-distance/8,0,1)
            h += blend*blend*(3-2*blend)*(level-.28+np.minimum(distance,4)*.12-h)
            for island in islands:
                h[grid_mask(island)>0] = level+.45
            area = cv2.contourArea(poly.astype('f'))-sum(cv2.contourArea(q.astype('f')) for q in islands)
            ponds.append(dict(id=i, waterLevel=level, center=poly.mean(0).tolist(),
                              area=area, polygon=poly.tolist(), islands=[q.tolist() for q in islands]))
        (data / 'ponds.json').write_text(json.dumps(ponds,indent=2))
    assert np.isfinite(h).all()
    h.astype('<f4').tofile(data / 'surface.bin')


if __name__ == '__main__':
    build(False)
    build(True)
