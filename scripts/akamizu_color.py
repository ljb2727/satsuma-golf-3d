"""Export display textures from the unmodified GSI mosaic after feature extraction."""
import cv2
import numpy as np
from PIL import Image


def export_aerial(photo, mask, water, tex):
    # RGB offsets at source green-channel levels, calibrated against Satsuma.
    # The fairway median (213,208,180) maps to (151,200,139).
    levels = [0, 50, 80, 110, 150, 185, 208, 225, 255]
    offsets = [
        [0, 0, 0], [-24, 0, 9], [-29, 3, 11], [-30, 0, 10],
        [-38, -3, -6], [-53, -6, -29], [-62, -8, -41],
        [-63, -8, -41], [-63, -8, -41],
    ]
    lut = np.stack([np.interp(np.arange(256), levels, channel)
                    for channel in zip(*offsets)], axis=1).astype('f')
    result = np.empty_like(photo)
    for start in range(0, len(photo), 256):
        rows = slice(start, start + 256)
        rgb = photo[rows].astype('f')
        r, g, b = rgb.transpose(2, 0, 1)
        _, green, sand, zone = mask[rows].astype('f').transpose(2, 0, 1) / 255
        # Include cool forest shadows but preserve neutral buildings and roads.
        vegetation = np.clip((np.maximum(g-b, g-r)-2) / 15, 0, 1)
        weight = np.maximum(vegetation, np.clip(zone * 1.52, 0, 1))
        weight *= (1-sand) * (1-water[rows]/255.)
        shift = lut[photo[rows, :, 1]]
        # Putting surfaces have a brighter reference median (146,210,146).
        shift += green[..., None] * np.array([6, 19, 13], dtype='f')
        result[rows] = np.clip(rgb + weight[..., None]*shift, 0, 255).round()
    image = Image.fromarray(result)
    image.save(tex/'aerial.jpg', quality=96, subsampling=0, optimize=True)
    image.thumbnail((800, 800))
    image.save(tex/'cover.webp', quality=86)
