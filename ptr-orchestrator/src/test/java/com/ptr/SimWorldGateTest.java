package com.ptr;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.ptr.domain.SimMode;
import com.ptr.grid.InMemoryCellSlotGate;
import com.ptr.sim.SimWorld;
import com.ptr.grid.CellSlotGate;
import com.ptr.vehicle.InMemoryIntentBus;
import com.ptr.vehicle.NoopIntentBus;

import org.junit.jupiter.api.Test;

class SimWorldGateTest {

    @Test
    void spawnStopsAtCellCap() {
        InMemoryCellSlotGate gate = new InMemoryCellSlotGate();
        SimWorld world = new SimWorld(SimMode.BASELINE, gate, "sim:test");
        world.spawn(25);
        assertEquals(20, world.vehicleCount());
        assertEquals(5, world.deniedCount());
    }

    @Test
    void leavingCellZeroAllowsNewSpawn() {
        InMemoryCellSlotGate gate = new InMemoryCellSlotGate();
        SimWorld world = new SimWorld(SimMode.BASELINE, gate, "sim:leave");
        world.spawn(20);
        for (int i = 0; i < 30; i++) {
            world.tick();
        }
        world.spawn(5);
        // Odd ids end at 300m, the same point they leave the first cell, so 10 of 20 are gone.
        assertEquals(15, world.vehicleCount());
        assertEquals(0, world.deniedCount());
    }

    @Test
    void deniedCellMoveIncrementsWaits(){
        CellSlotGate gate = new CellSlotGate(){
            @Override
            public boolean tryEnter(String runKey, int cell, int capacity) {
                return cell == 0;
            }
            @Override
            public void leave(String runKey, int cell){}
            @Override
            public void clear(String runKey){}
        };
        SimWorld world = new SimWorld(SimMode.BASELINE, gate,"sim:wait");
        world.spawn(1);
        for (int i = 0; i < 30; i++) world.tick();
        assertEquals(1, world.vehicleCount());
        assertEquals(1,world.waitCount());
    }

    @Test
    void twoWorkersStayWithinCellCap() {
        InMemoryCellSlotGate gate = new InMemoryCellSlotGate();
        SimWorld world = new SimWorld(SimMode.BASELINE, gate, "sim:w2", 2);
        try {
            for (int t = 0; t < 40; t++) {
                world.spawn(6);
                world.tick();
                for (int count : world.occupancy()) {
                    assertTrue(count <= 20);
                }
            }
        } finally {
            world.close();
        }
    }

    @Test
    void coopPublishesIntentWhenMoveBlocked() {
        CellSlotGate gate = new CellSlotGate() {
            @Override
            public boolean tryEnter(String runKey, int cell, int capacity) {
                return cell == 0;
            }

            @Override
            public void leave(String runKey, int cell) {
            }

            @Override
            public void clear(String runKey) {
            }
        };
        InMemoryIntentBus bus = new InMemoryIntentBus();
        SimWorld world = new SimWorld(SimMode.COOP, gate, "sim:intent", 1, bus);
        world.spawn(1);
        for (int i = 0; i < 30; i++) {
            world.tick();
        }
        assertEquals(1, bus.published("sim:intent"));
        assertEquals(1, bus.countToward("sim:intent", 1));
        world.close();
    }

    @Test
    void farCellIntentsDoNotShortenTrip() {
        InMemoryIntentBus bus = new InMemoryIntentBus();
        for (int i = 0; i < 20; i++) {
            bus.publish("sim:short", new com.ptr.vehicle.VehicleIntent(i, 3));
        }
        SimWorld world = new SimWorld(
                SimMode.COOP, new InMemoryCellSlotGate(), "sim:short", 1, bus);
        world.spawn(1);
        for (int i = 0; i < 30; i++) {
            world.tick();
        }
        assertEquals(1, world.vehicleCount());
        assertEquals(0, world.arrivedCount());
        world.close();
    }

    @Test
    void entranceIntentsDoNotShortenTrip() {
        InMemoryIntentBus bus = new InMemoryIntentBus();
        for (int i = 0; i < 20; i++) {
            bus.publish("sim:near", new com.ptr.vehicle.VehicleIntent(i, 1));
        }
        SimWorld world = new SimWorld(
                SimMode.COOP, new InMemoryCellSlotGate(), "sim:near", 1, bus);
        world.spawn(1);
        for (int i = 0; i < 30; i++) {
            world.tick();
        }
        assertEquals(1, world.vehicleCount());
        world.close();
    }

    @Test
    void redHalfOfCycleHoldsVehicleAt200m() {
        SimWorld world = new SimWorld(
                SimMode.BASELINE,
                new InMemoryCellSlotGate(),
                "sim:sig",
                1,
                NoopIntentBus.INSTANCE,
                10);
        world.spawn(1);
        for (int i = 0; i < 20; i++) {
            world.tick();
        }
        assertEquals(1, world.signalWaitCount());
        assertEquals(1, world.vehicleCount());
        world.close();
    }

    @Test
    void vehicleArrivesAt500mWithoutSignal() {
        SimWorld world = new SimWorld(
                SimMode.BASELINE,
                new InMemoryCellSlotGate(),
                "sim:arr",
                1,
                NoopIntentBus.INSTANCE,
                0);
        world.spawn(1);
        for (int i = 0; i < 50; i++) {
            world.tick();
        }
        assertEquals(1, world.arrivedCount());
        assertEquals(0, world.vehicleCount());
        world.close();
    }
}