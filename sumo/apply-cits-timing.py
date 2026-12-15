"""Replace matched SUMO signal programs with 2026-12-14 17:00 KST C-ITS timings.

C-ITS rows are remaining time in 0.1 s, plus the movement state.
Green length is the remaining time at the sample where straight (or left) becomes allowed.
Cycle is the gap between those green starts. Sim second 0 is 17:00 KST.
Hour 7 in the same file is about one sample a minute, so it is not used.
Junctions with no C-ITS match keep the SUMO 90 s program.
"""
import csv
import math
import os
import re
import statistics
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from pyproj import Transformer

SUMO_HOME = os.environ.get("SUMO_HOME", r"C:\Program Files\SUMO")
sys.path.append(os.path.join(SUMO_HOME, "tools"))
import sumolib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
RAW = os.path.join(ROOT, "data", "raw", "signals")
MAP_CSV = os.path.join(RAW, "v2xCrossroadMapInformation.csv")
CITS_CSV = os.path.join(RAW, "cits-inbox.csv")
NET = os.path.join(HERE, "gangnam-yangjae.net.xml")
AUDIT = os.path.join(HERE, "cits-hour17.csv")
SOUTH, WEST, NORTH, EAST = 37.458, 126.982, 37.537, 127.072
MATCH_M = 50.0
T0 = datetime(2026, 12, 14, 17, 0, 0, tzinfo=timezone(timedelta(hours=9))).timestamp()

GREEN = {"protected-Movement-Allowed", "permissive-Movement-Allowed"}
YELLOW = {"protected-clearance", "permissive-clearance"}
RED = {"stop-And-Remain"}
APPROACHES = ("NT", "ET", "ST", "WT")
AXIS = {"NT": "NS", "ST": "NS", "ET": "EW", "WT": "EW"}
LOGIC_RE = re.compile(
    r'<tlLogic id="([^"]+)" type="static" programID="0" offset="[^"]*">.*?</tlLogic>',
    re.S,
)
PHASE_RE = re.compile(r'<phase duration="(\d+)"\s+state="([^"]+)"/>')


def median(values):
    if not values:
        return None
    return statistics.median(values)


