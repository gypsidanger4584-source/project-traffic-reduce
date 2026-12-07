package com.ptr.sim;

import java.util.List;

public class SimGrid {

    private final double cellMeters;
    private final int cellCount;

    public SimGrid(double cellMeters, double tripLengthMeters) {
        this.cellMeters = cellMeters;
        this.cellCount = (int) Math.ceil(tripLengthMeters / cellMeters);
    }

    public int cellIndex(double positionMeters) {
        int index = (int) (positionMeters / cellMeters);
        return Math.min(Math.max(index , 0), cellCount - 1);
    }

    public int[] occupancy(List<SimVehicle> vehicles) {
        int[] counts = new int[cellCount];
        for (SimVehicle v : vehicles) {
            counts[cellIndex(v.positionMeters())]++;
        }
        return counts;
    }
    
}
