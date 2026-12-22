#!/usr/bin/env python3
"""Draw the homepage's airport plans from the cells in indoor/.

The homepage explorer shows real floor plans, not illustrations. This script reads the
OpenStreetMap cells the apps already load and writes one compact SVG per airport to
assets/plans/. Run it by hand when a plan should be refreshed:

    python3 scripts/build_homepage_plans.py

Coordinates are metres from the frame's top left corner. Colours come from the page's CSS,
so the files carry class names only.

Floors are <g data-floor="N">, over terminal outlines shared by every floor. Anything else that
OpenStreetMap gives no floor is left out of those plans, since its floor isn't known. An airport
where that would drop many gates, or with one floor mapped, gets a single plan of all floors.
"""
import glob
import json
import math
import re
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "plans"
CELL = 0.006

# code: (centre lat, centre lon, frame width in metres, focus)
# Narrow screens show part of the frame and pan the rest. Focus is where they start: the share
# of the frame's width that sits in the middle of the screen.
AIRPORTS = {
    "ATL": (33.6407, -84.4312, 2400, 0.31),
    "LAX": (33.9429, -118.4028, 1900, 0.2),
    "ORD": (41.9766, -87.9024, 1530, 0.24),
    "DFW": (32.8990, -97.0403, 2700, 0.43),
    "MIA": (25.7952, -80.2790, 1900, 0.5),
    "MCO": (28.4289, -81.3076, 1720, 0.17),
    "TPA": (27.9780, -82.5353, 1600, 0.35),
    "JFK": (40.6440, -73.7822, 2500, 0.55),
    "LGA": (40.7738, -73.8722, 1500, 0.55),
    "EWR": (40.6920, -74.1770, 2050, 0.52),
}
ASPECT = 520 / 1200
MIN_DETAIL = 0.08
MAX_UNKNOWN_GATES = 0.25
HIDDEN = ' hidden=""'  # the page parses these files as XML, where an attribute needs a value

FOOD = {"restaurant", "fast_food", "cafe", "bar", "pub", "food_court", "ice_cream"}
FOOD_SHOPS = {"coffee", "bakery", "confectionery", "chocolate", "deli"}


def cells_near(lat, lon, metres):
    """Every element in the cells that touch the frame, once each."""
    dlat = metres / 111_320 + CELL
    dlon = dlat / math.cos(math.radians(lat))
    seen = {}
    for path in glob.glob(str(ROOT / "indoor" / "indoor_*.json")):
        row, col = map(int, re.findall(r"_(-?\d+)", path.rsplit("/", 1)[-1]))
        if abs(row * CELL - lat) < dlat and abs(col * CELL - lon) < dlon:
            for element in json.loads(Path(path).read_text())["elements"]:
                seen[(element["type"], element["id"])] = element
    return [seen[key] for key in sorted(seen)]


def rings(element):
    """Closed rings of a way or multipolygon, joining the relation's pieces end to end."""
    def points(geometry):
        return [(p["lat"], p["lon"]) for p in geometry or [] if p]

    if element["type"] == "way":
        ring = points(element.get("geometry"))
        return [ring] if len(ring) > 3 and ring[0] == ring[-1] else []
    pieces = [points(m.get("geometry")) for m in element.get("members", []) if m.get("role") in ("outer", "inner", "")]
    pieces = [p for p in pieces if len(p) > 1]
    closed = []
    while pieces:
        ring = pieces.pop(0)
        while ring[0] != ring[-1]:
            for i, piece in enumerate(pieces):
                if piece[0] == ring[-1]:
                    ring = ring + piece[1:]
                elif piece[-1] == ring[-1]:
                    ring = ring + piece[-2::-1]
                else:
                    continue
                pieces.pop(i)
                break
            else:
                break
        if ring[0] == ring[-1] and len(ring) > 3:
            closed.append(ring)
    return closed


def floors(tags):
    """Whole floors in a level tag such as "1", "0;1", "0,1" or "0-2"; None if untagged."""
    level = tags.get("level", "").strip()
    if not level:
        return None
    span = re.fullmatch(r"(-?\d+)\s*-\s*(-?\d+)", level)
    if span:
        low, high = sorted(map(int, span.groups()))
        return list(range(low, high + 1)) if high - low < 8 else []
    return sorted({int(float(v)) for v in re.split(r"[;,]", level) if re.fullmatch(r"\s*-?\d+(\.0)?\s*", v)})


def kind(tags):
    if tags.get("aeroway") == "gate":
        return "gate"
    if tags.get("aeroway") == "terminal":
        return "terminal"
    if tags.get("amenity") in FOOD or tags.get("shop") in FOOD_SHOPS or tags.get("room") == "restaurant":
        return "food"
    if tags.get("amenity") == "toilets" or tags.get("room") in ("bathroom", "toilet", "toilets"):
        return "restroom"
    if tags.get("shop") or tags.get("room") == "shop":
        return "shop"
    if tags.get("indoor") == "corridor":
        return "hall"
    if tags.get("indoor") in ("room", "area"):
        return "room"
    return None


def number(value):
    text = f"{value:.1f}".rstrip("0").rstrip(".")
    return "0" if text in ("-0", "") else text


