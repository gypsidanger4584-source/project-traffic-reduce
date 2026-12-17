"""Export the SUMO net as two GeoJSON files for the map.

roads.geojson: one line per carriageway. Opposite edges become one line.
Direction fields are arrays in the same order: first is the kept direction,
second is the reverse when the road is bidirectional.
speed is SUMO m/s.

junctions.geojson: junction polygons, to close the gap between edge ends.

Change BBOX to move the analysis window. Edges with no point inside it are dropped.
"""
import json
import math
import os
import sys
import time
from collections import defaultdict

SUMO_HOME = os.environ.get("SUMO_HOME", r"C:\Program Files\SUMO")
sys.path.append(os.path.join(SUMO_HOME, "tools"))
import sumolib

# Union of the 11 Seoul districts south of the Han (Nominatim bounding boxes, 2026-12-16).
# The south-map extract is the district polygons. This rectangle only keeps edges from being dropped.
# PTR_NET overrides the file. build-south-map.ps1 points it at seoul-south.net.xml.
BBOX = {
    "south": 37.428,
    "west": 126.764,
    "north": 37.606,
    "east": 127.184,
}

SIMPLIFY_M = 0.4
CLUSTER_GAP_M = 8.0
AREA_WARN_M2 = 20000

HERE = os.path.dirname(os.path.abspath(__file__))
_PREFERRED = os.path.join(HERE, "seoul-south.net.xml")
_FALLBACK = os.path.join(HERE, "gangnam-yangjae.net.xml")
NET = os.environ.get("PTR_NET") or (_PREFERRED if os.path.exists(_PREFERRED) else _FALLBACK)
OUT_DIR = os.path.join(HERE, "..", "frontend", "public", "data")
ROADS_OUT = os.path.join(OUT_DIR, "roads.geojson")
JUNCTIONS_OUT = os.path.join(OUT_DIR, "junctions.geojson")
LANES_OUT = os.path.join(OUT_DIR, "lanes.geojson")
BUS_OUT = os.path.join(OUT_DIR, "bus-lanes.geojson")
CROSSINGS_OUT = os.path.join(OUT_DIR, "crossings.geojson")
STOPLINES_OUT = os.path.join(OUT_DIR, "stoplines.geojson")
# Crossing/walkingArea tags are absent in seoul-south.net.xml. Leave this off so we do not invent stripes.
GUESS_CROSSWALKS = False


def lonlat(net, x, y):
    lon, lat = net.convertXY2LonLat(x, y)
    return [round(lon, 6), round(lat, 6)]


def in_bbox(coords):
    for lon, lat in coords:
        if BBOX["west"] <= lon <= BBOX["east"] and BBOX["south"] <= lat <= BBOX["north"]:
            return True
    return False


def edge_coords(net, edge):
    return [lonlat(net, x, y) for x, y in edge.getShape()]


def cumul(coords):
    dist = [0.0]
    for i in range(1, len(coords)):
        dist.append(dist[-1] + math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1]))
    return dist


def point_at(coords, dist, target):
    if target <= 0:
        return coords[0]
    if target >= dist[-1]:
        return coords[-1]
    for i in range(1, len(dist)):
        if dist[i] >= target:
            span = dist[i] - dist[i - 1]
            t = 0 if span == 0 else (target - dist[i - 1]) / span
            return [
                coords[i - 1][0] + t * (coords[i][0] - coords[i - 1][0]),
                coords[i - 1][1] + t * (coords[i][1] - coords[i - 1][1]),
            ]
    return coords[-1]


def resample(coords, count):
    dist = cumul(coords)
    if dist[-1] == 0:
        return [coords[0][:] for _ in range(count)]
    return [point_at(coords, dist, dist[-1] * i / (count - 1)) for i in range(count)]


def centerline(forward, backward):
    count = max(len(forward), len(backward), 2)
    a = resample(forward, count)
    b = resample(list(reversed(backward)), count)
    return [[round((p[0] + q[0]) / 2, 6), round((p[1] + q[1]) / 2, 6)] for p, q in zip(a, b)]


def direction(edge):
    return {
        "edge_id": edge.getID(),
        "type": edge.getType() or "",
        "priority": edge.getPriority(),
        "speed": edge.getSpeed(),
        "numLanes": edge.getLaneNumber(),
        "name": edge.getName() or "",
    }


CLASS_RANK = {"alley": 0, "local": 1, "arterial": 2}
ARTERIAL = {"motorway", "trunk", "primary", "secondary"}
ALLEY = {"residential", "living_street", "unclassified"}


