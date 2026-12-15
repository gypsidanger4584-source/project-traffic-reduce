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

SUMO_HOME = os.environ.get("SUMO_HOME", r"C:\Program Files\SUMO")
sys.path.append(os.path.join(SUMO_HOME, "tools"))
import sumolib

# Same box as build-net.ps1. South is Yangjae. North clears Olympic-daero (88).
# West covers Sinbanpo-ro. East covers Bongeunsa-ro and Hakdong-ro.
BBOX = {
    "south": 37.458,
    "west": 126.982,
    "north": 37.537,
    "east": 127.072,
}

HERE = os.path.dirname(os.path.abspath(__file__))
NET = os.path.join(HERE, "gangnam-yangjae.net.xml")
OUT_DIR = os.path.join(HERE, "..", "frontend", "public", "data")
ROADS_OUT = os.path.join(OUT_DIR, "roads.geojson")
JUNCTIONS_OUT = os.path.join(OUT_DIR, "junctions.geojson")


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


def write(path, features):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"type": "FeatureCollection", "features": features}, fh, ensure_ascii=False, separators=(",", ":"))


def main():
    net = sumolib.net.readNet(NET, withInternal=False)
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

    junctions = []
    for node in net.getNodes():
        if node.getType() == "internal":
            continue
        shape = node.getShape()
        if len(shape) < 3:
            continue
        ring = [lonlat(net, x, y) for x, y in shape]
        if ring[0] != ring[-1]:
            ring.append(ring[0])
        if not in_bbox(ring):
            continue
        linked = [
            edge
            for edge in list(node.getIncoming()) + list(node.getOutgoing())
            if not edge.getID().startswith(":")
        ]
        grade = "alley"
        for edge in linked:
            grade = max(grade, road_class(edge.getType() or ""), key=lambda name: CLASS_RANK[name])
        junctions.append(
            {
                "type": "Feature",
                "properties": {"id": node.getID(), "type": node.getType(), "roadClass": grade},
                "geometry": {"type": "Polygon", "coordinates": [ring]},
            }
        )

    write(ROADS_OUT, roads)
    write(JUNCTIONS_OUT, junctions)
    print(f"edges_in_bbox {len(edges)} paired {paired} road_features {len(roads)} junctions {len(junctions)}")
    print(f"roads {os.path.getsize(ROADS_OUT)} junctions {os.path.getsize(JUNCTIONS_OUT)}")


if __name__ == "__main__":
    main()
