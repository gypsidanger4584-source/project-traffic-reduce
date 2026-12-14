package com.ptr.vehicle;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "ptr.grid.gate", havingValue = "memory", matchIfMissing = true)
public class InMemoryIntentBus implements IntentBus {

    private final ConcurrentHashMap<String, List<VehicleIntent>> byRun = new ConcurrentHashMap<>();

    @Override
    public void publish(String runKey, VehicleIntent intent) {
        messages(runKey).add(intent);
    }

    @Override
    public int countToward(String runKey, int cell) {
        int n = 0;
        for (VehicleIntent intent : messages(runKey)) {
            if (intent.toCell() == cell) {
                n++;
            }
        }
        return n;
    }

    @Override
    public int published(String runKey) {
        return messages(runKey).size();
    }

    @Override
    public void clear(String runKey) {
        byRun.remove(runKey);
    }

    private List<VehicleIntent> messages(String runKey) {
        return byRun.computeIfAbsent(runKey, k -> Collections.synchronizedList(new ArrayList<>()));
    }
}
