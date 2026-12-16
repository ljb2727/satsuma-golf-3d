import json
import math
import os
import cv2
import numpy as np
from PIL import Image

BASE_DIR = r"f:\3d_course"
RAW_DIR = os.path.join(BASE_DIR, "data", "hires")
PUB_TEX = os.path.join(BASE_DIR, "public", "textures")
PUB_DATA = os.path.join(BASE_DIR, "public", "data")
os.makedirs(PUB_TEX, exist_ok=True)
os.makedirs(PUB_DATA, exist_ok=True)

Z_IMG = 17
TX_MIN, TX_MAX = 113058, 113065
TY_MIN, TY_MAX = 53235, 53240
nx = TX_MAX - TX_MIN + 1
ny = TY_MAX - TY_MIN + 1


def tile_to_latlon(x, y, z):
    n = 2.0 ** z
    lon = x / n * 360.0 - 180.0
    lat_rad = math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / n)))
    return math.degrees(lat_rad), lon


max_lat, min_lon = tile_to_latlon(TX_MIN, TY_MIN, Z_IMG)
min_lat, max_lon = tile_to_latlon(TX_MAX + 1, TY_MAX + 1, Z_IMG)
center_lat = (min_lat + max_lat) * 0.5
center_lon = (min_lon + max_lon) * 0.5
width_m = (max_lon - min_lon) * 111320.0 * math.cos(math.radians(center_lat))
depth_m = (max_lat - min_lat) * 111320.0

z18_cache_path = os.path.join(RAW_DIR, "aerial_course_z18_4k.jpg")
canvas_4k = Image.open(z18_cache_path).convert("RGB")

W, H = 2048, 1536
rgb = cv2.resize(np.asarray(canvas_4k, dtype=np.uint8), (W, H), interpolation=cv2.INTER_AREA)
rgb_f = rgb.astype(np.float32)

lidar_raw = np.load(os.path.join(RAW_DIR, "lidar_513x385.npy"))
nodata_raw = np.load(os.path.join(RAW_DIR, "lidar_nodata.npy")).astype(np.uint8)


def xz_to_px(xm, zm):
    px = int(round((xm / width_m + 0.5) * W))
    py = int(round((zm / depth_m + 0.5) * H))
    return max(0, min(W - 1, px)), max(0, min(H - 1, py))


def px_to_xz(px, py):
    xm = (px / float(W) - 0.5) * width_m
    zm = (py / float(H) - 0.5) * depth_m
    return xm, zm