def road_class(edge_type):
    base = (edge_type or "").removeprefix("highway.").split("_link")[0]
    if base in ALLEY:
        return "alley"
    if base in ARTERIAL:
        return "arterial"
    return "local"


def best_class(dirs):
    return max((road_class(d["type"]) for d in dirs), key=lambda name: CLASS_RANK[name])


def feature(coords, dirs):
    names = [d["name"] for d in dirs if d["name"]]
    edge_ids = [d["edge_id"] for d in dirs]
    return {
        "type": "Feature",
        "id": "|".join(edge_ids),
        "properties": {
            "edge_id": edge_ids,
            "type": [d["type"] for d in dirs],
            "priority": [d["priority"] for d in dirs],
            "speed": [d["speed"] for d in dirs],
            "numLanes": [d["numLanes"] for d in dirs],
            "name": max(names, key=len) if names else "",
            "isBidirectional": len(dirs) == 2,
            "roadClass": best_class(dirs),
        },
        "geometry": {"type": "LineString", "coordinates": coords},
    }


def opposite(a, b):
    return a.getFromNode().getID() == b.getToNode().getID() and a.getToNode().getID() == b.getFromNode().getID()


def require_shapely():
    try:
        from shapely.geometry import LineString, Polygon
        from shapely.ops import unary_union
        from shapely.strtree import STRtree
    except ImportError as exc:
        raise SystemExit("shapely가 없다. pip install shapely") from exc
    return LineString, Polygon, unary_union, STRtree


def ring_lonlat(net, coords):
    ring = [lonlat(net, x, y) for x, y in coords]
    if len(ring) < 4:
        return None
    if ring[0] != ring[-1]:
        ring.append(ring[0])
    return ring


def geom_lonlat(net, geom):
    kind = geom.geom_type
    if kind == "Polygon":
        outer = ring_lonlat(net, list(geom.exterior.coords))
        if outer is None:
            return None
        holes = []
        for hole in geom.interiors:
            converted = ring_lonlat(net, list(hole.coords))
            if converted is not None:
                holes.append(converted)
        return {"type": "Polygon", "coordinates": [outer, *holes]}
    if kind == "MultiPolygon":
        parts = []
        for part in geom.geoms:
            converted = geom_lonlat(net, part)
            if converted is not None:
                parts.append(converted["coordinates"])
        if not parts:
            return None
        return {"type": "MultiPolygon", "coordinates": parts}
    if kind == "GeometryCollection":
        polygons = [part for part in geom.geoms if part.geom_type in ("Polygon", "MultiPolygon")]
        if not polygons:
            return None
        return geom_lonlat(net, polygons[0] if len(polygons) == 1 else unary_union_polygons(polygons))
    return None


def unary_union_polygons(polygons):
    _, _, unary_union, _ = require_shapely()
    return unary_union(polygons)


def seal(geom):
    closed = geom.buffer(CLUSTER_GAP_M / 2, join_style="round", cap_style="round").buffer(
        -CLUSTER_GAP_M / 2, join_style="round", cap_style="round"
    )
    return closed if not closed.is_empty else geom


