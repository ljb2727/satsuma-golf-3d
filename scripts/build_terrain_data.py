import math
import json
import os
import urllib.request
from io import BytesIO
import numpy as np
from PIL import Image, ImageDraw, ImageFont

# Center of Satsuma Golf & Onsen Resort (clubhouse around 31.974131, 130.538624)
# Let's first inspect OSM paths to determine the exact course footprint,
# then build a clean tile-aligned bounding box around the entire 18-hole course.

BASE_DIR = r"f:\3d_course"
DATA_DIR = os.path.join(BASE_DIR, "data")
PUBLIC_DIR = os.path.join(BASE_DIR, "public")
TEX_DIR = os.path.join(PUBLIC_DIR, "textures")
OUT_DATA_DIR = os.path.join(PUBLIC_DIR, "data")
os.makedirs(TEX_DIR, exist_ok=True)
os.makedirs(OUT_DATA_DIR, exist_ok=True)

HEADERS = {"User-Agent": "SatsumaGolf3DViewer/1.0"}


def latlon_to_tile_float(lat, lon, z):
    lat_rad = math.radians(lat)
    n = 2.0 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n
    return x, y


def tile_to_latlon(x, y, z):
    n = 2.0 ** z
    lon = x / n * 360.0 - 180.0
    lat_rad = math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / n)))
    lat = math.degrees(lat_rad)
    return lat, lon


def fetch_image(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=20) as resp:
        return Image.open(BytesIO(resp.read())).convert("RGB")


# 1. Load OSM raw data and inspect path bounds near the golf course
osm_path = os.path.join(DATA_DIR, "osm_raw.json")
with open(osm_path, "r", encoding="utf-8") as f:
    osm = json.load(f)

nodes = {}
for el in osm["elements"]:
    if el["type"] == "node":
        nodes[el["id"]] = (el["lat"], el["lon"])

# Tile-aligned bounds at z=16 covering ~2.6km x 2.3km around clubhouse (31.9741, 130.5386)
# At lat=31.974, z=16 tile is ~518m x 518m.
# Center tile at z=16 is (56531, 26619).
# Let's cover x: 56528..56533 (6 tiles = ~3.1km), y: 26616..26621 (6 tiles = ~3.1km)
Z_IMG = 16
TX_MIN, TX_MAX = 56528, 56533  # inclusive -> 6 tiles wide
TY_MIN, TY_MAX = 26616, 26621  # inclusive -> 6 tiles tall

max_lat, min_lon = tile_to_latlon(TX_MIN, TY_MIN, Z_IMG)
min_lat, max_lon = tile_to_latlon(TX_MAX + 1, TY_MAX + 1, Z_IMG)
center_lat = (min_lat + max_lat) / 2.0
center_lon = (min_lon + max_lon) / 2.0

# Compute real-world dimensions in meters (Equirectangular / WebMercator local projection)
m_per_deg_lat = 111320.0
m_per_deg_lon = 111320.0 * math.cos(math.radians(center_lat))
width_m = (max_lon - min_lon) * m_per_deg_lon
depth_m = (max_lat - min_lat) * m_per_deg_lat

print(f"Course BBox: lat [{min_lat:.6f}, {max_lat:.6f}], lon [{min_lon:.6f}, {max_lon:.6f}]")
print(f"Real-world size: {width_m:.1f}m (E-W) x {depth_m:.1f}m (N-S)")

# 2. Download GSI SeamlessPhoto (aerial) at z=16 -> 1536x1536
nx = TX_MAX - TX_MIN + 1
ny = TY_MAX - TY_MIN + 1
print(f"Downloading {nx*ny} GSI aerial tiles (z={Z_IMG})...")
aerial_img = Image.new("RGB", (nx * 256, ny * 256))
for ix, tx in enumerate(range(TX_MIN, TX_MAX + 1)):
    for iy, ty in enumerate(range(TY_MIN, TY_MAX + 1)):
        url = f"https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{Z_IMG}/{tx}/{ty}.jpg"
        tile = fetch_image(url)
        aerial_img.paste(tile, (ix * 256, iy * 256))

