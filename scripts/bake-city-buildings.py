#!/usr/bin/env python3
"""
bake-city-buildings.py: OpenStreetMap footprints to City Hub 3D buildings

Conservation law:
  a feature has `h` if and only if it has `src`, and `src` names who said so.
    height     the `height` tag in OpenStreetMap
    floors     `building:levels` in OpenStreetMap, at 3 m a floor
    satellite  Google Open Buildings 2.5D Temporal (2023), modelled from
               Sentinel-2 images, CC BY 4.0
  No source, no `h`: the building is drawn as a flat outline. There is no
  fallback height and no estimate from building type. Both existed until
  December 2026 and made most of three skylines up.

Usage:
  python3 scripts/bake-city-buildings.py --city kranj \\
    --bbox 14.335,46.225,14.378,46.260 --output public/geo/kranj-buildings.geojson

  --osm FILE         use a saved Overpass response instead of asking for one
  --footprints FILE  reuse the outlines of an earlier bake (needs way ids) and
                     take only the tags from --osm; for areas Overpass will not
                     return whole
  --raster FILE      GeoTIFF with band 1 height (m) and band 2 building presence,
                     cut from gs://open-buildings-temporal-data (needs rasterio)

Counts go to src/config/building-coverage.json, which the map quotes.
Adapted from bkk-3d-atlas/scripts/osm-buildings-to-geojson.py (ODbL).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from pathlib import Path
from typing import Any

# Mirror order matches src/lib/osm/overpass.ts. overpass-api.de often 504s under load.
OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
_SITE = (Path(__file__).resolve().parent.parent / "src/config/site.ts").read_text()
_URL = re.search("url: '([^']+)'", _SITE)[1]
USER_AGENT = f"CityHub/0.9 ({_URL}; OSM building bake)"
OVERPASS_TIMEOUT_S = 90


def backoff_seconds(attempt: int) -> float:
    """Exponential backoff for Overpass 429/504. Caps at 8s."""
    return min(8.0, 0.5 * (2 ** attempt))


METRES_PER_FLOOR = 3.0  # src/lib/city-3d.ts prints this figure to the reader
COVERAGE = Path(__file__).resolve().parent.parent / "src/config/building-coverage.json"


def number(value: str | None) -> float | None:
    """A plain positive number, with or without 'm'. Anything else is unknown."""
    match = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*m?\s*", value or "")
    return float(match.group(1)) if match and float(match.group(1)) > 0 else None


def recorded_height(tags: dict[str, str]) -> tuple[float, str] | None:
    h = number(tags.get("height"))
    if h is not None:
        return h, "height"
    floors = number(tags.get("building:levels"))
    if floors is not None:
        return floors * METRES_PER_FLOOR, "floors"
    return None


def satellite_heights(path: str, rings: list[list[list[float]]]) -> list[float | None]:
    """Median modelled height inside each outline, or None where the model does
    not see a building there."""
    import numpy as np
    import rasterio
    from rasterio.features import rasterize
    from rasterio.warp import transform

    with rasterio.open(path) as src:
        height, presence = src.read(1), src.read(2)
        shapes = []
        for i, ring in enumerate(rings):
            xs, ys = transform("EPSG:4326", src.crs, [p[0] for p in ring], [p[1] for p in ring])
            shapes.append(({"type": "Polygon", "coordinates": [list(zip(xs, ys))]}, i + 1))
        owner = rasterize(shapes, out_shape=height.shape, transform=src.transform, dtype="int32")
    seen = (owner > 0) & (presence >= 0.5) & (height > 0)
    size = np.bincount(owner.ravel(), minlength=len(rings) + 1)
    order = np.argsort(owner[seen], kind="stable")
    ids, values = owner[seen][order], height[seen][order]
    out: list[float | None] = [None] * len(rings)
    for i, start, count in zip(*np.unique(ids, return_index=True, return_counts=True)):
        # At least 6 pixels (24 m2 at 2 m), and half the outline seen as built.
        if count >= 6 and count >= size[i] / 2:
            out[i - 1] = round(float(np.median(values[start:start + count])), 1)
    return out


def fetch_overpass(west: float, south: float, east: float, north: float) -> dict[str, Any]:
    # Overpass bbox order: south,west,north,east
    query = (
        "[out:json][timeout:180];\n"
        f'(way["building"]({south},{west},{north},{east});'
        f'relation["building"]({south},{west},{north},{east}););\n'
        "out body geom;"
    )
    last_error: Exception | None = None
    import requests

    rate_attempt = 0
    for index, url in enumerate(OVERPASS_URLS):
        try:
            print(f"Trying {url}…", file=sys.stderr)
            response = requests.post(
                url,
                data={"data": query},
                headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
                timeout=OVERPASS_TIMEOUT_S,
            )
            if response.status_code in (429, 504) and index < len(OVERPASS_URLS) - 1:
                delay = backoff_seconds(rate_attempt)
                rate_attempt += 1
                print(f"  HTTP {response.status_code}; backing off {delay:.1f}s", file=sys.stderr)
                time.sleep(delay)
                continue
            response.raise_for_status()
            return response.json()
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            print(f"  failed: {exc}", file=sys.stderr)
    raise RuntimeError(f"Overpass failed on all mirrors: {last_error}")


def apply_tags(props: dict[str, Any], tags: dict[str, str]) -> None:
    known = recorded_height(tags)
    if known:
        props["h"], props["src"] = known
        base = number(tags.get("min_height"))
        if base is not None and base < props["h"]:
            props["base"] = base
    if tags.get("name"):
        props["name"] = tags["name"]


def way_to_feature(element: dict[str, Any]) -> dict[str, Any] | None:
    if element.get("type") != "way":
        return None
    geometry = element.get("geometry") or []
    if len(geometry) < 3:
        return None
    coords = [[round(pt["lon"], 6), round(pt["lat"], 6)] for pt in geometry]
    if coords[0] != coords[-1]:
        coords = coords + [coords[0]]
    if len(coords) < 4:
        return None
    tags = element.get("tags") or {}
    props: dict[str, Any] = {"id": element["id"]}
    apply_tags(props, tags)
    return {
        "type": "Feature",
        "properties": props,
        "geometry": {"type": "Polygon", "coordinates": [coords]},
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--city", required=True, help="City id slug (e.g. ljubljana)")
    parser.add_argument("--bbox", required=True, help="minLon,minLat,maxLon,maxLat")
    parser.add_argument("--output", required=True, help="Output .geojson path")
    parser.add_argument("--osm", help="Saved Overpass JSON")
    parser.add_argument("--footprints", help="Earlier bake whose outlines to reuse")
    parser.add_argument("--raster", help="GeoTIFF: band 1 height in metres, band 2 presence")
    args = parser.parse_args()

    west, south, east, north = (float(p) for p in args.bbox.split(","))
    payload = json.loads(Path(args.osm).read_text()) if args.osm else fetch_overpass(west, south, east, north)
    if payload.get("remark"):
        raise SystemExit(f"Overpass answered in part, not baking it: {payload['remark']}")
    if args.footprints:
        tags = {e["id"]: e.get("tags") or {} for e in payload["elements"] if e["type"] == "way"}
        features = []
        for old in json.loads(Path(args.footprints).read_text())["features"]:
            way = int(re.search(r"(\d+)$", str(old["properties"]["id"])).group(1))
            props = {"id": way}
            if old["properties"].get("name"):
                props["name"] = old["properties"]["name"]
            apply_tags(props, tags.get(way, {}))
            features.append({"type": "Feature", "properties": props, "geometry": old["geometry"]})
    else:
        features = [f for f in map(way_to_feature, payload["elements"]) if f]

    if args.raster:
        for feat, h in zip(features, satellite_heights(args.raster, [f["geometry"]["coordinates"][0] for f in features])):
            if h is not None and "h" not in feat["properties"]:
                feat["properties"].update(h=h, src="satellite")

    counts = {src: sum(f["properties"].get("src") == src for f in features) for src in ("height", "floors", "satellite")}
    osm_date = payload["osm3s"]["timestamp_osm_base"][:10]
    coverage = json.loads(COVERAGE.read_text()) if COVERAGE.exists() else {}
    coverage[args.city] = {"total": len(features), **counts, "unknown": len(features) - sum(counts.values()), "osmDate": osm_date}
    COVERAGE.write_text(json.dumps(coverage, indent=2) + "\n")

    geojson = {
        "type": "FeatureCollection",
        "name": f"{args.city}-3d-buildings",
        "license": "ODbL-1.0 (© OpenStreetMap contributors)"
        + ("; heights marked satellite: Google Open Buildings 2.5D Temporal, CC BY 4.0" if args.raster else ""),
        "osmDate": osm_date,
        "bbox": [west, south, east, north],
        "features": features,
    }

    with open(args.output, "w", encoding="utf-8") as fh:
        json.dump(geojson, fh, ensure_ascii=False, separators=(",", ":"))

    print(args.city, coverage[args.city])
    return 0


if __name__ == "__main__":
    sys.exit(main())
