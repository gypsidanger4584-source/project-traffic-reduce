"""TraCI I/O smoke. Reads one vehicle speed and applies slowDown.

Java will own decisions later. This entry only talks to SUMO.
Uses the traci package shipped in SUMO_HOME/tools. No pip dependency.
"""
import argparse
import os
import sys


def main():
    sumo_home = os.environ.get("SUMO_HOME", r"C:\Program Files\SUMO")
    tools = os.path.join(sumo_home, "tools")
    if tools not in sys.path:
        sys.path.append(tools)
    import traci

    root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    parser = argparse.ArgumentParser()
    parser.add_argument("--net", default=os.path.join(root, "sumo", "gangnam-yangjae.net.xml"))
    parser.add_argument("--routes", default=os.path.join(root, "sumo", "smoke.rou.xml"))
    args = parser.parse_args()

    sumo = os.path.join(sumo_home, "bin", "sumo.exe")
    traci.start([
        sumo,
        "-n", args.net,
        "-r", args.routes,
        "--start",
        "--quit-on-end",
        "--no-step-log",
        "--time-to-teleport", "-1",
    ])
    try:
        vehicle_id = None
        before = None
        for _ in range(30):
            traci.simulationStep()
            ids = traci.vehicle.getIDList()
            if ids:
                vehicle_id = ids[0]
                before = traci.vehicle.getSpeed(vehicle_id)
                break
        if vehicle_id is None:
            raise SystemExit("no vehicle appeared in 30 steps")
        traci.vehicle.slowDown(vehicle_id, 2.0, 3.0)
        after = before
        for _ in range(5):
            traci.simulationStep()
            if vehicle_id in traci.vehicle.getIDList():
                after = traci.vehicle.getSpeed(vehicle_id)
        print(
            f"vehicle={vehicle_id} speed_before={before:.2f} speed_after={after:.2f}",
            flush=True,
        )
    finally:
        traci.close()


if __name__ == "__main__":
    main()
