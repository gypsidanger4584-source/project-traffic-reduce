package com.ptr.sumo;

import java.util.List;

public record SumoStep(double timeSec, List<SumoVehicle> vehicles) {
}