aerial_path = os.path.join(TEX_DIR, "aerial.jpg")
aerial_img.save(aerial_path, quality=90)
print("Saved", aerial_path)

# 3. Download OSM Standard map tiles at z=16 (or GSI pale/std map if OSM rate limits)
print(f"Downloading {nx*ny} GSI standard topo map tiles (z={Z_IMG})...")
topo_img = Image.new("RGB", (nx * 256, ny * 256))
for ix, tx in enumerate(range(TX_MIN, TX_MAX + 1)):
    for iy, ty in enumerate(range(TY_MIN, TY_MAX + 1)):
        url = f"https://cyberjapandata.gsi.go.jp/xyz/std/{Z_IMG}/{tx}/{ty}.png"
        tile = fetch_image(url)
        topo_img.paste(tile, (ix * 256, iy * 256))

topo_path = os.path.join(TEX_DIR, "topo.jpg")
topo_img.save(topo_path, quality=88)
print("Saved", topo_path)

# 4. Download AWS Terrarium DEM at z=14 covering the exact same bbox
Z_DEM = 14
dx_min_f, dy_min_f = latlon_to_tile_float(max_lat, min_lon, Z_DEM)
dx_max_f, dy_max_f = latlon_to_tile_float(min_lat, max_lon, Z_DEM)
dx_min, dy_min = int(math.floor(dx_min_f)), int(math.floor(dy_min_f))
dx_max, dy_max = int(math.floor(dx_max_f)), int(math.floor(dy_max_f))

dnx = dx_max - dx_min + 1
dny = dy_max - dy_min + 1
print(f"Downloading {dnx*dny} AWS Terrarium DEM tiles (z={Z_DEM})...")
dem_canvas = np.zeros((dny * 256, dnx * 256), dtype=np.float32)
for ix, tx in enumerate(range(dx_min, dx_max + 1)):
    for iy, ty in enumerate(range(dy_min, dy_max + 1)):
        url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z_DEM}/{tx}/{ty}.png"
        tile = fetch_image(url)
        arr = np.asarray(tile, dtype=np.float32)
        elev = (arr[:, :, 0] * 256.0 + arr[:, :, 1] + arr[:, :, 2] / 256.0) - 32768.0
        dem_canvas[iy * 256 : (iy + 1) * 256, ix * 256 : (ix + 1) * 256] = elev

# Sample DEM onto a 257x257 grid matching exact WebMercator pixel coords of the aerial texture
GRID_N = 257
u_vals = np.linspace(dx_min_f - dx_min, dx_max_f - dx_min, GRID_N) * 256.0
v_vals = np.linspace(dy_min_f - dy_min, dy_max_f - dy_min, GRID_N) * 256.0

# Bilinear interpolation
h_canvas, w_canvas = dem_canvas.shape
grid = np.zeros((GRID_N, GRID_N), dtype=np.float32)
for j, v in enumerate(v_vals):
    v0 = max(0, min(h_canvas - 2, int(math.floor(v))))
    dv = v - v0
    for i, u in enumerate(u_vals):
        u0 = max(0, min(w_canvas - 2, int(math.floor(u))))
        du = u - u0
        val = (
            dem_canvas[v0, u0] * (1 - du) * (1 - dv)
            + dem_canvas[v0, u0 + 1] * du * (1 - dv)
            + dem_canvas[v0 + 1, u0] * (1 - du) * dv
            + dem_canvas[v0 + 1, u0 + 1] * du * dv
        )
        grid[j, i] = val

# Mild Gaussian-like smoothing (3x3 kernel) to remove 8-bit DEM stair-stepping
kernel_grid = grid.copy()
for _ in range(2):
    padded = np.pad(kernel_grid, 1, mode="edge")
    kernel_grid = (
        padded[:-2, :-2] + 2 * padded[:-2, 1:-1] + padded[:-2, 2:]
        + 2 * padded[1:-1, :-2] + 4 * padded[1:-1, 1:-1] + 2 * padded[1:-1, 2:]
        + padded[2:, :-2] + 2 * padded[2:, 1:-1] + padded[2:, 2:]
    ) / 16.0
