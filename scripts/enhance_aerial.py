import os
import shutil
import cv2
import numpy as np
from PIL import Image

BASE_DIR = r"f:\3d_course"
TEX_DIR = os.path.join(BASE_DIR, "public", "textures")
RAW_DIR = os.path.join(BASE_DIR, "data", "hires")
os.makedirs(RAW_DIR, exist_ok=True)

aerial_path = os.path.join(TEX_DIR, "aerial.jpg")
backup_path = os.path.join(TEX_DIR, "aerial_backup.jpg")
splat_path = os.path.join(TEX_DIR, "splat_mask.png")

# 1. Back up original aerial.jpg once (never overwrite original backup on re-runs!)
if not os.path.exists(backup_path):
    shutil.copy2(aerial_path, backup_path)
    print(f"Backed up original aerial.jpg -> {backup_path}")
else:
    print(f"Using existing original backup: {backup_path}")

# Load 4096x3072 RGB from backup
orig_pil = Image.open(backup_path).convert("RGB")
W, H = orig_pil.size
rgb = np.asarray(orig_pil, dtype=np.uint8)
rgb_f = rgb.astype(np.float32) / 255.0

# Load splat_mask (R=fairway, G=green, B=bunker, A=zone) and upsample smoothly to 4096x3072
splat_pil = Image.open(splat_path).convert("RGBA")
splat = cv2.resize(np.asarray(splat_pil, dtype=np.float32) / 255.0, (W, H), interpolation=cv2.INTER_LINEAR)
w_fw = splat[:, :, 0]
w_gr = np.clip((splat[:, :, 1] - 0.5) * 2.0, 0.0, 1.0)
w_bk = splat[:, :, 2]
w_in_course = np.clip((splat[:, :, 3] - 0.10) / 0.15, 0.0, 1.0)
w_cart = np.clip((splat[:, :, 3] - 0.82) / 0.14, 0.0, 1.0)

# 2. Atmospheric Dehazing & Blue-Cast Removal on Vegetation
# GSI aerial has heavy blue-cyan Rayleigh haze on trees & grass (R~0.27, G~0.37, B~0.37).
r, g, b = rgb_f[:, :, 0], rgb_f[:, :, 1], rgb_f[:, :, 2]
lum = 0.299 * r + 0.587 * g + 0.114 * b

# Identify neutral/bright objects (bunkers, white roofs, cart paths, parking) AND water bodies to protect
max_c = np.maximum(np.maximum(r, g), b)
min_c = np.minimum(np.minimum(r, g), b)
raw_sat = (max_c - min_c) / np.maximum(1e-4, max_c)

is_bright_neutral = np.clip((lum - 0.60) / 0.14, 0.0, 1.0) * (1.0 - np.clip((raw_sat - 0.14) / 0.14, 0.0, 1.0))
# Water / dark road protection: where Blue >= Green - 0.015 and Red is low/medium
is_water_or_road = np.clip((b - g + 0.02) / 0.04, 0.0, 1.0) * np.clip((0.55 - r) / 0.25, 0.0, 1.0)
is_protect = np.clip(np.maximum(np.maximum(is_bright_neutral, w_bk), np.maximum(w_cart * 0.85, is_water_or_road * 0.85)), 0.0, 1.0)

# Separate Dark Forest Canopy (lum < 0.40) vs Lighter Grass Turf (lum >= 0.40)
veg_w = np.clip((g - r + 0.03) / 0.08, 0.0, 1.0) * (1.0 - is_protect)
forest_dark_w = veg_w * np.clip((0.44 - lum) / 0.14, 0.0, 1.0)
turf_w = veg_w * np.clip((lum - 0.38) / 0.14, 0.0, 1.0)

# Gentle, natural atmospheric dehaze (removes blue-gray veil without turning neon!)
r_dehaze = np.clip(r - 0.032 * forest_dark_w - 0.012 * turf_w, 0.0, 1.0)
g_dehaze = np.clip(g + 0.012 * forest_dark_w + 0.032 * turf_w, 0.0, 1.0)
b_dehaze = np.clip(b - 0.068 * forest_dark_w - 0.062 * turf_w, 0.0, 1.0)

