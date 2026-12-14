package com.ptr.vehicle;

public final class NoopIntentBus implements IntentBus {

    public static final NoopIntentBus INSTANCE = new NoopIntentBus();

    @Override
    public void publish(String runKey, VehicleIntent intent) {
    }

    @Override
    public int countToward(String runKey, int cell) {
        return 0;
    }

    @Override
    public int peakCount(String runKey) {
        return 0;
    }

    @Override
    public int published(String runKey) {
        return 0;
    }

    @Override
    public void clear(String runKey) {
    }
}
