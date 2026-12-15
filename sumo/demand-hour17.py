"""One SUMO hour at 2025-PM-MEDIAN hour-17 IN volumes.

Profile id 3. Volumes queried from Postgres on 2026-12-15.
Signal programs on this net are the 2026-12-14 17:00 C-ITS timings, so this
hour matches the lights. Hour 7 volumes stay in demand-hour7.py.
Each detector is snapped to the nearest same-name edge.
IN direction: northbound (higher Y) except D-34, which is eastbound (higher X).
Departures last 3600 s. The sim runs to 4500 s so late departures can finish.
Teleport is off. This is a baseline load, not a COOP comparison.
B-11 and B-16 are sinks and are not inserted as demand.
"""
import math
import os
import subprocess
import sys

SUMO_HOME = os.environ.get("SUMO_HOME", r"C:\Program Files\SUMO")
sys.path.append(os.path.join(SUMO_HOME, "tools"))

import sumolib

HERE = os.path.dirname(os.path.abspath(__file__))
NET = os.path.join(HERE, "gangnam-yangjae.net.xml")
ROU = os.path.join(HERE, "hour17.rou.xml")
TRIPINFO = os.path.join(HERE, "hour17.tripinfo.xml")
NET_OFFSET = (-322179.74, -4144193.41)

# code, street, lat, lon, vph, axis of IN travel
DETECTORS = [
    ("D-35", "강남대로", 37.49059, 127.03116, 1466, "y"),
    ("D-38", "언주로", 37.492009, 127.047969, 1649, "y"),
    ("D-37", "반포대로", 37.49624, 127.005554, 1798, "y"),
    ("B-17", "반포대로", 37.483905, 127.011416, 2253, "y"),
    ("D-34", "남부순환로", 37.476405, 127.00445, 2198, "x"),
]


def utm52(lat_deg, lon_deg):
    a = 6378137.0
    f = 1 / 298.257223563
    k0 = 0.9996
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    lon0 = math.radians(129.0)
    e2 = f * (2 - f)
    ep2 = e2 / (1 - e2)
    n = a / math.sqrt(1 - e2 * math.sin(lat) ** 2)
    t = math.tan(lat) ** 2
    c = ep2 * math.cos(lat) ** 2
    aa = (lon - lon0) * math.cos(lat)
    m = a * (
        (1 - e2 / 4 - 3 * e2**2 / 64 - 5 * e2**3 / 256) * lat
        - (3 * e2 / 8 + 3 * e2**2 / 32 + 45 * e2**3 / 1024) * math.sin(2 * lat)
        + (15 * e2**2 / 256 + 45 * e2**3 / 1024) * math.sin(4 * lat)
        - (35 * e2**3 / 3072) * math.sin(6 * lat)
    )
    x = k0 * n * (
        aa
        + (1 - t + c) * aa**3 / 6
        + (5 - 18 * t + t**2 + 72 * c - 58 * ep2) * aa**5 / 120
    ) + 500000.0
    y = k0 * (
        m
        + n
        * math.tan(lat)
        * (
            aa**2 / 2
            + (5 - t + 9 * c + 4 * c**2) * aa**4 / 24
            + (61 - 58 * t + t**2 + 600 * c - 330 * ep2) * aa**6 / 720
        )
    )
    return x + NET_OFFSET[0], y + NET_OFFSET[1]


def point_seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    len2 = dx * dx + dy * dy
    if len2 == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / len2))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def edge_dist(edge, x, y):
    shape = edge.getLanes()[0].getShape()
    best = 1e18
    for i in range(len(shape) - 1):
        ax, ay = shape[i][0], shape[i][1]
        bx, by = shape[i + 1][0], shape[i + 1][1]
        best = min(best, point_seg_dist(x, y, ax, ay, bx, by))
    return best


def mean_coord(edge, axis):
    shape = edge.getLanes()[0].getShape()
    vals = [p[1] if axis == "y" else p[0] for p in shape]
    return sum(vals) / len(vals)


def passenger_ok(edge):
    return any(lane.allows("passenger") for lane in edge.getLanes())


def reachable(start):
    seen = {start.getID()}
    queue = [start]
    found = []
    while queue:
        cur = queue.pop()
        for nxt in cur.getOutgoing():
            nid = nxt.getID()
            if nid in seen or nid.startswith(":"):
                continue
            seen.add(nid)
            queue.append(nxt)
            found.append(nxt)
    return found


def choose(net, code, street, lat, lon, axis):
    x, y = utm52(lat, lon)
    named = [
        e
        for e in net.getEdges()
        if e.getName() == street and passenger_ok(e) and not e.getID().startswith(":")
    ]
    if not named:
        raise SystemExit(f"{code}: no edge named {street}")
    start = min(named, key=lambda e: edge_dist(e, x, y))
    snap = edge_dist(start, x, y)
    start_c = mean_coord(start, axis)
    pool = [e for e in reachable(start) if e.getName() == street]
    ahead = [e for e in pool if mean_coord(e, axis) > start_c + 150]
    if not ahead:
        raise SystemExit(f"{code}: no {street} edge ahead on axis {axis}")
    dest = max(ahead, key=lambda e: mean_coord(e, axis))
    print(
        f"{code} vph snap={snap:.0f}m from={start.getID()} to={dest.getID()} "
        f"axis={axis} start={start_c:.0f} dest={mean_coord(dest, axis):.0f} xy={x:.0f},{y:.0f}",
        flush=True,
    )
    return start.getID(), dest.getID()


def write_routes(pairs):
    lines = [
        "<routes>",
        '    <vType id="car" vClass="passenger"/>',
    ]
    for code, vph, frm, to in pairs:
        lines.append(
            f'    <flow id="{code}" type="car" begin="0" end="3600" vehsPerHour="{vph}" '
            f'from="{frm}" to="{to}" departLane="best" departSpeed="max"/>'
        )
    lines.append("</routes>")
    with open(ROU, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")


def main():
    net = sumolib.net.readNet(NET, withInternal=False)
    pairs = []
    for code, street, lat, lon, vph, axis in DETECTORS:
        frm, to = choose(net, code, street, lat, lon, axis)
        pairs.append((code, vph, frm, to))
    write_routes(pairs)
    if "--prepare" in sys.argv:
        print(f"wrote {ROU}", flush=True)
        return
    sumo = os.path.join(SUMO_HOME, "bin", "sumo.exe")
    cmd = [
        sumo,
        "-n", NET,
        "-r", ROU,
        "--begin", "0",
        "--end", "4500",
        "--time-to-teleport", "-1",
        "--duration-log.statistics",
        "--tripinfo-output", TRIPINFO,
        "--no-step-log",
    ]
    print("sumo start", flush=True)
    proc = subprocess.run(cmd)
    if proc.returncode != 0:
        raise SystemExit(proc.returncode)


if __name__ == "__main__":
    main()
