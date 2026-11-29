#!/usr/bin/env python3
"""Offline map pack for one stored tour: basemap, terrain, glyphs and a
MapLibre style, all small enough to ship in the app bundle.

  scripts/map-extract.py [tour.json] [--out DIR] [--pad-km 2] [--dem-maxzoom 14]

Default tour is WanderCore's zermatt-tour.json, default output
Models/map/<tour id>/:

  basemap.pmtiles   Protomaps basemap v4 (OSM), cut to the tour's box, z0-15
  dem.pmtiles       Terrarium elevation PNGs (AWS Terrain Tiles), z8-<dem-maxzoom>
  fonts/<stack>/<range>.pbf   Noto Sans Regular/Bold/Italic, Latin + punctuation
  style.json, style-dark.json MapLibre style with the route baked in
  manifest.json     box, zooms, files, sizes, sha256, attribution

The styles contain three placeholders the app replaces at load time:
  pmtiles://{{BASEMAP}}  -> "pmtiles://" + basemapURL.absoluteString
  pmtiles://{{DEM}}      -> "pmtiles://" + demURL.absoluteString
  {{GLYPHS}}             -> fontsURL.absoluteString without trailing slash

Needs the `pmtiles` CLI (brew install pmtiles). Stops if less than 2 GB of
disk is free. Intermediates are deleted; only the final files stay.
"""
import argparse
import gzip
import hashlib
import json
import math
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
IOS = HERE.parent
DEFAULT_TOUR = IOS / "WanderCore/Sources/WanderCore/Resources/zermatt-tour.json"

BASEMAP_BUILD = "20261128"
BASEMAP_URL = f"https://build.protomaps.com/{BASEMAP_BUILD}.pmtiles"
BASEMAP_MAXZOOM = 15
DEM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
DEM_MINZOOM = 8
GLYPH_URL = "https://tiles.openfreemap.org/fonts/{stack}/{range}.pbf"
FONTS = ["Noto Sans Regular", "Noto Sans Bold", "Noto Sans Italic"]
# Basic Latin to Cyrillic, plus general punctuation (en dash, quotes) and letterlike symbols.
GLYPH_RANGES = [(0, 255), (256, 511), (512, 767), (768, 1023), (8192, 8447), (8448, 8703)]
MIN_FREE_BYTES = 2 * 1024**3
USER_AGENT = "wander-map-extract/1"

ATTR_OSM = '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>, <a href="https://protomaps.com">Protomaps</a>'
ATTR_DEM = '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Mapzen, EU-DEM (Copernicus), USGS, NOAA</a>'

# @wander/theme tokens (packages/theme/src/tokens.ts)
COLORS = {
    "light": {"land": "#E8EBDE", "contour": "#AFBEA6", "inspector": "#FAFBF6", "textPrimary": "#17231E",
              "textSecondary": "#505E55", "route": "#1C6C50", "caution": "#925300", "hazard": "#BD3033"},
    "dark": {"land": "#202B27", "contour": "#506457", "inspector": "#17221E", "textPrimary": "#EEF4EC",
             "textSecondary": "#B6C6BA", "route": "#77D7AE", "caution": "#FFC166", "hazard": "#FF8181"},
}


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def ensure_space(where):
    free = shutil.disk_usage(where).free
    if free < MIN_FREE_BYTES:
        sys.exit(f"stopping: only {free / 1024**3:.1f} GB free on {where}, need 2 GB")


def fetch(url, tries=3):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for i in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                raise RuntimeError(f"{url}: {e}") from e
            time.sleep(1 + i * 2)


# ---------- geometry ----------

def tour_bbox(tour, pad_km):
    pts = [(p["lon"], p["lat"]) for p in tour["route"]["points"]]
    pts += [(p["lon"], p["lat"]) for p in tour.get("pois") or [] if p.get("lat") is not None]
    w, e = min(p[0] for p in pts), max(p[0] for p in pts)
    s, n = min(p[1] for p in pts), max(p[1] for p in pts)
    dlat = pad_km / 111.19
    dlon = pad_km / (111.32 * math.cos(math.radians((s + n) / 2)))
    r = lambda v: round(v, 5)  # noqa: E731
    return [r(w - dlon), r(s - dlat), r(e + dlon), r(n + dlat)]


