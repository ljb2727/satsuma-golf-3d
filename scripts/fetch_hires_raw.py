import math
import os
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import numpy as np
from PIL import Image

BASE_DIR = r"f:\3d_course"
RAW_DIR = os.path.join(BASE_DIR, "data", "hires")
os.makedirs(RAW_DIR, exist_ok=True)

HEADERS = {"User-Agent": "SatsumaGolf3DSimulator/2.0"}

# Exact center-aligned z=17 tile grid:
# Origin (0,0) = tile (113062.0, 53238.0) at z=17 (same as 56531.0, 26619.0 at z=16!)
Z_IMG = 17
TX_MIN, TX_MAX = 113058, 113065  # 8 tiles -> 2048 px (x: -1037.4m .. +1037.4m)
TY_MIN, TY_MAX = 53235, 53240    # 6 tiles -> 1536 px (z: -778.1m .. +778.1m)


def tile_to_latlon(x, y, z):
    n = 2.0 ** z
    lon = x / n * 360.0 - 180.0
    lat_rad = math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / n)))
    return math.degrees(lat_rad), lon


def fetch_tile(args):
    url, ix, iy = args
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=20) as r:
        img = Image.open(BytesIO(r.read())).convert("RGB")
    return ix, iy, img


nx = TX_MAX - TX_MIN + 1
ny = TY_MAX - TY_MIN + 1
max_lat, min_lon = tile_to_latlon(TX_MIN, TY_MIN, Z_IMG)
min_lat, max_lon = tile_to_latlon(TX_MAX + 1, TY_MAX + 1, Z_IMG)
center_lat = (min_lat + max_lat) * 0.5
m_per_deg_lat = 111320.0
m_per_deg_lon = 111320.0 * math.cos(math.radians(center_lat))
width_m = (max_lon - min_lon) * m_per_deg_lon
depth_m = (max_lat - min_lat) * m_per_deg_lat

print(f"HiRes BBox: lat [{min_lat:.6f}, {max_lat:.6f}], lon [{min_lon:.6f}, {max_lon:.6f}]")
print(f"Size: {width_m:.2f}m x {depth_m:.2f}m ({nx*256}x{ny*256} px)")

# 1. Fetch z=17 GSI seamlessphoto (48 tiles in parallel)
tasks = []
for ix, tx in enumerate(range(TX_MIN, TX_MAX + 1)):
    for iy, ty in enumerate(range(TY_MIN, TY_MAX + 1)):
        tasks.append((f"https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{Z_IMG}/{tx}/{ty}.jpg", ix, iy))

aerial = Image.new("RGB", (nx * 256, ny * 256))
with ThreadPoolExecutor(max_workers=12) as ex:
    for ix, iy, tile in ex.map(fetch_tile, tasks):
        aerial.paste(tile, (ix * 256, iy * 256))

aerial.save(os.path.join(RAW_DIR, "aerial_z17.png"))
print("Saved aerial_z17.png")

# 2. Fetch z=17 GSI std topo map (48 tiles in parallel)
tasks_topo = []
for ix, tx in enumerate(range(TX_MIN, TX_MAX + 1)):
    for iy, ty in enumerate(range(TY_MIN, TY_MAX + 1)):
        tasks_topo.append((f"https://cyberjapandata.gsi.go.jp/xyz/std/{Z_IMG}/{tx}/{ty}.png", ix, iy))

topo = Image.new("RGB", (nx * 256, ny * 256))
with ThreadPoolExecutor(max_workers=12) as ex:
    for ix, iy, tile in ex.map(fetch_tile, tasks_topo):
        topo.paste(tile, (ix * 256, iy * 256))

topo.save(os.path.join(BASE_DIR, "public", "textures", "topo.jpg"), quality=90)
print("Saved high-res topo.jpg")

# 3. Fetch GSI DEM5A (z=15) + fallback DEM10B (z=14)
# Note: z=17 tile [113058..113065] / 4 -> z=15 [28264.5 .. 28266.5], TY [53235..53240] / 4 -> [13308.75 .. 13310.25]
def decode_gsi_dem(img):
    a = np.asarray(img, dtype=np.int32)
    x = (a[:, :, 0] << 16) + (a[:, :, 1] << 8) + a[:, :, 2]
    nodata = x == (1 << 23)
    elev = np.where(x < (1 << 23), x * 0.01, (x - (1 << 24)) * 0.01).astype(np.float32)
    elev[nodata] = np.nan
    return elev

# Build z=15 canvas covering tx15: 28264..28266 (3 tiles), ty15: 13308..13310 (3 tiles)
tx15_min, tx15_max = 28264, 28266
ty15_min, ty15_max = 13308, 13310
dem5 = np.full(((ty15_max - ty15_min + 1) * 256, (tx15_max - tx15_min + 1) * 256), np.nan, dtype=np.float32)