# -------------------------------------------------------------------------
# 1:1 EXACT COURSE GEOMETRY MEASURED FROM z=18 (0.5m/px) 50m GRID ORTHOPHOTO
# Each entry:
#   num: Hole 1..18
#   tees: list of [x, z] along stacked rectangular tee boxes (back tee first)
#   fairway: list of [x, z, half_width_m] tracing the exact curved mowing cut!
#   green: (gx, gz, rx_m, rz_m, angle_deg) matching the exact oval putting green!
# -------------------------------------------------------------------------
COURSE_GEOM = [
    {
        "num": 1,
        "tees": [[335, 22], [312, 22], [288, 22], [265, 22]],
        "fairway": [[228, 38, 17], [168, 58, 24], [102, 66, 26], [38, 54, 24], [-18, 22, 20], [-52, -4, 16]],
        "green": (-75, -24, 16, 18, -20),
    },
    {
        "num": 2,
        "tees": [[-56, -72], [-78, -72], [-102, -72], [-124, -72]],
        "fairway": [[-162, -86, 17], [-225, -108, 23], [-292, -130, 23], [-358, -144, 21], [-428, -172, 17], [-492, -202, 16]],
        "green": (-532, -218, 17, 19, 15),
    },
    {
        "num": 3,
        "tees": [[-472, -252], [-456, -245]],
        "fairway": [[-422, -212, 16], [-372, -182, 22], [-312, -162, 23], [-250, -156, 20], [-196, -153, 16]],
        "green": (-158, -150, 16, 18, 10),
    },
    {
        "num": 4,
        "tees": [[-85, -242], [-62, -242], [-38, -242], [-86, -184], [-62, -182]],
        "fairway": [[5, -238, 18], [68, -238, 24], [128, -235, 23], [172, -220, 19]],
        "green": (205, -198, 16, 17, 30),
    },
    {
        "num": 5,
        "tees": [[180, -164], [155, -162], [132, -162], [106, -162]],
        "fairway": [[65, -160, 14], [18, -158, 14], [-4, -158, 13]],
        "green": (-28, -158, 19, 15, 0),
    },
    {
        "num": 6,
        "tees": [[-45, -278], [-68, -278], [-92, -278], [-114, -278]],
        "fairway": [[-156, -268, 16], [-215, -252, 22], [-278, -242, 23], [-335, -258, 20], [-388, -278, 17]],
        "green": (-426, -290, 18, 16, -20),
    },
    {
        "num": 7,
        "tees": [[-512, -292], [-526, -280], [-542, -266]],
        "fairway": [[-592, -240, 13], [-606, -233, 13]],
        "green": (-624, -225, 18, 16, -35),
    },
    {
        "num": 8,
        "tees": [[-692, -135], [-670, -128], [-648, -122], [-626, -116]],
        "fairway": [[-582, -114, 18], [-512, -92, 25], [-440, -68, 27], [-365, -38, 27], [-290, -4, 26], [-220, 32, 23], [-168, 58, 18]],
        "green": (-132, 74, 15, 18, -28),
    },
    {
        "num": 9,
        "tees": [[-92, 148], [-72, 148], [-52, 148], [-32, 148]],
        "fairway": [[26, 145, 17], [95, 142, 23], [168, 134, 24], [238, 124, 22], [308, 122, 17]],
        "green": (356, 124, 15, 20, 10),
    },
    {
        "num": 10,
        "tees": [[378, 285], [354, 286], [330, 286]],
        "fairway": [[275, 286, 18], [205, 286, 22], [132, 286, 23], [55, 286, 22], [-18, 288, 20], [-66, 293, 16]],
        "green": (-104, 298, 18, 16, 0),
    },
    {
        "num": 11,
        "tees": [[-185, 288], [-206, 290], [-226, 292]],
        "fairway": [[-268, 300, 17], [-332, 310, 22], [-398, 322, 23], [-458, 332, 20], [-502, 339, 16]],
        "green": (-536, 344, 17, 15, 0),
    },
    {
        "num": 12,
        "tees": [[-622, 285], [-632, 268], [-642, 252]],
        "fairway": [[-668, 228, 17], [-708, 192, 22], [-746, 155, 22], [-780, 122, 17]],
        "green": (-808, 95, 16, 18, -35),
    },
    {
        "num": 13,
        "tees": [[-736, 78], [-734, 58], [-732, 38], [-730, 18]],
        "fairway": [[-714, -18, 13], [-704, -38, 13]],
        "green": (-695, -64, 15, 18, 15),
    },
    {
        "num": 14,
        "tees": [[-712, -122], [-692, -110]],
        "fairway": [[-652, -80, 16], [-592, -46, 22], [-525, -8, 24], [-472, 24, 21], [-436, 42, 17]],
        "green": (-406, 52, 15, 18, 0),
    },
    {
        "num": 15,
        "tees": [[-305, 62], [-322, 72], [-338, 82]],
        "fairway": [[-382, 108, 17], [-435, 132, 22], [-485, 145, 22], [-526, 142, 18]],
        "green": (-558, 136, 17, 16, -15),
    },
    {
        "num": 16,
        "tees": [[-660, 118], [-652, 134], [-644, 150], [-636, 165]],
        "fairway": [[-590, 218, 13], [-574, 236, 13]],
        "green": (-556, 256, 15, 18, -25),
    },
    {
        "num": 17,
        "tees": [[-505, 232], [-485, 232], [-466, 232], [-448, 232]],
        "fairway": [[-395, 232, 17], [-332, 228, 22], [-272, 222, 22], [-232, 198, 19], [-204, 172, 16]],
        "green": (-184, 152, 15, 18, 25),
    },
    {
        "num": 18,
        "tees": [[-145, 202], [-122, 206]],
        "fairway": [[-72, 218, 17], [0, 222, 22], [75, 218, 24], [152, 210, 24], [228, 198, 22], [298, 185, 18]],
        "green": (346, 180, 16, 19, 10),
    },
]

PRACTICE_GREENS = [
    (368, 72, 14, 20, 10),
]

# Build course corridor masks from full curved hole centerlines
corridor_wide = np.zeros((H, W), dtype=np.uint8)
corridor_tree_band = np.zeros((H, W), dtype=np.uint8)
for h in COURSE_GEOM:
    chain = [h["tees"][0]] + [[p[0], p[1]] for p in h["fairway"]] + [[h["green"][0], h["green"][1]]]
    p_px = [xz_to_px(p[0], p[1]) for p in chain]
    for i in range(len(p_px) - 1):
        cv2.line(corridor_wide, p_px[i], p_px[i + 1], 255, thickness=185)
        cv2.line(corridor_tree_band, p_px[i], p_px[i + 1], 255, thickness=110)

