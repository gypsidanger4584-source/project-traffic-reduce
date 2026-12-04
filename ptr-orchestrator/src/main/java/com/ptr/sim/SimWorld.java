package com.ptr.sim;

import java.util.ArrayList;
import java.util.List;

public class SimWorld {

    private final List<SimVehicle> vehicles = new ArrayList<>();
    private static final double STEP_METERS = 10.0;
    private static final double TRIP_LENGTH_METERS = 500.0;

    private long nextId = 0;


    public void tick(){
        for(int i = 0; i < vehicles.size(); i++) {
            SimVehicle old = vehicles.get(i);
            vehicles.set(i, new SimVehicle(old.id(), old.positionMeters() + STEP_METERS));
        }
        vehicles.removeIf(v -> v.positionMeters() >= TRIP_LENGTH_METERS);
    }

    public void spawn(int count) {
        for(int i = 0; i < count; i++) {
            vehicles.add(new SimVehicle(nextId++, 0.0));
        }
    }
    public int vehicleCount() {
        return vehicles.size();
    }
    
}
