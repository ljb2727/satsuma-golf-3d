from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from urllib.request import urlopen
from PIL import Image
import io
cache=Path('data/hires/akamizu')
cache.mkdir(exist_ok=True,parents=True)
def get(pair):
 name,url=pair
 path=cache/name
 if path.exists():return
 for i in range(3):
  try:
   data=urlopen(url,timeout=12).read()
   Image.open(io.BytesIO(data)).verify()
   path.write_bytes(data)
   return
  except Exception as e:
   if i==2:print(name,e)
jobs=[]
for layer,z,ext in [('dem_png',14,'png'),('std',16,'png'),('seamlessphoto',17,'jpg')]:
 k=2**(z-16)
 for x in range(int(56615*k),int(56620*k+.99)):
  for y in range(int(26414*k),int(26419*k+.99)):
   jobs.append((f'{layer}-{x}-{y}.{ext}',f'https://cyberjapandata.gsi.go.jp/xyz/{layer}/{z}/{x}/{y}.{ext}'))
with ThreadPoolExecutor(5) as pool:list(pool.map(get,jobs))