def tile_x(lon, z):
    return int((lon + 180) / 360 * 2**z)


def tile_y(lat, z):
    r = math.radians(lat)
    return int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2**z)


def tiles(bbox, z):
    w, s, e, n = bbox
    for x in range(tile_x(w, z), tile_x(e, z) + 1):
        for y in range(tile_y(n, z), tile_y(s, z) + 1):
            yield z, x, y


def route_coords(tour):
    return [[p["lon"], p["lat"]] for p in tour["route"]["points"]]


def subline(points, from_km, to_km):
    """Part of the route between two distances, interpolated at both ends."""
    def at(km):
        for a, b in zip(points, points[1:]):
            if a["km"] <= km <= b["km"]:
                f = 0 if b["km"] == a["km"] else (km - a["km"]) / (b["km"] - a["km"])
                return [a["lon"] + (b["lon"] - a["lon"]) * f, a["lat"] + (b["lat"] - a["lat"]) * f]
        p = points[0] if km < points[0]["km"] else points[-1]
        return [p["lon"], p["lat"]]
    inner = [[p["lon"], p["lat"]] for p in points if from_km < p["km"] < to_km]
    return [at(from_km), *inner, at(to_km)]


# ---------- style ----------

def mix(a, b, t):
    pa = [int(a[i:i + 2], 16) for i in (1, 3, 5)]
    pb = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    # Math.round in JS rounds .5 up; Python's round() would not.
    return "#" + "".join(f"{int(math.floor(x + (y - x) * t + 0.5)):02X}" for x, y in zip(pa, pb))


