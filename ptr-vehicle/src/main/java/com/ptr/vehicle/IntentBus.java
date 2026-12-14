package com.ptr.vehicle;

public interface IntentBus {

    void publish(String runKey, VehicleIntent intent);

    int countToward(String runKey, int cell);

    /** Highest intent count aimed at any single cell. */
    int peakCount(String runKey);

    int published(String runKey);

    void clear(String runKey);
}