def build_junctions(net):
    LineString, Polygon, unary_union, STRtree = require_shapely()
    started = time.perf_counter()
    shapes = {}
    grades = {}
    types = {}
    for node in net.getNodes():
        if node.getType() == "internal":
            continue
        raw = node.getShape()
        if len(raw) < 3:
            continue
        poly = Polygon(raw)
        if not poly.is_valid:
            poly = poly.buffer(0)
        if poly.is_empty:
            continue
        cx, cy = poly.centroid.x, poly.centroid.y
        if not in_bbox([lonlat(net, cx, cy)]):
            continue
        shapes[node.getID()] = poly
        types[node.getID()] = node.getType()
        linked = [
            edge
            for edge in list(node.getIncoming()) + list(node.getOutgoing())
            if not edge.getID().startswith(":")
        ]
        grade = "alley"
        for edge in linked:
            grade = max(grade, road_class(edge.getType() or ""), key=lambda name: CLASS_RANK[name])
        grades[node.getID()] = grade

    lanes = defaultdict(list)
    internal_edges = 0
    linked_junctions = 0
    for edge in net.getEdges():
        if not edge.getID().startswith(":"):
            continue
        internal_edges += 1
        start = edge.getFromNode().getID()
        end = edge.getToNode().getID()
        if start != end and start in shapes and end in shapes:
            linked_junctions += 1
        owner = start if start in shapes else end
        if owner not in shapes:
            continue
        for lane in edge.getLanes():
            pts = [(x, y) for x, y in lane.getShape()]
            if len(pts) < 2:
                continue
            width = lane.getWidth() or 3.2
            lanes[owner].append((pts, width / 2))

    dissolved = {}
    for node_id, poly in shapes.items():
        parts = [poly]
        for pts, radius in lanes.get(node_id, []):
            parts.append(LineString(pts).buffer(radius, cap_style="round", join_style="round", quad_segs=6))
        merged = unary_union(parts) if len(parts) > 1 else poly
        merged = merged.simplify(SIMPLIFY_M, preserve_topology=True)
        if not merged.is_valid:
            merged = merged.buffer(0)
        if not merged.is_empty:
            dissolved[node_id] = merged

    parent = {node_id: node_id for node_id in dissolved}

    def find(node_id):
        while parent[node_id] != node_id:
            parent[node_id] = parent[parent[node_id]]
            node_id = parent[node_id]
        return node_id

    def unite(left, right):
        left, right = find(left), find(right)
        if left != right:
            parent[right] = left

    for edge in net.getEdges():
        if not edge.getID().startswith(":"):
            continue
        start = edge.getFromNode().getID()
        end = edge.getToNode().getID()
        if start in dissolved and end in dissolved and start != end:
            unite(start, end)

    ids = list(dissolved)
    geoms = [dissolved[node_id] for node_id in ids]
    tree = STRtree(geoms)
    for index, geom in enumerate(geoms):
        hits = tree.query(geom.buffer(CLUSTER_GAP_M))
        for other in hits:
            other = int(other)
            if other == index:
                continue
            if geom.distance(geoms[other]) <= CLUSTER_GAP_M:
                unite(ids[index], ids[other])

    groups = defaultdict(list)
    for node_id in dissolved:
        groups[find(node_id)].append(node_id)

    features = []
    big = []
    multi = 0
    for members in groups.values():
        geom = unary_union([dissolved[node_id] for node_id in members]) if len(members) > 1 else dissolved[members[0]]
        geom = seal(geom).simplify(SIMPLIFY_M, preserve_topology=True)
        if geom.is_empty:
            continue
        area = geom.area
        if area > AREA_WARN_M2:
            big.append((round(area), members[0], len(members)))
        if len(members) > 1:
            multi += 1
        geometry = geom_lonlat(net, geom)
        if geometry is None:
            continue
        grade = max((grades[node_id] for node_id in members), key=lambda name: CLASS_RANK[name])
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "id": members[0] if len(members) == 1 else "|".join(sorted(members)),
                    "type": types[members[0]],
                    "roadClass": grade,
                    "members": len(members),
                },
                "geometry": geometry,
            }
        )
    elapsed = time.perf_counter() - started
    big.sort(reverse=True)
    print(f"junction_build_s {elapsed:.1f} internal_edges {internal_edges} internal_links {linked_junctions}")
    print(f"junction_nodes {len(dissolved)} junction_features {len(features)} clusters {multi}")
    print(f"big_junctions {len(big)} threshold_m2 {AREA_WARN_M2}")
    for area, node_id, count in big:
        print(f"big {area} m2 members {count} {node_id}")
    return features


def allow_text(lane):
    perms = lane.getPermissions() or []
    if isinstance(perms, str):
        names = [part for part in perms.split() if part]
    else:
        names = sorted(str(part) for part in perms)
    return " ".join(names)


def lane_feature(net, lane, kind):
    coords = [lonlat(net, x, y) for x, y in lane.getShape()]
    if len(coords) < 2:
        return None
    allow = allow_text(lane)
    names = set(allow.split())
    return {
        "type": "Feature",
        "properties": {
            "laneId": lane.getID(),
            "edgeId": lane.getEdge().getID(),
            "index": lane.getIndex(),
            "width": round(float(lane.getWidth() or 0), 2),
            "allow": allow,
            "bus": "bus" in names and "passenger" not in names,
            "type": kind,
        },
        "geometry": {"type": "LineString", "coordinates": coords},
    }