def build_style(theme, tour):
    """Port of apps/web/src/map/style.ts (topo basemap) to the Protomaps v4 schema.
    Contours are left out: the web draws them with maplibre-contour, a JS plugin."""
    c = COLORS[theme]
    dark = theme == "dark"
    forest = mix(c["land"], c["contour"], 0.38)
    snow = mix(c["land"], c["textPrimary"], 0.16) if dark else mix(c["land"], "#FFFFFF", 0.72)
    rock = mix(c["land"], c["contour"], 0.16)
    water = mix(c["land"], "#5E8FA3", 0.5) if dark else mix(c["land"], "#8FB4C2", 0.62)
    path = mix(c["contour"], c["textSecondary"], 0.55)
    road = mix(c["land"], c["contour"], 0.55) if dark else mix(c["land"], "#FFFFFF", 0.8)
    label = c["textSecondary"]
    halo = c["land"]

    pts = tour["route"]["points"]
    feature = lambda coords, props=None: {"type": "Feature", "properties": props or {},  # noqa: E731
                                          "geometry": {"type": "LineString", "coordinates": coords}}
    fc = lambda fs: {"type": "FeatureCollection", "features": fs}  # noqa: E731
    intervals = [feature(subline(pts, h["fromKm"], h["toKm"]), {"severity": h["severity"], "id": h["id"]})
                 for h in tour.get("hazards") or [] if h.get("fromKm") is not None and h.get("toKm") is not None]

    sources = {
        "basemap": {"type": "vector", "url": "pmtiles://{{BASEMAP}}", "attribution": ATTR_OSM},
        "dem": {"type": "raster-dem", "url": "pmtiles://{{DEM}}", "encoding": "terrarium", "tileSize": 256,
                "attribution": ATTR_DEM},
        "route": {"type": "geojson", "data": fc([feature(route_coords(tour))])},
        "route-intervals": {"type": "geojson", "data": fc(intervals)},
    }

    kind = ["get", "kind"]
    in_kind = lambda *ks: ["in", kind, ["literal", list(ks)]]  # noqa: E731
    is_type = lambda t: ["==", ["geometry-type"], t]  # noqa: E731
    # The stored tour says "danger", the web contract "hazard"; both get the hazard colour.
    severity_color = ["match", ["get", "severity"], ["hazard", "danger"], c["hazard"], c["caution"]]
    route_width = ["interpolate", ["linear"], ["zoom"], 10, 3, 14, 5, 17, 7]
    casing_width = ["interpolate", ["linear"], ["zoom"], 10, 6, 14, 9.5, 17, 12.5]
    rnd = {"line-cap": "round", "line-join": "round"}
    name = ["coalesce", ["get", "name:de"], ["get", "name"]]
    text = lambda size: {"text-color": label, "text-halo-color": halo,  # noqa: E731
                         "text-halo-width": 1.6 if size > 12 else 1.3}

    layers = [
        {"id": "land", "type": "background", "paint": {"background-color": c["land"]}},
        {"id": "landcover-forest", "type": "fill", "source": "basemap", "source-layer": "landuse",
         "filter": in_kind("wood", "forest"), "paint": {"fill-color": forest, "fill-opacity": 0.75}},
        {"id": "landcover-rock", "type": "fill", "source": "basemap", "source-layer": "landuse",
         "filter": in_kind("bare_rock", "scree", "rock"), "paint": {"fill-color": rock}},
        {"id": "landcover-snow", "type": "fill", "source": "basemap", "source-layer": "landuse",
         "filter": in_kind("glacier"), "paint": {"fill-color": snow}},
        {"id": "hillshade", "type": "hillshade", "source": "dem", "paint": {
            "hillshade-exaggeration": 0.32,
            "hillshade-shadow-color": "#000000" if dark else mix(c["textPrimary"], c["contour"], 0.4),
            "hillshade-highlight-color": mix(c["land"], c["textPrimary"], 0.35) if dark else "#FFFFFF",
            "hillshade-accent-color": "#000000" if dark else c["contour"]}},
        {"id": "water", "type": "fill", "source": "basemap", "source-layer": "water",
         "filter": ["all", is_type("Polygon"), ["!", in_kind("swimming_pool", "fountain")]],
         "paint": {"fill-color": water}},
        {"id": "waterway", "type": "line", "source": "basemap", "source-layer": "water",
         "filter": is_type("LineString"),
         "paint": {"line-color": water, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.6, 16, 2]}},
        {"id": "buildings", "type": "fill", "source": "basemap", "source-layer": "buildings", "minzoom": 14,
         "filter": in_kind("building", "building_part"),
         "paint": {"fill-color": mix(c["land"], c["contour"], 0.7), "fill-opacity": 0.7}},
        {"id": "roads", "type": "line", "source": "basemap", "source-layer": "roads",
         "filter": in_kind("highway", "major_road", "medium_road", "minor_road"), "layout": rnd,
         "paint": {"line-color": road, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.8, 16, 4]}},
        {"id": "rail", "type": "line", "source": "basemap", "source-layer": "roads",
         "filter": ["all", in_kind("rail"), is_type("LineString")],
         "paint": {"line-color": path, "line-width": 1, "line-dasharray": [6, 3]}},
        {"id": "paths", "type": "line", "source": "basemap", "source-layer": "roads", "minzoom": 12,
         "filter": in_kind("path"),
         "paint": {"line-color": path, "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.6, 16, 1.4],
                   "line-dasharray": [3, 2]}},
        # The casing keeps the route legible on snow, forest and rock alike.
        {"id": "route-casing", "type": "line", "source": "route", "layout": rnd,
         "paint": {"line-color": c["inspector"], "line-width": casing_width}},
        {"id": "route-line", "type": "line", "source": "route", "layout": rnd,
         "paint": {"line-color": c["route"], "line-width": route_width}},
        {"id": "route-intervals", "type": "line", "source": "route-intervals",
         "layout": {"line-cap": "butt", "line-join": "round"},
         "paint": {"line-color": severity_color, "line-width": route_width}},
        {"id": "water-names", "type": "symbol", "source": "basemap", "source-layer": "water",
         "filter": ["all", is_type("Point"), ["has", "name"], ["!", in_kind("swimming_pool", "fountain")]],
         "layout": {"text-field": name, "text-font": ["Noto Sans Italic"], "text-size": 11, "text-max-width": 6},
         "paint": text(11)},
        {"id": "peaks", "type": "symbol", "source": "basemap", "source-layer": "pois", "minzoom": 11,
         "filter": ["all", in_kind("peak"), ["has", "name"]],
         "layout": {
             "text-field": ["case", ["has", "elevation"],
                            ["concat", name, "\n", ["to-string", ["round", ["get", "elevation"]]], " m"], name],
             "text-font": ["Noto Sans Italic"], "text-size": 11, "text-max-width": 7,
             "symbol-sort-key": ["-", 0, ["coalesce", ["get", "elevation"], 0]]},
         "paint": text(11)},
        {"id": "places", "type": "symbol", "source": "basemap", "source-layer": "places",
         "filter": ["all", in_kind("locality"), ["has", "name"]],
         "layout": {
             "text-field": name, "text-font": ["Noto Sans Bold"],
             "text-size": ["match", ["get", "kind_detail"], ["city", "town"], 15, "village", 13, 11.5],
             "text-max-width": 7, "symbol-sort-key": ["coalesce", ["get", "sort_key"], 0]},
         "paint": text(13)},
    ]
    return {"version": 8, "name": f"wander-topo-{theme}-{tour['id']}",
            "glyphs": "{{GLYPHS}}/{fontstack}/{range}.pbf", "sources": sources, "layers": layers}


