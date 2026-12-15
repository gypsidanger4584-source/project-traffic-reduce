"""Keep C-ITS phase rows whose intersection sits inside the SUMO box.

The city file is one day of remaining-time snapshots (0.1 s), not a cycle table.
Output is gitignored under data/raw. Only straight and left movements, four approaches.
"""
import csv
import os
import zipfile

SOUTH, WEST, NORTH, EAST = 37.458, 126.982, 37.537, 127.072
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
RAW = os.path.join(ROOT, "data", "raw", "signals")
MAP_CSV = os.path.join(RAW, "v2xCrossroadMapInformation.csv")
ZIP_PATH = os.path.join(RAW, "signalPhaseTimeFusion_20261214.zip")
OUT = os.path.join(RAW, "cits-inbox.csv")

KEEP = [
    "ITST_ID", "TRSM_UTC_TIME", "TRSM_HR",
    "NT_STSG_RMDR_CS", "NT_STSG_STAT_NM", "NT_LTSG_RMDR_CS", "NT_LTSG_STAT_NM",
    "ET_STSG_RMDR_CS", "ET_STSG_STAT_NM", "ET_LTSG_RMDR_CS", "ET_LTSG_STAT_NM",
    "ST_STSG_RMDR_CS", "ST_STSG_STAT_NM", "ST_LTSG_RMDR_CS", "ST_LTSG_STAT_NM",
    "WT_STSG_RMDR_CS", "WT_STSG_STAT_NM", "WT_LTSG_RMDR_CS", "WT_LTSG_STAT_NM",
]


def inbox_ids():
    ids = set()
    with open(MAP_CSV, encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            lat = row["MAP_CTPT_INT_LAT"].strip()
            lon = row["MAP_CTPT_INT_LOT"].strip()
            if not lat or not lon:
                continue
            lat_f, lon_f = float(lat), float(lon)
            if SOUTH <= lat_f <= NORTH and WEST <= lon_f <= EAST:
                ids.add(row["ITST_ID"].strip())
    return ids


def main():
    ids = inbox_ids()
    id_bytes = {i.encode("ascii") for i in ids}
    print(f"inbox intersections {len(ids)}", flush=True)
    seen = 0
    kept = 0
    with zipfile.ZipFile(ZIP_PATH) as zf, zf.open("signalPhaseTimeFusion.csv") as src, open(
        OUT, "w", encoding="utf-8", newline=""
    ) as dst:
        header = src.readline().decode("utf-8").strip().split(",")
        index = {name: i for i, name in enumerate(header)}
        keep_idx = [index[name] for name in KEEP]
        writer = csv.writer(dst)
        writer.writerow(KEEP)
        for line in src:
            seen += 1
            parts = line.split(b",", 9)
            if len(parts) < 9 or parts[8] not in id_bytes:
                if seen % 2000000 == 0:
                    print(f"scanned {seen} kept {kept}", flush=True)
                continue
            fields = line.decode("utf-8", "replace").rstrip("\r\n").split(",")
            writer.writerow(fields[i] if i < len(fields) else "" for i in keep_idx)
            kept += 1
            if kept % 50000 == 0:
                print(f"scanned {seen} kept {kept}", flush=True)
    print(f"done scanned {seen} kept {kept} -> {OUT}", flush=True)


if __name__ == "__main__":
    main()