def ring_path(ring):
    """Relative path rounded to decimetres; points under half a metre apart are merged."""
    kept = [ring[0]]
    for point in ring[1:-1]:
        if math.dist(point, kept[-1]) >= 0.5:
            kept.append(point)
    if len(kept) < 3:
        return ""
    x, y = (round(v, 1) for v in kept[0])
    out = [f"M{number(x)} {number(y)}l"]
    steps = []
    for px, py in kept[1:]:
        dx, dy = round(px - x, 1), round(py - y, 1)
        steps.append(f"{number(dx)} {number(dy)}")
        x, y = round(x + dx, 1), round(y + dy, 1)
    return (out[0] + " ".join(steps)).replace(" -", "-") + "z"


def spaced(marks, width):
    """The gate labels that fit: one that would sit on an earlier label, or be cut by the edge of
    the frame, keeps only its dot."""
    placed = []
    for x, y, ref in sorted(set(marks)):
        if not (width * 0.016 < x < width * 0.984 and width * 0.017 < y < width * (ASPECT - 0.003)):
            continue
        if all(abs(x - px) > width * 0.027 or abs(y - py) > width * 0.013 for px, py, _ in placed):
            placed.append((x, y, ref))
    return placed


def draw(code):
    lat0, lon0, width, focus = AIRPORTS[code]
    height = round(width * ASPECT)

    def project(point):
        east = (point[1] - lon0) * 111_320 * math.cos(math.radians(lat0))
        south = (lat0 - point[0]) * 111_320
        return east + width / 2, south + height / 2

    def inside(x, y, margin=0.0):
        return -margin <= x <= width + margin and -margin <= y <= height + margin

    shapes, dots, gates = {}, {}, {}
    for element in cells_near(lat0, lon0, width / 2):
        tags = element.get("tags", {})
        what = kind(tags)
        if not what:
            continue
        on = floors(tags)
        if what == "terminal":
            on = ["shared"]
        elif on is None:
            on = ["unknown"]
        if element["type"] == "node":
            x, y = project((element["lat"], element["lon"]))
            if not inside(x, y):
                continue
            for floor in on:
                if what == "gate":
                    if tags.get("ref"):
                        gates.setdefault(floor, []).append((round(x), round(y), tags["ref"].replace(";", "/")))
                elif what in ("food", "shop", "restroom"):
                    dots.setdefault((floor, what), []).append(f"M{round(x)} {round(y)}h0")
            continue
        path = ""
        for ring in rings(element):
            flat = [project(p) for p in ring]
            if any(inside(x, y, 40) for x, y in flat):
                path += ring_path(flat)
        if path and what != "gate":
            for floor in on:
                shapes.setdefault((floor, what), []).append(path)

    numbered = sorted(f for f in {f for f, _ in [*shapes, *dots]} | set(gates) if isinstance(f, int))
    order = ("terminal", "hall", "room", "shop", "food", "restroom")

    def layer(floor):
        out = [f'<path class="{k}" d="{"".join(shapes[(floor, k)])}"/>' for k in order if (floor, k) in shapes]
        out += [f'<path class="{k} dot" d="{"".join(dots[(floor, k)])}"/>' for k in order if (floor, k) in dots]
        if floor in gates:
            marks = "".join(f'<text x="{x}" y="{y}">{escape(ref)}</text>' for x, y, ref in spaced(gates[floor], width))
            points = "".join(f"M{x} {y}h0" for x, y, _ in sorted(set(gates[floor])))
            out.append(f'<g class="gate"><path class="dot" d="{points}"/>{marks}</g>')
        return "".join(out)

    # A stray lift or stairwell isn't worth a button: keep floors with real detail, and open on
    # the most detailed one.
    size = {f: len(layer(f)) for f in numbered}
    main = max(size, key=size.get)
    kept = [f for f in numbered if size[f] >= size[main] * MIN_DETAIL]
    unknown = len(gates.get("unknown", [])) / max(1, sum(map(len, gates.values())))
    if len(kept) > 1 and unknown <= MAX_UNKNOWN_GATES:
        body = layer("shared") + "".join(
            f'<g data-floor="{f}"{"" if f == main else HIDDEN}>{layer(f)}</g>' for f in kept)
    else:
        kept = "all"
        for store in (shapes, dots):
            for (floor, what), paths in list(store.items()):
                if floor not in ("merged", "shared"):
                    merged = store.setdefault(("merged", what), [])
                    merged += [p for p in paths if p not in merged]
        gates["merged"] = [g for marks in list(gates.values()) for g in marks]
        body = layer("shared") + layer("merged")
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" class="plan" viewBox="0 0 {width} {height}" data-focus="{focus}" preserveAspectRatio="xMidYMid slice" '
           f'style="--unit:{width / 1200:.3g}" role="img" aria-label="Airport floor plan">{body}</svg>\n')
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{code.lower()}.svg").write_text(svg)
    print(f"{code}: {len(svg) / 1024:.0f} KB, floors {kept}, {unknown:.0%} of gates without one")


if __name__ == "__main__":
    for airport in AIRPORTS:
        draw(airport)
