"""Shared simulator masks. Geometry and morphology use a roughly one-metre grid."""
import math

import cv2
import numpy as np


def route_geometry(paths):
    COURSE_GEOM = []
    for num, points in enumerate(paths, 1):
        fairway = [[x, z, 15 if i in (1, len(points)-2) else 22]
                   for i, (x, z) in enumerate(points[1:-1], 1)]
        COURSE_GEOM.append(dict(num=num, tees=points[:1], fairway=fairway,
                                green=points[-1]))
    return COURSE_GEOM


def corridors(COURSE_GEOM, xz_to_px, shape):
    H, W = shape
    corridor_wide = np.zeros((H, W), dtype=np.uint8)
    corridor_tree_band = np.zeros((H, W), dtype=np.uint8)
    for h in COURSE_GEOM:
        chain = [h["tees"][0]] + [[p[0], p[1]] for p in h["fairway"]] + [[h["green"][0], h["green"][1]]]
        p_px = [xz_to_px(p[0], p[1]) for p in chain]
        for i in range(len(p_px) - 1):
            cv2.line(corridor_wide, p_px[i], p_px[i + 1], 255, thickness=120)
            cv2.line(corridor_tree_band, p_px[i], p_px[i + 1], 255, thickness=110)
    return corridor_wide, corridor_tree_band


def classify_canopy(lum, local_std, R, G, playable_zone, bunker_mask, water_mask, excl_buildings):
    tree_canopy = (
        (water_mask == 0)
        & (bunker_mask == 0)
        & (excl_buildings == 0)
        & (
            ((playable_zone > 0) & ((lum < 103.0) | ((lum < 115.0) & (local_std > 11.5))))
            | ((playable_zone == 0) & (lum < 140.0) & (G >= R - 4.0))
        )
    ).astype(np.uint8) * 255
    tree_canopy = cv2.morphologyEx(tree_canopy, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    tree_canopy = cv2.morphologyEx(tree_canopy, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (4, 4)))

    valid_turf = ((tree_canopy == 0) & (bunker_mask == 0) & (water_mask == 0)).astype(np.uint8) * 255
    return tree_canopy, valid_turf


def fairways(COURSE_GEOM, xz_to_px, playable_zone, valid_turf, lum, tree_canopy, green_mask, bunker_mask, water_mask):
    H, W = green_mask.shape
    collar_zone = cv2.dilate(green_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    bunker_mask[collar_zone > 0] = 0

    # 5. EXACT STACKED TEE PADS
    tee_mask = np.zeros((H, W), dtype=np.uint8)
    for h in COURSE_GEOM:
        for tx_m, tz_m in h["tees"]:
            tx, ty = xz_to_px(tx_m, tz_m)
            cv2.ellipse(tee_mask, (tx, ty), (8, 6), 0, 0, 360, 255, -1)
    tee_mask = cv2.bitwise_and(tee_mask, valid_turf)

    # 6. EXACT MULTI-POINT CURVED FAIRWAYS SNAPPED TO z=18 TURF
    fairway_envelope = np.zeros((H, W), dtype=np.uint8)
    for h in COURSE_GEOM:
        fpts = h["fairway"]
        if len(fpts) == 1:
            px, py = xz_to_px(fpts[0][0], fpts[0][1])
            cv2.circle(fairway_envelope, (px, py), int(fpts[0][2]), 255, -1)
        else:
            # Interpolate smoothly along curved fairway spine with variable width
            for i in range(len(fpts) - 1):
                a, b = fpts[i], fpts[i + 1]
                dist = math.hypot(b[0] - a[0], b[1] - a[1])
                steps = max(4, int(dist / 4.0))
                for k in range(steps + 1):
                    t = k / float(steps)
                    xm = a[0] + (b[0] - a[0]) * t
                    zm = a[1] + (b[1] - a[1]) * t
                    rad = int(round(a[2] + (b[2] - a[2]) * t))
                    px, py = xz_to_px(xm, zm)
                    cv2.circle(fairway_envelope, (px, py), rad, 255, -1)

    open_turf = ((playable_zone > 0) & (valid_turf > 0) & (lum > 106.0)).astype(np.uint8) * 255
    open_turf = cv2.morphologyEx(open_turf, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))

    # Snap fairway envelope to actual z=18 turf, keeping clear of bunkers, trees, water, and green collars!
    bunker_margin = cv2.dilate(bunker_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    tree_margin = cv2.dilate(tree_canopy, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))


    fairway_snapped = (
        (fairway_envelope > 0)
        & (open_turf > 0)
        & (bunker_margin == 0)
        & (tree_margin == 0)
        & (water_mask == 0)
        & (collar_zone == 0)
    ).astype(np.uint8) * 255

    fairway_snapped = cv2.morphologyEx(fairway_snapped, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19)))
    fairway_snapped = cv2.morphologyEx(fairway_snapped, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))

    num_f, f_labels, f_stats, _ = cv2.connectedComponentsWithStats(fairway_snapped)
    fairway_mask = np.zeros((H, W), dtype=np.uint8)
    for i in range(1, num_f):
        if f_stats[i, cv2.CC_STAT_AREA] >= 180:
            fairway_mask[f_labels == i] = 255

    fairway_mask = cv2.bitwise_or(fairway_mask, tee_mask)
    fairway_mask = cv2.GaussianBlur(fairway_mask, (7, 7), 0)
    _, fairway_mask = cv2.threshold(fairway_mask, 120, 255, cv2.THRESH_BINARY)
    fairway_mask = cv2.bitwise_and(
        fairway_mask,
        cv2.bitwise_not(cv2.bitwise_or(bunker_mask, cv2.bitwise_or(water_mask, green_mask))),
    )
    return fairway_mask, open_turf, collar_zone


