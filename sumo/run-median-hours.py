"""Run 2025 MEDIAN hours 7, 8, 9, 18, 19 on the current net.

Hour 17 is already measured and is not repeated.
Volumes are the IN counts queried from Postgres on 2026-12-15.
Same snap rules as demand-hour17.py. Teleport off. No COOP.
"""
import importlib.util
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SUMO_HOME = os.environ.get("SUMO_HOME", r"C:\Program Files\SUMO")

# hour -> code -> vph. Profile AM-MEDIAN for 7-9, PM-MEDIAN for 18-19.
VOLUMES = {
    7: {"D-35": 1508, "D-38": 1880, "D-37": 2349, "B-17": 2677, "D-34": 3153},
    8: {"D-35": 1683, "D-38": 2010, "D-37": 1894, "B-17": 2641, "D-34": 3037},
    9: {"D-35": 1594, "D-38": 1991, "D-37": 2265, "B-17": 2613, "D-34": 2910},
    18: {"D-35": 1477, "D-38": 1608, "D-37": 2197, "B-17": 2232, "D-34": 2004},
    19: {"D-35": 1276, "D-38": 1412, "D-37": 2050, "B-17": 1894, "D-34": 1692},
}

META = [
    ("D-35", "강남대로", 37.49059, 127.03116, "y"),
    ("D-38", "언주로", 37.492009, 127.047969, "y"),
    ("D-37", "반포대로", 37.49624, 127.005554, "y"),
    ("B-17", "반포대로", 37.483905, 127.011416, "y"),
    ("D-34", "남부순환로", 37.476405, 127.00445, "x"),
]


def load_hour17():
    path = os.path.join(HERE, "demand-hour17.py")
    spec = importlib.util.spec_from_file_location("demand_hour17", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main():
    base = load_hour17()
    net = base.sumolib.net.readNet(base.NET, withInternal=False)
    snaps = {}
    for code, street, lat, lon, axis in META:
        frm, to = base.choose(net, code, street, lat, lon, axis)
        snaps[code] = (frm, to)
    sumo = os.path.join(SUMO_HOME, "bin", "sumo.exe")
    for hour, volumes in VOLUMES.items():
        pairs = []
        for code, _street, _lat, _lon, _axis in META:
            frm, to = snaps[code]
            pairs.append((code, volumes[code], frm, to))
        base.ROU = os.path.join(HERE, f"hour{hour}.rou.xml")
        base.TRIPINFO = os.path.join(HERE, f"hour{hour}.tripinfo.xml")
        base.write_routes(pairs)
        log_path = os.path.join(HERE, f"hour{hour}.log")
        print(f"hour {hour} sum {sum(volumes.values())} start", flush=True)
        cmd = [
            sumo,
            "-n", base.NET,
            "-r", base.ROU,
            "--begin", "0",
            "--end", "4500",
            "--time-to-teleport", "-1",
            "--duration-log.statistics",
            "--tripinfo-output", base.TRIPINFO,
            "--no-step-log",
            "--no-warnings",
        ]
        with open(log_path, "w", encoding="utf-8") as log:
            proc = subprocess.run(cmd, stdout=log, stderr=subprocess.STDOUT)
        print(f"hour {hour} exit {proc.returncode} log {log_path}", flush=True)
        if proc.returncode != 0:
            raise SystemExit(proc.returncode)


if __name__ == "__main__":
    main()
