"""TraCI I/O. Java decides. This process only reads state and applies commands.

Default mode is a one-shot slowDown smoke.
--serve reads JSON lines on stdin and writes one JSON line per request.

Uses the traci package shipped in SUMO_HOME/tools. No pip dependency.
"""
import argparse
import json
import os
import subprocess
import sys


def open_sumo(traci, sumo_home, net, routes, capture_stdout):
    sumo = os.path.join(sumo_home, "bin", "sumo.exe")
    return traci.start(
        [
            sumo,
            "-n", net,
            "-r", routes,
            "--start",
            "--quit-on-end",
            "--no-step-log",
            "--time-to-teleport", "-1",
        ],
        numRetries=60,
        stdout=subprocess.DEVNULL if capture_stdout else None,
    )


def vehicle_state(traci, vehicle_id):
    x, y = traci.vehicle.getPosition(vehicle_id)
    return {
        "id": vehicle_id,
        "speed": traci.vehicle.getSpeed(vehicle_id),
        "x": x,
        "y": y,
        "edge": traci.vehicle.getRoadID(vehicle_id),
    }


def reply(payload):
    print(json.dumps(payload), flush=True)


def serve(traci):
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            op = req.get("op")
            if op == "close":
                reply({"ok": True})
                return
            if op == "step":
                traci.simulationStep()
                ids = traci.vehicle.getIDList()
                reply({
                    "ok": True,
                    "time": traci.simulation.getTime(),
                    "vehicles": [vehicle_state(traci, vid) for vid in ids],
                })
            elif op == "slow":
                traci.vehicle.slowDown(req["id"], float(req["speed"]), float(req["duration"]))
                reply({"ok": True})
            else:
                reply({"ok": False, "error": "unknown op"})
        except Exception as exc:
            reply({"ok": False, "error": str(exc)})


def smoke(traci):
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
    parser.add_argument("--serve", action="store_true")
    args = parser.parse_args()

    open_sumo(traci, sumo_home, args.net, args.routes, capture_stdout=args.serve)
    try:
        if args.serve:
            serve(traci)
        else:
            smoke(traci)
    finally:
        traci.close()


if __name__ == "__main__":
    main()