grid = kernel_grid

min_elev = float(grid.min())
max_elev = float(grid.max())
print(f"Elevation range: {min_elev:.1f}m to {max_elev:.1f}m (relief: {max_elev - min_elev:.1f}m)")

# Save binary Float32 heightmap for fast loading in browser
hm_bin_path = os.path.join(OUT_DATA_DIR, "heightmap.bin")
grid.astype("<f4").tofile(hm_bin_path)
print("Saved", hm_bin_path)

# 5. Generate Elevation + Contour Heatmap texture (1024x1024)
# Upsample heightmap to 1024x1024 for sharp contour lines
H_TEX = 1024
hm_img = Image.fromarray(grid, mode="F").resize((H_TEX, H_TEX), resample=Image.BILINEAR)
hm_hi = np.asarray(hm_img, dtype=np.float32)

norm = np.clip((hm_hi - min_elev) / max(1e-3, (max_elev - min_elev)), 0.0, 1.0)
# Hypsometric tint (deep valley green -> fairway emerald -> warm upland -> golden ridge -> highland peak)
stops = np.array([0.0, 0.25, 0.5, 0.75, 1.0])
colors = np.array([
    [32, 92, 68],
    [68, 148, 86],
    [146, 186, 98],
    [214, 188, 114],
    [196, 142, 102],
], dtype=np.float32)

rgb = np.zeros((H_TEX, H_TEX, 3), dtype=np.float32)
for c in range(3):
    rgb[:, :, c] = np.interp(norm, stops, colors[:, c])

# Add 5m minor contours and 20m major contours
c5 = np.floor(hm_hi / 5.0)
c20 = np.floor(hm_hi / 20.0)
edge5 = (np.abs(np.diff(c5, axis=0, prepend=c5[:1, :])) > 0) | (np.abs(np.diff(c5, axis=1, prepend=c5[:, :1])) > 0)
edge20 = (np.abs(np.diff(c20, axis=0, prepend=c20[:1, :])) > 0) | (np.abs(np.diff(c20, axis=1, prepend=c20[:, :1])) > 0)

rgb[edge5] = rgb[edge5] * 0.72 + np.array([25, 35, 25]) * 0.28
rgb[edge20] = rgb[edge20] * 0.35 + np.array([20, 25, 20]) * 0.65

elev_tex = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), mode="RGB")
elev_path = os.path.join(TEX_DIR, "elevation.jpg")
elev_tex.save(elev_path, quality=90)
print("Saved", elev_path)


def latlon_to_local_xz(lat, lon):
    # Match WebMercator u,v of the tile mosaic so vectors align pixel-perfectly with aerial texture!
    fx, fy = latlon_to_tile_float(lat, lon, Z_IMG)
    u = (fx - TX_MIN) / nx  # 0..1 West->East
    v = (fy - TY_MIN) / ny  # 0..1 North->South
    x = (u - 0.5) * width_m
    z = (v - 0.5) * depth_m
    return x, z, u, v


def sample_elev_uv(u, v):
    if u < 0 or u > 1 or v < 0 or v > 1:
        return min_elev
    gi = u * (GRID_N - 1)
    gj = v * (GRID_N - 1)
    i0 = max(0, min(GRID_N - 2, int(math.floor(gi))))
    j0 = max(0, min(GRID_N - 2, int(math.floor(gj))))
    di = gi - i0
    dj = gj - j0
    return float(
        grid[j0, i0] * (1 - di) * (1 - dj)
        + grid[j0, i0 + 1] * di * (1 - dj)
        + grid[j0 + 1, i0] * (1 - di) * dj
        + grid[j0 + 1, i0 + 1] * di * dj
    )