# ---------- steps ----------

def step_basemap(bbox, out):
    ensure_space(out)
    dst = out / "basemap.pmtiles"
    part = out / "basemap.pmtiles.partial"
    part.unlink(missing_ok=True)
    log(f"basemap: extracting {BASEMAP_URL} z0-{BASEMAP_MAXZOOM}")
    subprocess.run(["pmtiles", "extract", BASEMAP_URL, str(part), "--bbox=" + ",".join(map(str, bbox)),
                    f"--maxzoom={BASEMAP_MAXZOOM}"], check=True)
    subprocess.run(["pmtiles", "verify", str(part)], check=True, capture_output=True)
    part.replace(dst)


def step_dem(bbox, out, maxzoom):
    ensure_space(out)
    dst = out / "dem.pmtiles"
    with tempfile.TemporaryDirectory(prefix="dem-", dir=out) as tmp:
        mb = Path(tmp) / "dem.mbtiles"
        db = sqlite3.connect(mb)
        db.execute("CREATE TABLE metadata (name TEXT, value TEXT)")
        db.execute("CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB)")
        n = 0
        for z in range(DEM_MINZOOM, maxzoom + 1):
            for z_, x, y in tiles(bbox, z):
                data = fetch(DEM_URL.format(z=z_, x=x, y=y))
                if not data.startswith(b"\x89PNG\r\n\x1a\n"):
                    raise RuntimeError(f"dem {z_}/{x}/{y}: not a PNG")
                db.execute("INSERT INTO tiles VALUES (?,?,?,?)", (z_, x, (1 << z_) - 1 - y, data))
                n += 1
        w, s, e, nn = bbox
        meta = {"name": "Wander terrain", "format": "png", "type": "baselayer", "minzoom": DEM_MINZOOM,
                "maxzoom": maxzoom, "bounds": f"{w},{s},{e},{nn}",
                "center": f"{(w + e) / 2},{(s + nn) / 2},{maxzoom - 2}",
                "attribution": ATTR_DEM, "encoding": "terrarium"}
        db.executemany("INSERT INTO metadata VALUES (?,?)", [(k, str(v)) for k, v in meta.items()])
        db.commit()
        db.close()
        log(f"dem: {n} terrarium tiles z{DEM_MINZOOM}-{maxzoom}")
        part = out / "dem.pmtiles.partial"
        part.unlink(missing_ok=True)
        subprocess.run(["pmtiles", "convert", str(mb), str(part)], check=True, capture_output=True)
        subprocess.run(["pmtiles", "verify", str(part)], check=True, capture_output=True)
        part.replace(dst)


