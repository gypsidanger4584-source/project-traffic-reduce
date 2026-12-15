"""Unused. build-net.ps1 now snaps T-GIS heads (load-tgis-signals.py).

Put a traffic light on every real crossing in the net.

Kept: junctions OSM already marked as traffic lights.
Added: 3 or more incoming roads, and either one arterial
(trunk/primary/secondary) or two tertiary-or-higher roads.
Residential-only junctions stay unsigned.

The program is SUMO's static 90s cycle. Seoul phase timings are not in the data.
"""
import os
import subprocess
import sys
import xml.sax.saxutils

SUMO_HOME = os.environ.get("SUMO_HOME", r"C:\Program Files\SUMO")
sys.path.append(os.path.join(SUMO_HOME, "tools"))
import sumolib

HERE = os.path.dirname(os.path.abspath(__file__))
NET = os.path.join(HERE, "gangnam-yangjae.net.xml")
OUT = os.path.join(HERE, "gangnam-yangjae.signaled.net.xml")
CFG = os.path.join(HERE, "add-signals.netccfg")

ARTERIAL = {
    "highway.motorway", "highway.motorway_link",
    "highway.trunk", "highway.trunk_link",
    "highway.primary", "highway.primary_link",
    "highway.secondary", "highway.secondary_link",
}
MAJOR = ARTERIAL | {"highway.tertiary", "highway.tertiary_link"}


def incoming(node):
    return [e for e in node.getIncoming() if not e.getID().startswith(":")]


def wants_signal(node):
    if node.getType() == "dead_end":
        return False
    arms = incoming(node)
    if node.getType() == "traffic_light":
        return True
    arterial = [e for e in arms if e.getType() in ARTERIAL]
    major = [e for e in arms if e.getType() in MAJOR]
    return len(arms) >= 3 and (len(arterial) >= 1 or len(major) >= 2)


def main():
    net = sumolib.net.readNet(NET, withInternal=False)
    already_ids = [n.getID() for n in net.getNodes() if n.getType() == "traffic_light"]
    ids = [n.getID() for n in net.getNodes() if wants_signal(n) and n.getType() != "traffic_light"]
    print(f"add {len(ids)} keep_osm {len(already_ids)}", flush=True)
    joined = ",".join(xml.sax.saxutils.escape(i) for i in ids)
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
    netconvert = os.path.join(SUMO_HOME, "bin", "netconvert.exe")
    proc = subprocess.run([netconvert, "-c", CFG])
    if proc.returncode != 0:
        raise SystemExit(proc.returncode)
    os.replace(OUT, NET)
    os.remove(CFG)
    rebuilt = sumolib.net.readNet(NET, withInternal=False)
    lights = sum(1 for n in rebuilt.getNodes() if n.getType() == "traffic_light")
    print(f"traffic_light junctions {lights}", flush=True)


if __name__ == "__main__":
    main()