excl_zone = np.zeros((H, W), dtype=np.uint8)
cv2.circle(excl_zone, xz_to_px(452, 160), 102, 255, -1)
cv2.circle(excl_zone, xz_to_px(395, 10), 65, 255, -1)
cv2.circle(excl_zone, xz_to_px(-140, 380), 55, 255, -1)

playable_zone = cv2.bitwise_and(corridor_wide, cv2.bitwise_not(excl_zone))

R, G, B = rgb_f[:, :, 0], rgb_f[:, :, 1], rgb_f[:, :, 2]
lum = 0.299 * R + 0.587 * G + 0.114 * B
green_excess = G - 0.5 * (R + B)

lum_blur = cv2.GaussianBlur(lum, (5, 5), 0)
lum_sq_blur = cv2.GaussianBlur(lum * lum, (5, 5), 0)
local_std = np.sqrt(np.maximum(0.0, lum_sq_blur - lum_blur * lum_blur))
lum_bg = cv2.GaussianBlur(lum, (45, 45), 0)

excl_buildings = ((excl_zone > 0) & ((lum > 136.0) | (green_excess < 6.0))).astype(np.uint8) * 255
excl_buildings = cv2.morphologyEx(excl_buildings, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))

# 1. WATER HAZARDS (7 Ponds)
nodata_hi = cv2.resize(nodata_raw, (W, H), interpolation=cv2.INTER_NEAREST)
plateau_box = np.zeros((H, W), dtype=np.uint8)
cv2.rectangle(plateau_box, xz_to_px(-750, -320), xz_to_px(250, 320), 255, -1)

water_optical = (
    (local_std < 5.0) & (lum < 132.0) & (lum > 45.0) & (B >= R - 2.0) & (G - B < 10.0) & (plateau_box > 0)
).astype(np.uint8) * 255
water_seeds = cv2.bitwise_and(nodata_hi * 255, plateau_box)
cs_box = np.zeros((H, W), dtype=np.uint8)
cv2.rectangle(cs_box, xz_to_px(-445, 100), xz_to_px(-295, 205), 255, -1)
cs_water = cv2.bitwise_and(water_optical, cs_box)
water_raw = cv2.bitwise_or(water_seeds, water_optical)
water_raw = cv2.morphologyEx(water_raw, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
water_raw = cv2.morphologyEx(water_raw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))

num_w, w_labels, w_stats, _ = cv2.connectedComponentsWithStats(water_raw)
water_mask = np.zeros((H, W), dtype=np.uint8)
seed_union = cv2.dilate(cv2.bitwise_or(water_seeds, cs_water), np.ones((11, 11), np.uint8))
for i in range(1, num_w):
    if w_stats[i, cv2.CC_STAT_AREA] >= 220:
        comp = (w_labels == i).astype(np.uint8) * 255
        if cv2.countNonZero(cv2.bitwise_and(comp, seed_union)) > 25:
            water_mask = cv2.bitwise_or(water_mask, comp)

water_mask = cv2.GaussianBlur(water_mask, (9, 9), 0)
_, water_mask = cv2.threshold(water_mask, 127, 255, cv2.THRESH_BINARY)

# 2. SAND BUNKERS
bunker_cand = (
    (playable_zone > 0) & (water_mask == 0) & (lum > 176.0) & ((lum - lum_bg) > 22.0) & (green_excess < 14.0)
).astype(np.uint8) * 255
bunker_cand = cv2.morphologyEx(bunker_cand, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
bunker_cand = cv2.morphologyEx(bunker_cand, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))

num_b, b_labels, b_stats, _ = cv2.connectedComponentsWithStats(bunker_cand)
bunker_mask = np.zeros((H, W), dtype=np.uint8)
bunker_count = 0
for i in range(1, num_b):
    area = b_stats[i, cv2.CC_STAT_AREA]
    bw, bh = b_stats[i, cv2.CC_STAT_WIDTH], b_stats[i, cv2.CC_STAT_HEIGHT]
    if 20 <= area <= 1800:
        if max(bw, bh) / max(1.0, min(bw, bh)) > 4.5 and (area / float(max(1, bw * bh))) < 0.32:
            continue
        bunker_mask[b_labels == i] = 255
        bunker_count += 1

bunker_mask = cv2.GaussianBlur(bunker_mask, (5, 5), 0)
_, bunker_mask = cv2.threshold(bunker_mask, 115, 255, cv2.THRESH_BINARY)

# 3. TREE CANOPY (only real dark trees, never slightly shaded open fairway turf!)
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

