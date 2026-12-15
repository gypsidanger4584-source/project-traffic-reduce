"""Snap Seoul T-GIS signal heads inside the SUMO box onto net junctions.

Source CRS is EPSG:5186. A head becomes a traffic light when it is within
SNAP_M of a junction and it is a vehicle or pedestrian head. Warning-only
flashers (경보) are counted and not given a cycle program.
Existing OSM traffic lights stay. New ids go to netconvert --tls.set.
Cycle stays SUMO 90s until a C-ITS program is applied.
"""
import csv
import os
import subprocess
import sys
import xml.sax.saxutils
from collections import Counter, defaultdict

from pyproj import Transformer

SUMO_HOME = os.environ.get("SUMO_HOME", r"C:\Program Files\SUMO")
sys.path.append(os.path.join(SUMO_HOME, "tools"))
import sumolib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
CSV_PATH = os.path.join(ROOT, "data", "raw", "signals", "seoul-signals.csv")
NET = os.path.join(HERE, "gangnam-yangjae.net.xml")
OUT = os.path.join(HERE, "gangnam-yangjae.signaled.net.xml")
CFG = os.path.join(HERE, "tgis-signals.netccfg")
SNAP_M = 45.0
SOUTH, WEST, NORTH, EAST = 37.458, 126.982, 37.537, 127.072

VEHICLE = {
    "3색등", "4색등", "3색등(종형)", "4색등(종형)",
    "차량보조등3색", "차량보조등2색", "버스전용3색등",
}
PEDESTRIAN = {"보행등"}


def load_heads():
    transform = Transformer.from_crs("EPSG:5186", "EPSG:4326", always_xy=True)
    heads = []
    with open(CSV_PATH, encoding="cp949", newline="") as fh:
        for row in csv.DictReader(fh):
            lon, lat = transform.transform(float(row["X좌표"]), float(row["Y좌표"]))
            if SOUTH <= lat <= NORTH and WEST <= lon <= EAST:
                heads.append((lon, lat, row["신호등종류"]))
    return heads


def nearest(net, nodes, lon, lat):
    x, y = net.convertLonLat2XY(lon, lat)
    best = None
    best_d = None
    for node in nodes:
        nx, ny = node.getCoord()
        d = ((nx - x) ** 2 + (ny - y) ** 2) ** 0.5
        if best_d is None or d < best_d:
            best = node
            best_d = d
    return best, best_d


def main():
    heads = load_heads()
    print(f"inbox heads {len(heads)}", flush=True)
    net = sumolib.net.readNet(NET, withInternal=False)
    nodes = [n for n in net.getNodes() if n.getType() != "internal"]
    hits = defaultdict(list)
    unmatched = Counter()
    matched = Counter()
    for lon, lat, kind in heads:
        node, dist = nearest(net, nodes, lon, lat)
        if node is None or dist > SNAP_M or node.getType() == "dead_end":
            unmatched[kind] += 1
            continue
        hits[node.getID()].append(kind)
        matched[kind] += 1
    vehicle_nodes = []
    ped_only = 0
    for node_id, kinds in hits.items():
        if any(k in VEHICLE for k in kinds):
            vehicle_nodes.append(node_id)
        elif any(k in PEDESTRIAN for k in kinds):
            ped_only += 1
            vehicle_nodes.append(node_id)
    already = {n.getID() for n in nodes if n.getType() == "traffic_light"}
    new_ids = [i for i in vehicle_nodes if i not in already]
    print(f"snapped junctions {len(hits)} vehicle_or_ped {len(vehicle_nodes)} ped_only {ped_only}", flush=True)
    print(f"already_tls {len(already)} new {len(new_ids)}", flush=True)
    print(f"matched {sum(matched.values())} {dict(matched)}", flush=True)
    print(f"unmatched {sum(unmatched.values())} {dict(unmatched)}", flush=True)
    if "--apply" not in sys.argv:
        return
    joined = ",".join(xml.sax.saxutils.escape(i) for i in new_ids)
    cfg = f"""<configuration>
    <input>
        <sumo-net-file value="{NET}"/>
    </input>
    <output>
        <output-file value="{OUT}"/>
    </output>
    <tls_building>
        <tls.set value="{joined}"/>
        <tls.cycle.time value="90"/>
    </tls_building>
</configuration>
"""
    with open(CFG, "w", encoding="utf-8") as fh:
        fh.write(cfg)
    proc = subprocess.run([os.path.join(SUMO_HOME, "bin", "netconvert.exe"), "-c", CFG])
    if proc.returncode != 0:
        raise SystemExit(proc.returncode)
    os.replace(OUT, NET)
    os.remove(CFG)
    rebuilt = sumolib.net.readNet(NET, withInternal=False)
    lights = sum(1 for n in rebuilt.getNodes() if n.getType() == "traffic_light")
    print(f"traffic_light junctions {lights}", flush=True)


if __name__ == "__main__":
    main()
