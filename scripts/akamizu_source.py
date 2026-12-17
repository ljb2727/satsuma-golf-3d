from pathlib import Path

import numpy as np
from PIL import Image


def mosaic(layer, x, y, n, ext):
    cache = Path('data/hires/akamizu')
    return np.vstack([
        np.hstack([np.asarray(Image.open(cache / f'{layer}-{i}-{j}.{ext}').convert('RGB'))
                   for i in range(x, x+n)])
        for j in range(y, y+n)
    ])


def source_photo():
    # North-up z18 crop corresponding to the z17 routing coordinates.
    left, top = 2*200 - 256, 2*780 - 6*256
    photo = mosaic('seamlessphoto', 226461, 105662, 13, 'jpg')[top:top+3200, left:left+3000]
    assert photo.shape == (3200, 3000, 3)
    return photo
