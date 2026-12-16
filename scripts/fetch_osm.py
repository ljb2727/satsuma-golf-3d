import urllib.request
import urllib.parse
import json
import collections
import os

os.makedirs(r"f:\3d_course\data", exist_ok=True)

bbox = "31.958,130.518,31.990,130.560"
query = f"""[out:json][timeout:45];
(
  nwr["leisure"="golf_course"]({bbox});
  nwr["golf"]({bbox});
  nwr["natural"="water"]({bbox});
  nwr["waterway"]({bbox});
  nwr["building"]({bbox});
  nwr["highway"~"path|track|service|footway"]({bbox});
);
out body;
>;
out skel qt;"""

endpoints = [
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

raw = None
for url in endpoints:
    try:
        print(f"Trying {url} ...")
        data = urllib.parse.urlencode({"data": query}).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=data,
            headers={"User-Agent": "SatsumaGolf3DViewer/1.0", "Accept": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=45) as resp:
            text = resp.read().decode("utf-8")
        if text.strip().startswith("{"):
            raw = text
            print(f"Success from {url} ({len(raw)} bytes)")
            break
        else:
            print(f"Non-JSON response from {url}: {text[:120]!r}")
    except Exception as e:
        print(f"Failed {url}: {e}")

if not raw:
    raise SystemExit("All Overpass endpoints failed")

out_path = r"f:\3d_course\data\osm_raw.json"
with open(out_path, "w", encoding="utf-8") as f:
    f.write(raw)

d = json.loads(raw)
els = d.get("elements", [])
print("Total elements:", len(els))
golf = collections.Counter()
other = collections.Counter()
holes = []
gc = []
for e in els:
    t = e.get("tags", {})
    if t.get("leisure") == "golf_course":
        gc.append((e["type"], e["id"], t))
    if "golf" in t:
        golf[t["golf"]] += 1
        if t["golf"] == "hole":
            holes.append((e["type"], e["id"], t))
    for k in ["leisure", "natural", "building", "highway", "waterway"]:
        if k in t:
            other[f"{k}={t[k]}"] += 1

print("Golf courses:", gc)
print("Golf tags:", dict(golf))
print("Top other tags:", other.most_common(12))
print("Holes count:", len(holes))
for h in sorted(holes, key=lambda x: int(x[2].get("ref", 999)) if str(x[2].get("ref", "")).isdigit() else 999):
    print(" ", h)
