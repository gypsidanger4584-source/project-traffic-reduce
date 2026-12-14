package com.ptr.vehicle;

public interface IntentBus {

    void publish(String runKey, VehicleIntent intent);

    int countToward(String runKey, int cell);

    int published(String runKey);

    void clear(String runKey);
}