# 4. EXACT PUTTING GREENS (18 Hole Greens + 2 Clubhouse Practice Greens)
green_mask = np.zeros((H, W), dtype=np.uint8)
all_greens = [h["green"] for h in COURSE_GEOM] + PRACTICE_GREENS
for (gx, gz, rx, rz, ang) in all_greens:
    px, py = xz_to_px(gx, gz)
    temp = np.zeros((H, W), dtype=np.uint8)
    cv2.ellipse(temp, (px, py), (int(round(rx)), int(round(rz))), ang, 0, 360, 255, -1)
    # Snap strictly away from adjacent sand bunkers and trees!
    bunker_buf = cv2.dilate(bunker_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    g_patch = cv2.bitwise_and(temp, cv2.bitwise_and(valid_turf, cv2.bitwise_not(bunker_buf)))
    green_mask = cv2.bitwise_or(green_mask, g_patch)

green_mask = cv2.GaussianBlur(green_mask, (5, 5), 0)
_, green_mask = cv2.threshold(green_mask, 120, 255, cv2.THRESH_BINARY)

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
collar_zone = cv2.dilate(green_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))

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

# OSM paths
osm_path = os.path.join(BASE_DIR, "data", "osm_raw.json")
cartpath_mask = np.zeros((H, W), dtype=np.uint8)
osm_paths_out, osm_streams_out = [], []
if os.path.exists(osm_path):
    with open(osm_path, "r", encoding="utf-8") as f:
        osm = json.load(f)
    nodes = {el["id"]: (el["lat"], el["lon"]) for el in osm["elements"] if el["type"] == "node"}

    def ll_to_px(lat, lon):
        lat_rad = math.radians(lat)
        n = 2.0 ** Z_IMG
        fx = (lon + 180.0) / 360.0 * n
        fy = (1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n
        return int(round(((fx - TX_MIN) / nx) * W)), int(round(((fy - TY_MIN) / ny) * H))

    for el in osm["elements"]:
        if el["type"] != "way":
            continue
        tags = el.get("tags", {})
        pts_px = [ll_to_px(*nodes[nid]) for nid in el.get("nodes", []) if nid in nodes]
        if len([(x, y) for (x, y) in pts_px if 0 <= x < W and 0 <= y < H]) < 2:
            continue
        if tags.get("highway") in ("path", "track", "footway", "service"):
            for k in range(len(pts_px) - 1):
                cv2.line(cartpath_mask, pts_px[k], pts_px[k + 1], 255, thickness=3)
            osm_paths_out.append({"id": el["id"], "type": tags["highway"], "px": pts_px})
        elif "waterway" in tags:
            osm_streams_out.append({"id": el["id"], "type": tags["waterway"], "px": pts_px})

cartpath_mask = cv2.bitwise_and(cartpath_mask, cv2.bitwise_not(water_mask))

# 7. 5m LiDAR MESH (449 x 337) + CARVED BUNKERS & PONDS
GRID_W, GRID_H = 449, 337
lidar_smooth = cv2.GaussianBlur(lidar_raw, (3, 3), 0.75)
grid = cv2.resize(lidar_smooth, (GRID_W, GRID_H), interpolation=cv2.INTER_CUBIC)
grid_hi = cv2.resize(grid, (W, H), interpolation=cv2.INTER_LINEAR)

num_p, p_labels, p_stats, p_cent = cv2.connectedComponentsWithStats(water_mask)
ponds_export = []
for i in range(1, num_p):
    area = p_stats[i, cv2.CC_STAT_AREA]
    if area < 200:
        continue
    pmask = (p_labels == i).astype(np.uint8) * 255
    ring = cv2.subtract(cv2.dilate(pmask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))), pmask)
    water_level = float(np.percentile(grid_hi[ring > 0], 25)) - 0.25

    dist_in = cv2.distanceTransform(pmask, cv2.DIST_L2, 5)
    target_bed = water_level - np.clip(dist_in / 8.0, 0.0, 1.0) * 2.2
    pmask_soft = cv2.GaussianBlur((pmask > 0).astype(np.float32), (9, 9), 0)
    grid_hi = grid_hi * (1.0 - pmask_soft) + np.minimum(grid_hi, target_bed) * pmask_soft

    contours, _ = cv2.findContours(pmask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for cnt in contours:
        if cv2.contourArea(cnt) < 180:
            continue
        approx = cv2.approxPolyDP(cnt, epsilon=2.2, closed=True)
        poly_xz = [[round(v, 2) for v in px_to_xz(float(pt[0]), float(pt[1]))] for pt in approx[:, 0, :]]
        if len(poly_xz) >= 3:
            cx, cz = px_to_xz(p_cent[i, 0], p_cent[i, 1])
            ponds_export.append({
                "id": int(i),
                "waterLevel": round(water_level, 2),
                "center": [round(cx, 1), round(cz, 1)],
                "area": int(area),
                "polygon": poly_xz,
            })

bunker_dist = cv2.distanceTransform(bunker_mask, cv2.DIST_L2, 5)
bunker_out_dist = cv2.distanceTransform(255 - bunker_mask, cv2.DIST_L2, 5)
bunker_pit = cv2.GaussianBlur(np.clip(bunker_dist / 3.8, 0.0, 1.0) * 1.35, (7, 7), 0)
bunker_lip = np.exp(-((bunker_out_dist - 1.8) ** 2) / 4.5) * (bunker_out_dist > 0) * (bunker_out_dist < 6.0) * 0.28
grid_hi = grid_hi - bunker_pit + bunker_lip

grid_final = cv2.resize(grid_hi, (GRID_W, GRID_H), interpolation=cv2.INTER_AREA).astype(np.float32)
min_elev, max_elev = float(grid_final.min()), float(grid_final.max())
grid_final.astype("<f4").tofile(os.path.join(PUB_DATA, "heightmap.bin"))

# 8. CORRIDOR-ONLY 3D TREES (~1,050 trees, strictly off all real fairways, greens, tees, bunkers!)
keep_clear = cv2.dilate(
    cv2.bitwise_or(
        cv2.bitwise_or(fairway_mask, green_mask),
        cv2.bitwise_or(cv2.bitwise_or(bunker_mask, water_mask), cv2.bitwise_or(cartpath_mask, excl_zone)),
    ),
    cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13)),
)
corridor_trees_mask = cv2.bitwise_and(
    tree_canopy,
    cv2.bitwise_and(corridor_tree_band, cv2.bitwise_and(playable_zone, cv2.bitwise_not(keep_clear))),
)

