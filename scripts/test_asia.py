"""Check the shipped terrain pyramid and its geographic footprint."""
import json
import unittest
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / "asia.json").read_text())


class AsiaRasterTests(unittest.TestCase):
    def test_raster_pyramid(self):
        for level in range(CONFIG["maxLevel"] + 1):
            with self.subTest(level=level), Image.open(ROOT / "public" / "asia" / f"{level}.png") as raster:
                self.assertEqual(raster.mode, "RGB")
                self.assertEqual(raster.size, (CONFIG["width"] * 2**level, CONFIG["rows"] * 2**level))

    def test_continent_footprint(self):
        bounds = CONFIG["bounds"]
        sites = [
            ("Anatolia", 32.7, 39.9, True),
            ("Sinai", 33.85, 29.47, True),
            ("India", 77.6, 13.0, True),
            ("Central Asia", 71.45, 51.17, True),
            ("Maldives", 73.51, 4.18, True),
            ("Java", 110.4, -7.8, True),
            ("Japan", 142.4, 43.6, True),
            ("Siberia", 129.7, 62.0, True),
            ("Chukotka across the antimeridian", -174.17, 65.82, True),
            ("Moscow", 37.62, 55.75, False),
            ("Alaska", -168.1, 65.65, False),
            ("Pacific", 155.0, 20.0, False),
        ]
        for level in (0, CONFIG["maxLevel"]):
            with Image.open(ROOT / "public" / "asia" / f"{level}.png") as raster:
                for name, lon, lat, land in sites:
                    with self.subTest(level=level, site=name):
                        x = int((lon - bounds["west"]) % 360 * raster.width / (bounds["east"] - bounds["west"]))
                        y = int((bounds["north"] - lat) * raster.height / (bounds["north"] - bounds["south"]))
                        self.assertEqual(raster.getpixel((x, y))[0] not in (0, 17), land)


if __name__ == "__main__":
    unittest.main()