def pack_splat(fairway_mask, green_mask, collar_zone, bunker_mask, playable_zone, open_turf, tree_canopy, baked_tree_shadow, cartpath_mask):
    fairway_s = cv2.GaussianBlur(fairway_mask.astype(np.float32) / 255.0, (9, 9), 0)
    green_val = np.where(green_mask > 0, 1.0, np.where(collar_zone > 0, 0.48, 0.0)).astype(np.float32)
    green_s = cv2.GaussianBlur(green_val, (5, 5), 0)
    bunker_s = cv2.GaussianBlur(bunker_mask.astype(np.float32) / 255.0, (5, 5), 0)

    play_soft = cv2.GaussianBlur((playable_zone > 0).astype(np.float32), (35, 35), 0)
    open_turf_s = cv2.GaussianBlur((open_turf > 0).astype(np.float32), (9, 9), 0)
    forest_in_play = cv2.GaussianBlur(((tree_canopy > 0) & (playable_zone > 0)).astype(np.float32), (9, 9), 0)

    alpha_ch = 0.08 * (1.0 - play_soft) + (
        0.28 * forest_in_play + 0.66 * open_turf_s + 0.36 * np.maximum(0.0, 1.0 - forest_in_play - open_turf_s)
    ) * play_soft
    alpha_ch = np.where(
        (open_turf_s > 0.2) & (baked_tree_shadow > 0.05),
        np.maximum(0.22, alpha_ch - baked_tree_shadow * 0.22),
        alpha_ch,
    )
    cart_s = cv2.GaussianBlur(cartpath_mask.astype(np.float32) / 255.0, (3, 3), 0)
    alpha_ch = alpha_ch * (1.0 - cart_s) + 0.96 * cart_s

    # The cart layer must never re-enable areas outside the playing corridor.
    alpha_ch[collar_zone > 0] = 0.66
    alpha_ch[playable_zone == 0] = 0.08
    splat_rgba = np.stack([
        np.clip(fairway_s * 255, 0, 255),
        np.clip(green_s * 255, 0, 255),
        np.clip(bunker_s * 255, 0, 255),
        np.clip(alpha_ch * 255, 0, 255),
    ], axis=-1).astype(np.uint8)
    splat_rgba[playable_zone == 0, :3] = 0
    return splat_rgba