dehazed_u8 = np.clip(np.stack([r_dehaze, g_dehaze, b_dehaze], axis=-1) * 255.0, 0, 255).astype(np.uint8)

# 3. LAB Color-Space CLAHE (Local Clarity) + Natural Google-Maps-Grade Vibrancy
lab = cv2.cvtColor(dehazed_u8, cv2.COLOR_RGB2LAB)
L_ch, A_ch, B_ch = lab[:, :, 0], lab[:, :, 1].astype(np.float32), lab[:, :, 2].astype(np.float32)

clahe = cv2.createCLAHE(clipLimit=1.75, tileGridSize=(16, 16))
L_clahe = clahe.apply(L_ch)
L_float = L_ch.astype(np.float32) * 0.56 + L_clahe.astype(np.float32) * 0.44

# Deepen dark forest canopy (like Google Maps satellite) so fairways stand out naturally!
L_norm = L_float / 255.0
L_scurve = np.clip(0.5 + (L_norm - 0.49) * 1.12 - 0.045 * forest_dark_w, 0.0, 1.0)

a_centered = A_ch - 128.0
b_centered = B_ch - 128.0

chroma_gain = 1.0 + 0.52 * (1.0 - is_protect)
a_new = a_centered * chroma_gain - 3.2 * turf_w - 2.2 * forest_dark_w
b_new = b_centered * chroma_gain + 4.2 * turf_w + 2.5 * forest_dark_w

# 4. Subtle Course Readability Separation (Fairways & Greens distinct from Rough, zero neon!)
L_scurve = np.clip(L_scurve + 0.035 * w_fw + 0.05 * w_gr + 0.045 * w_bk, 0.0, 1.0)
a_new = a_new - 3.2 * w_fw - 5.5 * w_gr
b_new = b_new + 2.5 * w_fw + 1.8 * w_gr

# Keep bunkers crisp warm ivory sand
a_new = a_new * (1.0 - w_bk * 0.75) + 0.8 * w_bk
b_new = b_new * (1.0 - w_bk * 0.55) + 6.0 * w_bk

lab_out = np.stack([
    np.clip(L_scurve * 255.0, 0, 255).astype(np.uint8),
    np.clip(a_new + 128.0, 0, 255).astype(np.uint8),
    np.clip(b_new + 128.0, 0, 255).astype(np.uint8),
], axis=-1)

enh_rgb = cv2.cvtColor(lab_out, cv2.COLOR_LAB2RGB).astype(np.float32)

# 5. Fine Unsharp Mask for razor-sharp z=18 detail
blur = cv2.GaussianBlur(enh_rgb, (0, 0), 1.1)
enh_sharp = np.clip(enh_rgb * 1.26 - blur * 0.26, 0, 255).astype(np.uint8)

Image.fromarray(enh_sharp, mode="RGB").save(aerial_path, quality=92)
print(f"Saved enhanced vibrant aerial.jpg -> {aerial_path}")

# 6. Save side-by-side Before vs After crop of the golf course plateau to verify visually!
x0, x1 = int(W * 0.12), int(W * 0.78)
y0, y1 = int(H * 0.25), int(H * 0.77)
before_crop = cv2.resize(rgb[y0:y1, x0:x1], (720, 420), interpolation=cv2.INTER_AREA)
after_crop = cv2.resize(enh_sharp[y0:y1, x0:x1], (720, 420), interpolation=cv2.INTER_AREA)

comp = np.concatenate([before_crop, after_crop], axis=1)
cv2.putText(comp, "BEFORE (aerial_backup.jpg)", (20, 36), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (255, 255, 255), 2)
cv2.putText(comp, "AFTER (enhanced aerial.jpg)", (740, 36), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (120, 255, 140), 2)
comp_path = os.path.join(RAW_DIR, "aerial_before_after.jpg")
Image.fromarray(comp).save(comp_path, quality=92)
print(f"Saved comparison preview -> {comp_path}")