def inbox_intersections():
    rows = []
    with open(MAP_CSV, encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            lat = row["MAP_CTPT_INT_LAT"].strip()
            lon = row["MAP_CTPT_INT_LOT"].strip()
            if not lat or not lon:
                continue
            lat_f, lon_f = float(lat), float(lon)
            if SOUTH <= lat_f <= NORTH and WEST <= lon_f <= EAST:
                rows.append((row["ITST_ID"].strip(), row["ITST_NM"].strip(), lon_f, lat_f))
    return rows


def load_hour17():
    by_id = defaultdict(list)
    with open(CITS_CSV, encoding="utf-8", newline="") as fh:
        for row in csv.DictReader(fh):
            if row["TRSM_HR"] == "17":
                by_id[row["ITST_ID"]].append(row)
    for rows in by_id.values():
        rows.sort(key=lambda r: int(r["TRSM_UTC_TIME"]))
    return by_id


def movement_times(samples, approach, movement):
    state_key = f"{approach}_{movement}_STAT_NM"
    rem_key = f"{approach}_{movement}_RMDR_CS"
    greens = []
    yellows = []
    starts = []
    prev = None
    for row in samples:
        state = row[state_key]
        if state in GREEN:
            kind = "green"
        elif state in YELLOW:
            kind = "yellow"
        elif state in RED:
            kind = "red"
        else:
            prev = None
            continue
        if kind != prev and kind in ("green", "yellow"):
            rem = row[rem_key]
            if rem:
                sec = float(rem) / 10.0
                if kind == "green" and 8.0 <= sec <= 150.0:
                    greens.append(sec)
                    starts.append(int(row["TRSM_UTC_TIME"]) / 1000.0)
                elif kind == "yellow" and 2.0 <= sec <= 8.0:
                    yellows.append(sec)
        prev = kind
    cycles = []
    for a, b in zip(starts, starts[1:]):
        gap = b - a
        if 40.0 <= gap <= 240.0:
            cycles.append(gap)
    if len(greens) < 3:
        greens = []
        starts = []
    return greens, yellows, starts


def measure(samples):
    straight = {}
    left = {}
    yellows = []
    cycles = []
    for approach in APPROACHES:
        greens, yel, starts = movement_times(samples, approach, "STSG")
        left_g, left_y, _ = movement_times(samples, approach, "LTSG")
        if greens:
            straight[approach] = median(greens)
        if left_g:
            left[approach] = median(left_g)
        yellows.extend(yel)
        yellows.extend(left_y)
        if len(starts) >= 4:
            gaps = [b - a for a, b in zip(starts, starts[1:]) if 40.0 <= b - a <= 240.0]
            if gaps:
                cycles.append(median(gaps))
    return {
        "straight": straight,
        "left": left,
        "yellow": median(yellows),
        "cycle": median(cycles) if cycles else None,
    }


def approach_of(edge, junction_xy):
    fx, fy = edge.getFromNode().getCoord()
    jx, jy = junction_xy
    dx, dy = fx - jx, fy - jy
    if abs(dy) >= abs(dx):
        return "NT" if dy > 0 else "ST"
    return "ET" if dx > 0 else "WT"


def is_straight(in_edge, out_edge):
    fx, fy = in_edge.getFromNode().getCoord()
    tx, ty = in_edge.getToNode().getCoord()
    ox, oy = out_edge.getFromNode().getCoord()
    dx, dy = out_edge.getToNode().getCoord()
    in_ang = math.atan2(tx - fx, ty - fy)
    out_ang = math.atan2(dx - ox, dy - oy)
    delta = (out_ang - in_ang + math.pi) % (2 * math.pi) - math.pi
    return abs(delta) < 0.7


def link_table(tls, junction_xy):
    table = []
    for in_lane, out_lane, link_index in tls.getConnections():
        table.append(
            (
                link_index,
                approach_of(in_lane.getEdge(), junction_xy),
                is_straight(in_lane.getEdge(), out_lane.getEdge()),
            )
        )
    return table


def phase_axes(state, links, straight):
    axes = set()
    for index, approach, is_str in links:
        if index >= len(state):
            continue
        if state[index] in "Gg" and is_str == straight:
            axes.add(AXIS[approach])
    return axes


def phase_approaches(state, links, straight):
    found = set()
    for index, approach, is_str in links:
        if index >= len(state):
            continue
        if state[index] in "Gg" and is_str == straight:
            found.add(approach)
    return found


def choose_duration(state, links, measured):
    if "G" in state or "g" in state:
        for straight, table in ((True, measured["straight"]), (False, measured["left"])):
            apps = phase_approaches(state, links, straight)
            axes = phase_axes(state, links, straight)
            if not apps or len(axes) != 1:
                continue
            vals = [table[a] for a in apps if a in table]
            if vals:
                return max(8, min(150, int(round(median(vals))))), True
        return None, False
    if "y" in state and measured["yellow"] is not None:
        return max(2, min(6, int(round(measured["yellow"])))), True
    return None, False


def nearest_sample(samples, t0):
    best = None
    best_dt = None
    for row in samples:
        dt = int(row["TRSM_UTC_TIME"]) / 1000.0 - t0
        if best_dt is None or abs(dt) < abs(best_dt):
            best = row
            best_dt = dt
    return best, best_dt


def state_sets(row):
    green = set()
    yellow = set()
    red = {}
    remain = {}
    yellow_remain = {}
    for approach in APPROACHES:
        state = row[f"{approach}_STSG_STAT_NM"]
        rem = row[f"{approach}_STSG_RMDR_CS"]
        sec = float(rem) / 10.0 if rem else None
        if state in GREEN:
            green.add(approach)
            if sec is not None:
                remain[approach] = sec
        elif state in YELLOW:
            yellow.add(approach)
            if sec is not None:
                yellow_remain[approach] = sec
        elif state in RED and sec is not None:
            red[approach] = sec
    return green, yellow, red, remain, yellow_remain


def matching_phase(phases, links, wanted, red_now, marker):
    found = None
    for index, (duration, state) in enumerate(phases):
        if marker == "G":
            apps = phase_approaches(state, links, True)
            if not wanted or not wanted <= apps or apps & red_now:
                continue
        else:
            apps = set()
            for link_index, approach, _is_str in links:
                if link_index < len(state) and state[link_index] == "y":
                    apps.add(approach)
            if not wanted or not wanted <= apps:
                continue
        if found is None or duration > found[1][0]:
            found = (index, (duration, state), apps)
    return found


def offset_at_t0(phases, phase_index, elapsed, dt):
    pos = elapsed - dt
    idx = phase_index
    guard = 0
    n = len(phases)
    while pos < 0 and guard < n * 4:
        idx = (idx - 1) % n
        pos += phases[idx][0]
        guard += 1
    while pos >= phases[idx][0] and guard < n * 8:
        pos -= phases[idx][0]
        idx = (idx + 1) % n
        guard += 1
    acc = sum(phases[i][0] for i in range(idx)) + pos
    total = sum(d for d, _ in phases)
    if total <= 0:
        return 0
    return int(round(acc)) % int(total)


def render(tls_id, offset, phases):
    lines = [f'    <tlLogic id="{tls_id}" type="static" programID="0" offset="{offset}">']
    for duration, state in phases:
        lines.append(f'        <phase duration="{duration}" state="{state}"/>')
    lines.append("    </tlLogic>")
    return "\n".join(lines)


def main():
    net = sumolib.net.readNet(NET, withInternal=False)
    tls_by_id = {t.getID(): t for t in net.getTrafficLights()}
    nodes = {n.getID(): n for n in net.getNodes()}
    intersections = inbox_intersections()
    hour17 = load_hour17()
    pairs = []
    for itst_id, name, lon, lat in intersections:
        if itst_id not in hour17:
            continue
        x, y = net.convertLonLat2XY(lon, lat)
        best_id = None
        best_d = None
        for tls_id, tls in tls_by_id.items():
            node = nodes.get(tls_id)
            if node is None:
                continue
            nx, ny = node.getCoord()
            dist = math.hypot(nx - x, ny - y)
            if best_d is None or dist < best_d:
                best_id = tls_id
                best_d = dist
        if best_id is not None and best_d <= MATCH_M:
            pairs.append((best_d, itst_id, name, best_id))
    pairs.sort()
    used_tls = set()
    used_itst = set()
    matched = []
    for dist, itst_id, name, tls_id in pairs:
        if tls_id in used_tls or itst_id in used_itst:
            continue
        used_tls.add(tls_id)
        used_itst.add(itst_id)
        matched.append((itst_id, name, tls_id, dist))
    print(f"cits intersections in box with hour17 {len(hour17)} matched {len(matched)}", flush=True)

    text = open(NET, encoding="utf-8").read()
    blocks = {m.group(1): m for m in LOGIC_RE.finditer(text)}
    audit_rows = []
    updated = 0
    offset_set = 0
    replacements = []
    for itst_id, name, tls_id, dist in matched:
        measured = measure(hour17[itst_id])
        block = blocks.get(tls_id)
        node = nodes.get(tls_id)
        if block is None or node is None:
            continue
        phases = [(int(d), s) for d, s in PHASE_RE.findall(block.group(0))]
        links = link_table(tls_by_id[tls_id], node.getCoord())
        new_phases = []
        changed = False
        for duration, state in phases:
            new_d, did = choose_duration(state, links, measured)
            if did and new_d != duration:
                changed = True
                new_phases.append((new_d, state))
            else:
                new_phases.append((duration, state))
        offset = 0
        sample, dt = nearest_sample(hour17[itst_id], T0)
        if sample is not None and dt is not None and abs(dt) <= 180.0:
            green_now, yellow_now, red, remain, yellow_remain = state_sets(sample)
            red_now = set(red)
            hit = None
            elapsed = None
            if green_now:
                hit = matching_phase(new_phases, links, green_now, red_now, "G")
                if hit is not None:
                    apps = hit[2]
                    left = [remain[a] for a in apps if a in remain]
                    if left:
                        elapsed = hit[1][0] - median(left)
            elif yellow_now:
                hit = matching_phase(new_phases, links, yellow_now, red_now, "y")
                if hit is not None:
                    left = [yellow_remain[a] for a in hit[2] if a in yellow_remain]
                    if left:
                        elapsed = hit[1][0] - median(left)
            elif red:
                nxt = min(red, key=red.get)
                hit = matching_phase(new_phases, links, {nxt}, set(), "G")
                if hit is not None:
                    # red remain is time until this green starts, so step back from the phase start
                    elapsed = -red[nxt]
            if hit is not None and elapsed is not None:
                dur = hit[1][0]
                if elapsed > dur:
                    elapsed = dur
                offset = offset_at_t0(new_phases, hit[0], elapsed, dt)
                offset_set += 1
        if changed or offset:
            replacements.append((block.span(), render(tls_id, offset, new_phases)))
            updated += 1
        audit_rows.append(
            {
                "itst_id": itst_id,
                "name": name,
                "junction": tls_id,
                "dist_m": f"{dist:.1f}",
                "cycle_s": "" if measured["cycle"] is None else f"{measured['cycle']:.1f}",
                "green_nt": _fmt(measured["straight"].get("NT")),
                "green_et": _fmt(measured["straight"].get("ET")),
                "green_st": _fmt(measured["straight"].get("ST")),
                "green_wt": _fmt(measured["straight"].get("WT")),
                "yellow_s": _fmt(measured["yellow"]),
                "offset_s": offset,
                "phases_written": int(bool(changed or offset)),
            }
        )
    print(f"programs written {updated} offsets {offset_set}", flush=True)
    with open(AUDIT, "w", encoding="utf-8", newline="") as fh:
        fields = list(audit_rows[0].keys()) if audit_rows else ["itst_id"]
        writer = csv.DictWriter(fh, fieldnames=fields)
        writer.writeheader()
        writer.writerows(audit_rows)
    if "--apply" not in sys.argv:
        print("dry run, net not written", flush=True)
        return
    pieces = []
    cursor = 0
    for (start, end), rendered in sorted(replacements, key=lambda item: item[0][0]):
        pieces.append(text[cursor:start])
        pieces.append(rendered)
        cursor = end
    pieces.append(text[cursor:])
    tmp = NET + ".cits.tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("".join(pieces))
    os.replace(tmp, NET)
    print(f"wrote {NET}", flush=True)


def _fmt(value):
    if value is None:
        return ""
    return f"{value:.1f}"


if __name__ == "__main__":
    main()
