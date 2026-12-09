package com.ptr;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.ptr.domain.SimMode;
import com.ptr.grid.InMemoryCellSlotGate;
import com.ptr.sim.SimWorld;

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
        for(int i = 0; i < 10; i++){
            world.tick();
        }
        world.spawn(5);
        assertEquals(25, world.vehicleCount());
        assertEquals(0, world.deniedCount());
    }
}