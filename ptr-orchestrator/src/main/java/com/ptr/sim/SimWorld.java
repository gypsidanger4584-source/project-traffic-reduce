package com.ptr.sim;

import java.util.ArrayList;
import com.ptr.domain.SimMode;
import java.util.List;

public class SimWorld {

    private final List<SimVehicle> vehicles = new ArrayList<>();
    private static final double STEP_METERS = 10.0;
    private static final double TRIP_LENGTH_METERS = 500.0;
    private static final double SHORT_TRIP_METERS = 300.0;
    private static final double CELL_METERS = 100.0;
    private static final int MAX_PER_CELL = 20;

    private long nextId = 0;
    private int denied;
    private final SimGrid grid;
    private final SimMode mode;

    public SimWorld(SimMode mode) {
        this.mode = mode;
        this.grid = new SimGrid(CELL_METERS, TRIP_LENGTH_METERS);
    }

    public void tick() {
        int[] occ = occupancy();
        for (int i = 0; i < vehicles.size(); i++) {
            SimVehicle old = vehicles.get(i);
            double nextPos = old.positionMeters() + STEP_METERS;
            int from = grid.cellIndex(old.positionMeters());
            int to = grid.cellIndex(nextPos);
            double newPos;
            if (to != from && occ[to] >= MAX_PER_CELL) {
                newPos = old.positionMeters();
            } else {
                newPos = nextPos;
                if (to != from) {
                    occ[from]--;
                    occ[to]++;
                }
            }
            vehicles.set(
                    i,
                    new SimVehicle(old.id(), newPos, old.destMeters()));
        }
        vehicles.removeIf(v -> v.positionMeters() >= v.destMeters());
    }

    public void spawn(int count) {
        for (int i = 0; i < count; i++) {
            if (occupancy()[0] >= MAX_PER_CELL) {
                denied += (count - i);
                break;
            }
            double dest;
            if (mode == SimMode.COOP) {
                int[] occ = occupancy();
                boolean longBusy = occ[3] >= MAX_PER_CELL || occ[4] >= MAX_PER_CELL;
                dest = longBusy ? SHORT_TRIP_METERS : TRIP_LENGTH_METERS;
            } else {
                dest = (nextId % 2 == 0)
                        ? TRIP_LENGTH_METERS
                        : SHORT_TRIP_METERS;
            }
            vehicles.add(new SimVehicle(nextId++, 0.0, dest));
        }
    }

    public int vehicleCount() {
        return vehicles.size();
    }

    public int deniedCount() {
        return denied;
    }

    public int[] occupancy() {
        return grid.occupancy(vehicles);
    }

}