for ix, tx in enumerate(range(tx15_min, tx15_max + 1)):
    for iy, ty in enumerate(range(ty15_min, ty15_max + 1)):
        _, _, im = fetch_tile((f"https://cyberjapandata.gsi.go.jp/xyz/dem5a_png/15/{tx}/{ty}.png", ix, iy))
        dem5[iy * 256 : (iy + 1) * 256, ix * 256 : (ix + 1) * 256] = decode_gsi_dem(im)

# Fallback DEM10B at z=14: tx14: 14132..14133, ty14: 6654..6655 -> upsample 2x to match z=15 pixel grid!
dem10_raw = np.full((2 * 256, 2 * 256), np.nan, dtype=np.float32)
for ix, tx in enumerate([14132, 14133]):
    for iy, ty in enumerate([6654, 6655]):
        _, _, im = fetch_tile((f"https://cyberjapandata.gsi.go.jp/xyz/dem_png/14/{tx}/{ty}.png", ix, iy))
        dem10_raw[iy * 256 : (iy + 1) * 256, ix * 256 : (ix + 1) * 256] = decode_gsi_dem(im)

# Upsample dem10_raw (which covers z=15 tx 28264..28267, ty 13308..13311) to 1024x1024 and crop 768x768
dem10_up = np.asarray(
    Image.fromarray(dem10_raw, mode="F").resize((1024, 1024), resample=Image.BILINEAR),
    dtype=np.float32,
)[:768, :768]

nodata_mask = np.isnan(dem5)
print(f"DEM5A NoData pixels: {nodata_mask.sum()} / {nodata_mask.size} ({nodata_mask.mean()*100:.2f}%)")
dem_merged = np.where(nodata_mask, dem10_up, dem5)

# Crop exact window matching z=17 [113058..113066, 53235..53241]
# In z=15 tile units: x0 = 113058/4 - 28264 = 0.5 tiles (128 px), x1 = 113066/4 - 28264 = 2.5 tiles (640 px) -> 512 px!
# y0 = 53235/4 - 13308 = 0.75 tiles (192 px), y1 = 53241/4 - 13308 = 2.25 tiles (576 px) -> 384 px!
px0, px1 = int((TX_MIN / 4.0 - tx15_min) * 256), int(((TX_MAX + 1) / 4.0 - tx15_min) * 256)
py0, py1 = int((TY_MIN / 4.0 - ty15_min) * 256), int(((TY_MAX + 1) / 4.0 - ty15_min) * 256)
print(f"Exact z15 pixel crop: x[{px0}:{px1}] ({px1-px0}px), y[{py0}:{py1}] ({py1-py0}px)")

dem_crop = dem_merged[py0 : py1 + 1, px0 : px1 + 1]  # 385 x 513 exact LiDAR vertices!!
nodata_crop = nodata_mask[py0 : py1 + 1, px0 : px1 + 1]
print("Cropped LiDAR grid shape:", dem_crop.shape, "min/max:", float(dem_crop.min()), float(dem_crop.max()))
print("LiDAR NoData inside course crop:", int(nodata_crop.sum()))

np.save(os.path.join(RAW_DIR, "lidar_513x385.npy"), dem_crop)
np.save(os.path.join(RAW_DIR, "lidar_nodata.npy"), nodata_crop)

# Sample RGB at known landmarks to calibrate segmentation
arr = np.asarray(aerial, dtype=np.float32)
def sample_rgb(xm, zm, r=4):
    u = xm / width_m + 0.5
    v = zm / depth_m + 0.5
    px = int(u * arr.shape[1])
    py = int(v * arr.shape[0])
    patch = arr[max(0,py-r):py+r+1, max(0,px-r):px+r+1]
    return patch.mean(axis=(0,1)).round(1), patch.std(axis=(0,1)).round(1)

samples = {
    "Pond_H2 (-460,-160)": (-460, -160),
    "Pond_H16 (-335,145)": (-335, 145),
    "Pond_H17 (-60,180)": (-60, 180),
    "Pond_H14 (-615,20)": (-615, 20),
    "Pond_NW (-615,-260)": (-615, -260),
    "Bunker_H2 (-495,-195)": (-495, -195),
    "Bunker_H8 (-450,15)": (-450, 15),
    "Fairway_H1 (110,45)": (110, 45),
    "Fairway_H2 (-300,-120)": (-300, -120),
    "Fairway_H10 (90,260)": (90, 260),
    "Green_H2 (-565,-235)": (-565, -235),
    "Forest_N (-200,-400)": (-200, -400),
    "Forest_Mid (-250,-80)": (-250, -80),
}
for name, (xm, zm) in samples.items():
    m, s = sample_rgb(xm, zm)
    print(f"  {name:24s} -> RGB mean={m}, std={s}")