# 6. Extract OSM vector features (cart paths, streams) inside bbox
paths = []
streams = []
for el in osm["elements"]:
    if el["type"] != "way":
        continue
    tags = el.get("tags", {})
    nds = el.get("nodes", [])
    pts = []
    for nid in nds:
        if nid not in nodes:
            continue
        lat, lon = nodes[nid]
        x, z, u, v = latlon_to_local_xz(lat, lon)
        if 0.0 <= u <= 1.0 and 0.0 <= v <= 1.0:
            y = sample_elev_uv(u, v)
            pts.append([round(x, 2), round(y, 2), round(z, 2)])
    if len(pts) < 2:
        continue
    if tags.get("highway") in ("path", "track", "footway", "service"):
        paths.append({"id": el["id"], "type": tags.get("highway"), "pts": pts})
    elif "waterway" in tags:
        streams.append({"id": el["id"], "type": tags.get("waterway"), "pts": pts})

print(f"Extracted {len(paths)} OSM paths, {len(streams)} OSM waterways")

# Save terrain metadata + OSM features
meta = {
    "name": "사츠마 골프 & 온천 리조트 (Satsuma Golf & Onsen Resort)",
    "subtitle": "薩摩ゴルフ＆温泉リゾート · 鹿児島県さつま町",
    "centerLat": center_lat,
    "centerLon": center_lon,
    "clubhouseLat": 31.974131,
    "clubhouseLon": 130.538624,
    "minLat": min_lat,
    "maxLat": max_lat,
    "minLon": min_lon,
    "maxLon": max_lon,
    "widthMeters": round(width_m, 2),
    "depthMeters": round(depth_m, 2),
    "gridSize": GRID_N,
    "minElev": round(min_elev, 2),
    "maxElev": round(max_elev, 2),
    "tileBoundsZ16": {"txMin": TX_MIN, "txMax": TX_MAX, "tyMin": TY_MIN, "tyMax": TY_MAX},
}

with open(os.path.join(OUT_DATA_DIR, "terrain_meta.json"), "w", encoding="utf-8") as f:
    json.dump(meta, f, ensure_ascii=False, indent=2)

with open(os.path.join(OUT_DATA_DIR, "osm_features.json"), "w", encoding="utf-8") as f:
    json.dump({"paths": paths, "streams": streams}, f)

# 7. Save a labeled aerial preview (1024x1024) with meter grid + OSM paths + clubhouse marker
# so we can visually inspect the exact 18-hole layout!
prev = aerial_img.resize((1024, 1024), Image.LANCZOS)
draw = ImageDraw.Draw(prev)

# Draw OSM paths in cyan
for p in paths:
    screen_pts = [
        ((pt[0] / width_m + 0.5) * 1024, (pt[2] / depth_m + 0.5) * 1024)
        for pt in p["pts"]
    ]
    if len(screen_pts) >= 2:
        draw.line(screen_pts, fill=(0, 255, 255), width=2)

# Draw 250m grid lines
for xm in range(-1250, 1500, 250):
    px = (xm / width_m + 0.5) * 1024
    draw.line([(px, 0), (px, 1024)], fill=(255, 255, 0), width=1)
    draw.text((px + 3, 6), f"x={xm}", fill=(255, 255, 0))
for zm in range(-1250, 1500, 250):
    py = (zm / depth_m + 0.5) * 1024
    draw.line([(0, py), (1024, py)], fill=(255, 255, 0), width=1)
    draw.text((6, py + 3), f"z={zm}", fill=(255, 255, 0))

# Mark clubhouse
cx, cz, _, _ = latlon_to_local_xz(31.974131, 130.538624)
cpx = (cx / width_m + 0.5) * 1024
cpy = (cz / depth_m + 0.5) * 1024
draw.ellipse([(cpx - 8, cpy - 8), (cpx + 8, cpy + 8)], fill=(255, 50, 50), outline=(255, 255, 255), width=2)
draw.text((cpx + 10, cpy - 6), f"CLUBHOUSE ({cx:.0f},{cz:.0f})", fill=(255, 255, 255))

preview_path = os.path.join(DATA_DIR, "aerial_grid_preview.jpg")
prev.save(preview_path, quality=88)
print("Saved preview:", preview_path)