def stop_feature(net, lane):
    shape = list(lane.getShape())
    if len(shape) < 2:
        return None
    x1, y1 = shape[-2]
    x2, y2 = shape[-1]
    dx, dy = x2 - x1, y2 - y1
    length = math.hypot(dx, dy) or 1.0
    half = float(lane.getWidth() or 3.2) / 2
    px, py = -dy / length * half, dx / length * half
    return {
        "type": "Feature",
        "properties": {
            "laneId": lane.getID(),
            "edgeId": lane.getEdge().getID(),
            "index": lane.getIndex(),
            "width": round(half * 2, 2),
        },
        "geometry": {
            "type": "LineString",
            "coordinates": [lonlat(net, x2 - px, y2 - py), lonlat(net, x2 + px, y2 + py)],
        },
    }


def build_lane_layers(net, edges):
    lanes = []
    stops = []
    internal = 0
    sample = []
    seen = {edge.getID() for edge in edges}
    for edge in edges:
        for lane in edge.getLanes():
            feature = lane_feature(net, lane, "plain")
            if feature is None:
                continue
            lanes.append(feature)
            stop = stop_feature(net, lane)
            if stop is not None:
                stops.append(stop)
    for edge in net.getEdges():
        if not edge.getID().startswith(":"):
            continue
        internal += 1
        if len(sample) >= 400:
            continue
        lane = edge.getLanes()[0] if edge.getLanes() else None
        if lane is None:
            continue
        feature = lane_feature(net, lane, "internal")
        if feature is not None:
            sample.append(feature)
    print(f"plain_lanes {len(lanes)} plain_edges {len(seen)} internal_edges_skipped {internal}")
    if sample:
        blob = json.dumps(sample, ensure_ascii=False, separators=(",", ":"))
        estimate = int(len(blob) / len(sample) * internal)
        print(f"internal_lane_file_estimate_bytes {estimate} sample {len(sample)}")
        print("internal lanes omitted from lanes.geojson: estimate is too large for the map and for git. pmtiles later.")
    return lanes, stops


def crossing_features(net):
    if not GUESS_CROSSWALKS:
        print("crossings 0 walking_areas 0 guess off")
        return []
    features = []
    for node in net.getNodes():
        for name in ("getCrossings", "getWalkingAreas"):
            getter = getattr(node, name, None)
            if getter is None:
                continue
            for item in getter():
                shape = getattr(item, "getShape", lambda: [])()
                coords = [lonlat(net, x, y) for x, y in shape]
                if len(coords) < 2:
                    continue
                features.append(
                    {
                        "type": "Feature",
                        "properties": {"id": getattr(item, "getID", lambda: "")(), "kind": name},
                        "geometry": {"type": "LineString", "coordinates": coords},
                    }
                )
    return features


def write(path, features):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"type": "FeatureCollection", "features": features}, fh, ensure_ascii=False, separators=(",", ":"))


def main():
    net = sumolib.net.readNet(NET, withInternal=True)
    edges = []
    for edge in net.getEdges():
        if edge.getID().startswith(":"):
            continue
        coords = edge_coords(net, edge)
        if len(coords) < 2 or not in_bbox(coords):
            continue
        edges.append(edge)

    groups = {}
    for edge in edges:
        key = tuple(sorted((edge.getFromNode().getID(), edge.getToNode().getID())))
        groups.setdefault(key, []).append(edge)

    roads = []
    paired = 0
    for group in groups.values():
        pending = list(group)
        while pending:
            edge = pending.pop()
            match = next((other for other in pending if opposite(edge, other)), None)
            if match is None:
                roads.append(feature(edge_coords(net, edge), [direction(edge)]))
                continue
            pending.remove(match)
            paired += 1
            roads.append(
                feature(
                    centerline(edge_coords(net, edge), edge_coords(net, match)),
                    [direction(edge), direction(match)],
                )
            )

    junctions = build_junctions(net)
    lanes, stops = build_lane_layers(net, edges)
    crossings = crossing_features(net)

    write(ROADS_OUT, roads)
    write(JUNCTIONS_OUT, junctions)
    write(LANES_OUT, lanes)
    write(BUS_OUT, [feature for feature in lanes if feature["properties"]["bus"]])
    write(CROSSINGS_OUT, crossings)
    write(STOPLINES_OUT, stops)
    print(f"edges_in_bbox {len(edges)} paired {paired} road_features {len(roads)} junctions {len(junctions)}")
    print(
        f"roads {os.path.getsize(ROADS_OUT)} junctions {os.path.getsize(JUNCTIONS_OUT)} "
        f"lanes {os.path.getsize(LANES_OUT)} crossings {os.path.getsize(CROSSINGS_OUT)} stoplines {os.path.getsize(STOPLINES_OUT)}"
    )


if __name__ == "__main__":
    main()
