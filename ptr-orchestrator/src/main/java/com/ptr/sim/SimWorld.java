package com.ptr.sim;

import java.util.ArrayList;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import com.ptr.domain.SimMode;
import com.ptr.grid.CellSlotGate;
import com.ptr.vehicle.IntentBus;
import com.ptr.vehicle.NoopIntentBus;
import com.ptr.vehicle.VehicleIntent;
import java.util.List;

public class SimWorld {

    private final List<SimVehicle> vehicles = new ArrayList<>();
    private static final double STEP_METERS = 10.0;
    private static final double TRIP_LENGTH_METERS = 500.0;
    private static final double SHORT_TRIP_METERS = 300.0;
    private static final double CELL_METERS = 100.0;
    private static final int MAX_PER_CELL = 20;
    private static final double[] STOP_LINES_METERS = {200.0, 400.0};

    private long nextId = 0;
    private int denied;
    private final AtomicInteger waits = new AtomicInteger();
    private final AtomicInteger signalWaits = new AtomicInteger();
    private int simTick;
    private final SimGrid grid;
    private final SimMode mode;
    private final CellSlotGate gate;
    private final String runKey;
    private final int workers;
    private final ExecutorService pool;
    private final IntentBus intentBus;
    private final int signalCycleSec;

    public SimWorld(SimMode mode, CellSlotGate gate, String runKey) {
        this(mode, gate, runKey, 1, NoopIntentBus.INSTANCE);
    }

    public SimWorld(SimMode mode, CellSlotGate gate, String runKey, int workers) {
        this(mode, gate, runKey, workers, NoopIntentBus.INSTANCE);
    }

    public SimWorld(SimMode mode, CellSlotGate gate, String runKey, int workers, IntentBus intentBus) {
        this(mode, gate, runKey, workers, intentBus, 90);
    }

    public SimWorld(
            SimMode mode,
            CellSlotGate gate,
            String runKey,
            int workers,
            IntentBus intentBus,
            int signalCycleSec) {
        this.mode = mode;
        this.grid = new SimGrid(CELL_METERS, TRIP_LENGTH_METERS);
        this.runKey = runKey;
        this.gate = gate;
        this.workers = Math.max(1, workers);
        this.pool = this.workers == 1 ? null : Executors.newFixedThreadPool(this.workers);
        this.intentBus = intentBus;
        this.signalCycleSec = signalCycleSec;
    }

    public void close() {
        if (pool != null) {
            pool.shutdown();
        }
    }

    public void tick() {
        int n = vehicles.size();
        int poolSize = Math.min(workers, n);
        if (poolSize <= 1) {
            moveRange(0, n);
        } else {
            int chunk = (n + poolSize - 1) / poolSize;
            List<Future<?>> jobs = new ArrayList<>();
            for (int w = 0; w < poolSize; w++) {
                int from = w * chunk;
                int to = Math.min(n, from + chunk);
                if (from >= n) {
                    break;
                }
                jobs.add(pool.submit(() -> moveRange(from, to)));
            }
            for (Future<?> job : jobs) {
                try {
                    job.get();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException(e);
                } catch (ExecutionException e) {
                    Throwable cause = e.getCause();
                    if (cause instanceof RuntimeException re) {
                        throw re;
                    }
                    throw new IllegalStateException(cause);
                }
            }
        }
        vehicles.removeIf(v -> {
            if(v.positionMeters() >= v.destMeters()) {
                gate.leave(runKey, grid.cellIndex(v.positionMeters()));
                return true;
            }
            return false;
        });
        simTick++;
    }

    private boolean heldByRed(double fromPos, double nextPos) {
        if (signalCycleSec <= 0) {
            return false;
        }
        int green = Math.max(1, signalCycleSec / 2);
        if (simTick % signalCycleSec < green) {
            return false;
        }
        for (double line : STOP_LINES_METERS) {
            if (fromPos < line && nextPos >= line) {
                return true;
            }
        }
        return false;
    }

    private void moveRange(int fromIndex, int toIndex) {
        for (int i = fromIndex; i < toIndex; i++) {
            SimVehicle old = vehicles.get(i);
            double nextPos = old.positionMeters() + STEP_METERS;
            int from = grid.cellIndex(old.positionMeters());
            int to = grid.cellIndex(nextPos);
            double newPos;
            if (heldByRed(old.positionMeters(), nextPos)) {
                newPos = old.positionMeters();
                signalWaits.incrementAndGet();
            } else if (to != from) {
                if (!gate.tryEnter(runKey, to, MAX_PER_CELL)) {
                    newPos = old.positionMeters();
                    waits.incrementAndGet();
                    if (mode == SimMode.COOP) {
                        intentBus.publish(runKey, new VehicleIntent(old.id(), to));
                    }
                } else {
                    gate.leave(runKey, from);
                    newPos = nextPos;
                }
            } else {
                newPos = nextPos;
            }
            vehicles.set(i, new SimVehicle(old.id(), newPos, old.destMeters()));
        }
    }

    public void spawn(int count) {
        int farIntents = 0;
        if (mode == SimMode.COOP) {
            farIntents = intentBus.countToward(runKey, 3) + intentBus.countToward(runKey, 4);
        }
        for (int i = 0; i < count; i++) {
            if (!gate.tryEnter(runKey, 0, MAX_PER_CELL)) {
                denied += (count - i);
                break;
            }

            double dest;
            if (mode == SimMode.COOP) {
                int[] occ = occupancy();
                boolean longBusy = occ[3] >= MAX_PER_CELL
                        || occ[4] >= MAX_PER_CELL
                        || farIntents >= MAX_PER_CELL;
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

    public int waitCount() {
        return waits.get();
    }

    public int signalWaitCount() {
        return signalWaits.get();
    }

    public int[] occupancy() {
        return grid.occupancy(vehicles);
    }

}
