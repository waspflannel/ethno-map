"""Build Asia voxel rasters from Natural Earth, NASA MODIS IGBP 2024, and Mapzen Terrarium."""
import math
import json
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen
from urllib.error import HTTPError

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path(tempfile.gettempdir()) / "voxel-atlas-modis2024"
CACHE.mkdir(exist_ok=True)
SOURCE_LEVEL = 6
SIDE = 256 * 2**SOURCE_LEVEL
config = json.loads((ROOT / "asia.json").read_text())
west, east, north, south = (config["bounds"][side] for side in ("west", "east", "north", "south"))
MAX_LEVEL = config["maxLevel"]
cover_url = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Combined_L3_IGBP_Land_Cover_Type_Annual/default/2024-01-01/GoogleMapsCompatible_Level8"
# Source RGB values in NASA's MODIS_IGBP_Land_Cover_Type colormap, ordered by IGBP class.
colors = [(0,0,0),(33,138,33),(49,204,49),(152,204,49),(150,250,150),(141,186,141),
          (186,141,141),(245,222,179),(218,235,157),(255,213,0),(240,185,103),(71,131,181),
          (250,239,115),(255,0,0),(153,147,86),(255,255,255),(191,191,189),(134,202,227)]
lookup = np.zeros(256**3, dtype=np.uint8)
for i,(r,g,b) in enumerate(colors):
    lookup[r*65536+g*256+b] = i

def fetch(kind, x, y, url):
    path = CACHE / f"{kind}-{SOURCE_LEVEL}-{x}-{y}.png"
    if path.exists():
        return Image.open(path)
    for attempt in range(4):
        try:
            with urlopen(url, timeout=30) as response:
                data = response.read()
            image = Image.open(BytesIO(data))
            image.load()
            path.write_bytes(data)
            return image
        except HTTPError as error:
            if error.code == 404 and kind == "cover":
                return Image.new("RGBA",(256,256))
            raise
        except OSError:
            if attempt == 3:
                raise
            time.sleep(1+attempt)

def read_tile(pair):
    x,y = pair
    cover = np.asarray(fetch("cover",x,y,f"{cover_url}/{SOURCE_LEVEL}/{y}/{x}.png").convert("RGBA"), dtype=np.uint32)
    classes = lookup[cover[:,:,0]*65536+cover[:,:,1]*256+cover[:,:,2]]
    classes[cover[:,:,3] == 0] = 0
    dem = np.asarray(fetch("dem",x,y,f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{SOURCE_LEVEL}/{x}/{y}.png").convert("RGB"),dtype=np.int32)
    altitude = np.clip((dem[:,:,0]*256+dem[:,:,1]-32768)//32,0,255)
    return x,y,classes,altitude

def land_mask(features, w, h):
    def project(points):
        return [((lon - west) * w / (east - west), (north - lat) * h / (north - south))
                for lon, lat in points]

    # Generalized Ural divide in Russia and Suez Canal in Egypt, as polygons of their Asian sides.
    asian_sides = {
        "RUS": [(50, 45), (51.9, 47.1), (51.4, 51.2), (56.5, 51.0),
                (58.6, 51.2), (59.5, 53.4), (59.9, 56.8), (59.5, 60.0),
                (60.0, 64.0), (65.0, 67.2), (68.0, 70.0), (68.0, 83.0),
                (east, 83.0), (east, 45.0), (130.0, 40.0), (50.0, 40.0)],
        "EGY": [(32.25, 32.0), (32.30, 31.27), (32.35, 30.58), (32.56, 29.93),
                (32.70, 29.6), (33.25, 28.9), (33.70, 28.2), (34.0, 27.6),
                (36.0, 27.6), (36.0, 32.0)],
    }
    mask = np.zeros((h, w), dtype=bool)
    for feature in features:
        props = feature["properties"]
        side = asian_sides.get(props["ADM0_A3"])
        if side is None and "Asia" not in (props["CONTINENT"], props["REGION_UN"]):
            continue
        country = Image.new("1", (w, h))
        draw = ImageDraw.Draw(country)
        geometry = feature["geometry"]
        polygons = geometry["coordinates"]
        if geometry["type"] == "Polygon":
            polygons = [polygons]
        for rings in polygons:
            for i, ring in enumerate(rings):
                wrapped = [(lon + 360 if lon < west - 180 else lon, lat) for lon, lat in ring]
                draw.polygon(project(wrapped), fill=int(i == 0))
        pixels = np.asarray(country)
        if side is not None:
            clip = Image.new("1", (w, h))
            ImageDraw.Draw(clip).polygon(project(side), fill=1)
            pixels = pixels & np.asarray(clip)
        mask |= pixels
    return mask


def downsample(atlas):
    h, w, _ = atlas.shape
    blocks = atlas.reshape(h // 2, 2, w // 2, 2, 3)
    groups = blocks[:, :, :, :, 0].transpose(0, 2, 1, 3).reshape(h // 2, w // 2, 4)
    counts = np.stack([(groups == groups[:, :, k, None]).sum(2) for k in range(4)], axis=2)
    # Let land win over ocean or lake pixels so small islands survive the overview.
    counts[(groups == 0) | (groups == 17)] = 0
    cover = np.take_along_axis(groups, counts.argmax(2)[:, :, None], axis=2)[:, :, 0]
    return np.stack([cover, blocks[:, :, :, :, 1].max(axis=(1, 3)), np.zeros_like(cover)], axis=2)


if __name__ == "__main__":
    countries = CACHE / "ne_10m_admin_0_countries.geojson"
    if not countries.exists():
        url = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson"
        with urlopen(url) as response:
            countries.write_bytes(response.read())
    w, h = (config[axis] * 2**MAX_LEVEL for axis in ("width", "rows"))
    footprint = land_mask(json.loads(countries.read_bytes())["features"], w, h)
    xs = ((west+(np.arange(w)+0.5)*(east-west)/w+180)*SIDE/360).astype(int) % SIDE
    lat = np.radians(north-(np.arange(h)+0.5)*(north-south)/h)
    ys = ((1-np.arcsinh(np.tan(lat))/math.pi)*SIDE/2).astype(int)
    atlas = np.zeros((h,w,3),dtype=np.uint8)
    pairs = [(x,y) for y in np.unique(ys//256) for x in np.unique(xs//256)
             if footprint[np.ix_(ys//256==y,xs//256==x)].any()]
    with ThreadPoolExecutor(max_workers=10) as pool:
        for x,y,cover,dem in pool.map(read_tile,pairs):
            dst = np.ix_(ys//256==y,xs//256==x)
            src = np.ix_(ys[ys//256==y]%256,xs[xs//256==x]%256)
            atlas[dst[0],dst[1],0] = cover[src]
            atlas[dst[0],dst[1],1] = dem[src]
    # The vector coastline preserves small islands that the coarser land cover marks as water.
    padded = np.pad(footprint, 1)
    inland = padded[:-2, 1:-1] & padded[2:, 1:-1] & padded[1:-1, :-2] & padded[1:-1, 2:]
    cover = atlas[:, :, 0]
    cover[footprint & ((cover == 0) | ((cover == 17) & ~inland))] = 18
    atlas[~footprint] = 0
    atlas[:,:,1][atlas[:,:,0]==17] = 0
    dest = ROOT / "public" / "asia"
    dest.mkdir(exist_ok=True)
    for level in range(MAX_LEVEL, -1, -1):
        Image.fromarray(atlas).save(dest / f"{level}.png")
        if level:
            atlas = downsample(atlas)
