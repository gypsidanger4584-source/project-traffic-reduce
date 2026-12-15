"""Mark the left lane bus-only where OSM says so.

Only 경부고속도로 ways carry bus:lanes:conditional in this extract.
The first token is designated, which is the left lane in the driving direction.
SUMO lane index 0 is the right lane, so the highest index is that left lane.
The OSM condition is 07:00-21:00. The net permission is all day.
City arterials have no bus-lane tag here, so they are left unchanged.
Fragments under 4 lanes are skipped. The tag describes a multi-lane carriageway.
"""
import os
import re
import sys
import xml.etree.ElementTree as ET

SUMO_HOME = os.environ.get("SUMO_HOME", r"C:\Program Files\SUMO")
sys.path.append(os.path.join(SUMO_HOME, "tools"))
import sumolib

HERE = os.path.dirname(os.path.abspath(__file__))
OSM = os.path.join(HERE, "gangnam-yangjae.osm")
NET = os.path.join(HERE, "gangnam-yangjae.net.xml")


def bus_way_ids():
    ids = set()
    for _event, el in ET.iterparse(OSM, events=("end",)):
        if el.tag != "way":
            continue
        tags = {t.get("k"): t.get("v") for t in el.findall("tag")}
        raw = tags.get("bus:lanes:conditional", "")
        if raw.startswith("designated|") and tags.get("name") == "경부고속도로":
            ids.add(el.get("id"))
        el.clear()
    return ids


def target_lanes():
    way_ids = bus_way_ids()
    net = sumolib.net.readNet(NET, withInternal=False)
    lanes = []
    skipped = 0
    for edge in net.getEdges():
        eid = edge.getID()
        if eid.startswith(":"):
            continue
        base = eid.split("#")[0].split("-")[0]
        if base not in way_ids or edge.getName() != "경부고속도로":
            continue
        if edge.getLaneNumber() < 4:
            skipped += 1
            continue
        lanes.append(f"{eid}_{edge.getLaneNumber() - 1}")
    print(f"bus ways {len(way_ids)} lanes {len(lanes)} skipped_short {skipped}", flush=True)
    return lanes


def main():
    lanes = target_lanes()
    if "--apply" not in sys.argv:
        print("dry run", flush=True)
        return
    text = open(NET, encoding="utf-8").read()
    changed = 0
    for lane_id in lanes:
        pattern = re.compile(
            rf'(<lane id="{re.escape(lane_id)}" index="\d+" )(?:allow="[^"]*"|disallow="[^"]*")'
        )
        text, n = pattern.subn(r'\1allow="bus"', text, count=1)
        if n != 1:
            raise SystemExit(f"lane not patched: {lane_id}")
        changed += n
    tmp = NET + ".bus.tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    os.replace(tmp, NET)
    print(f"patched {changed}", flush=True)


if __name__ == "__main__":
    main()