rng = np.random.default_rng(42)
trees = []
baked_tree_shadow = np.zeros((H, W), dtype=np.float32)
step = 14
for py in range(16, H - 16, step):
    for px in range(16, W - 16, step):
        jx = max(4, min(W - 5, px + int(rng.integers(-5, 6))))
        jy = max(4, min(H - 5, py + int(rng.integers(-5, 6))))
        if corridor_trees_mask[jy, jx] == 0:
            continue
        xm, zm = px_to_xz(jx, jy)
        ym = float(grid_hi[jy, jx])
        t_type = 0.0 if (rng.random() < 0.78) else 1.0
        scale = float(rng.uniform(0.88, 1.32))
        trees.append([xm, ym, zm, scale, t_type])
        cv2.circle(baked_tree_shadow, (min(W - 1, jx + 5), max(0, jy - 2)), int(round(5.5 * scale)), 1.0, -1)

baked_tree_shadow = cv2.GaussianBlur(baked_tree_shadow, (13, 13), 0)
trees_arr = np.array(trees, dtype="<f4")
trees_arr.tofile(os.path.join(PUB_DATA, "trees.bin"))

# 9. SPLAT MASK (soft natural feathered edges so Simulator HD blends seamlessly with z=18 photo!)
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

splat_rgba = np.stack([
    np.clip(fairway_s * 255, 0, 255),
    np.clip(green_s * 255, 0, 255),
    np.clip(bunker_s * 255, 0, 255),
    np.clip(alpha_ch * 255, 0, 255),
], axis=-1).astype(np.uint8)
Image.fromarray(splat_rgba, mode="RGBA").save(os.path.join(PUB_TEX, "splat_mask.png"), optimize=True)

# Export verification overlay on real z=18 photo!
vis = rgb.copy()
fw_cnt, _ = cv2.findContours((splat_rgba[:, :, 0] > 127).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
gr_cnt, _ = cv2.findContours((splat_rgba[:, :, 1] > 160).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
cv2.drawContours(vis, fw_cnt, -1, (255, 55, 55), 2)
cv2.drawContours(vis, gr_cnt, -1, (0, 255, 255), 2)
x0, x1 = int((-880 / width_m + 0.5) * W), int((480 / width_m + 0.5) * W)
y0, y1 = int((-350 / depth_m + 0.5) * H), int((410 / depth_m + 0.5) * H)
Image.fromarray(vis[y0:y1, x0:x1]).save(os.path.join(RAW_DIR, "aligned_overlay.jpg"), quality=92)
print(f"Done! {len(trees)} trees, {bunker_count} bunkers, {len(ponds_export)} ponds -> saved aligned_overlay.jpg")