def step_glyphs(out):
    ensure_space(out)
    fonts = out / "fonts"
    for stack in FONTS:
        d = fonts / stack
        d.mkdir(parents=True, exist_ok=True)
        for a, b in GLYPH_RANGES:
            rng = f"{a}-{b}"
            data = fetch(GLYPH_URL.format(stack=urllib.parse.quote(stack), range=rng))
            if data[:2] == b"\x1f\x8b":
                data = gzip.decompress(data)
            # A glyph PBF starts with field 1 (fontstacks), length-delimited: 0x0a.
            if not data or data[0] != 0x0A:
                raise RuntimeError(f"glyphs {stack} {rng}: unexpected content")
            (d / f"{rng}.pbf").write_bytes(data)
    log(f"glyphs: {len(FONTS)} fonts x {len(GLYPH_RANGES)} ranges")


def write_manifest(tour, bbox, out, dem_maxzoom):
    files = []
    for p in sorted(out.rglob("*")):
        if p.is_file() and p.name != "manifest.json":
            files.append({"path": str(p.relative_to(out)), "bytes": p.stat().st_size,
                          "sha256": hashlib.sha256(p.read_bytes()).hexdigest()})
    manifest = {
        "format": "wander.mappack", "version": 1, "tourId": tour["id"], "bbox": bbox,
        "createdAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "basemap": {"file": "basemap.pmtiles", "source": BASEMAP_URL, "schema": "protomaps-basemap v4",
                    "minzoom": 0, "maxzoom": BASEMAP_MAXZOOM, "attribution": ATTR_OSM},
        "dem": {"file": "dem.pmtiles", "source": DEM_URL, "encoding": "terrarium",
                "minzoom": DEM_MINZOOM, "maxzoom": dem_maxzoom, "attribution": ATTR_DEM},
        "glyphs": {"dir": "fonts", "fonts": FONTS, "ranges": [f"{a}-{b}" for a, b in GLYPH_RANGES]},
        "styles": {"light": "style.json", "dark": "style-dark.json"},
        "placeholders": {"pmtiles://{{BASEMAP}}": "basemap.pmtiles", "pmtiles://{{DEM}}": "dem.pmtiles",
                         "{{GLYPHS}}": "fonts"},
        "files": files, "totalBytes": sum(f["bytes"] for f in files),
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    return manifest


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("tour", nargs="?", default=str(DEFAULT_TOUR))
    ap.add_argument("--out")
    ap.add_argument("--pad-km", type=float, default=2.0)
    ap.add_argument("--dem-maxzoom", type=int, default=14)
    ap.add_argument("--only", choices=["basemap", "dem", "glyphs", "style"], action="append",
                    help="run only these steps (repeatable); manifest is always rewritten")
    args = ap.parse_args()

    if not shutil.which("pmtiles"):
        sys.exit("needs the pmtiles CLI: brew install pmtiles")
    tour = json.loads(Path(args.tour).read_text(encoding="utf-8"))
    if tour.get("format") != "wander.tour":
        sys.exit(f"{args.tour}: not a wander.tour file")
    out = Path(args.out) if args.out else IOS / "Models/map" / tour["id"]
    out.mkdir(parents=True, exist_ok=True)
    bbox = tour_bbox(tour, args.pad_km)
    log(f"tour {tour['id']}: bbox {bbox} -> {out}")
    steps = set(args.only or ["basemap", "dem", "glyphs", "style"])

    if "basemap" in steps:
        step_basemap(bbox, out)
    if "dem" in steps:
        step_dem(bbox, out, args.dem_maxzoom)
    if "glyphs" in steps:
        step_glyphs(out)
    if "style" in steps:
        for theme, fn in (("light", "style.json"), ("dark", "style-dark.json")):
            (out / fn).write_text(json.dumps(build_style(theme, tour), indent=1, ensure_ascii=False) + "\n")
    m = write_manifest(tour, bbox, out, args.dem_maxzoom)
    log(f"done: {len(m['files'])} files, {m['totalBytes'] / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
