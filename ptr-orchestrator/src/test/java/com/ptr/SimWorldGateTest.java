package com.ptr;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.ptr.domain.SimMode;
import com.ptr.grid.InMemoryCellSlotGate;
import com.ptr.sim.SimWorld;
import com.ptr.grid.CellSlotGate;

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
        for (int i = 0; i < 10; i++) world.tick();
        assertEquals(1, world.vehicleCount());
        assertEquals(1,world.waitCount());
    }
}