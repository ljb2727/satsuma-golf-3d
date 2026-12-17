"""Register the Akamizu traces on the same metre grid used for Satsuma."""
import cv2
import numpy as np

from simulator_masks import (
    classify_canopy, corridors, fairways, pack_splat, route_geometry,
)


def build_mask(photo, paths, greens, water, bunker_coverage):
    height, width = greens.shape
    size = (width // 2, height // 2)

    def to_pixel(x, y):
        return round(x), round(y)

    geometry = route_geometry(paths)
    zone, _ = corridors(geometry, to_pixel, size[::-1])
    # Exclude the clubhouse, parking and access road between 9 and 18.
    club = np.int32([(683, 834), (749, 826), (822, 852), (899, 922),
                     (840, 967), (739, 920), (682, 886)])
    cv2.fillPoly(zone, [club], 0)

    rgb = cv2.resize(photo, size, interpolation=cv2.INTER_AREA).astype(np.float32)
    r, g, b = rgb.transpose(2, 0, 1)
    lum = .299*r + .587*g + .114*b
    mean = cv2.GaussianBlur(lum, (5, 5), 0)
    std = np.sqrt(np.maximum(0, cv2.GaussianBlur(lum*lum, (5, 5), 0) - mean*mean))

    def trace(layer):
        return cv2.threshold(cv2.resize(layer, size, interpolation=cv2.INTER_AREA),
                             127, 255, cv2.THRESH_BINARY)[1]

    green, sand, ponds = map(trace, (greens, bunker_coverage, water))
    # Secondary greens and bunkers may lie off the main route.
    features = cv2.dilate(green | sand, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)))
    zone[features > 0] = 255
    zone[ponds > 0] = 0
    empty = np.zeros_like(zone)
    trees, valid = classify_canopy(lum, std, r, g, zone, sand, ponds, empty)
    fairway, turf, collar = fairways(geometry, to_pixel, zone, valid, lum,
                                     trees, green, sand, ponds)
    # No mapped cart paths or static tree-shadow layer for this resort.
    layers = pack_splat(fairway, green, collar, sand, zone, turf, trees, empty, empty)
    result = cv2.resize(layers, (width, height), interpolation=cv2.INTER_LINEAR)
    # Preserve the same full-resolution bunker edges used to carve surface.bin.
    result[:, :, 2] = bunker_coverage
    result[water > 0] = [0, 0, 0, 20]
    return result
