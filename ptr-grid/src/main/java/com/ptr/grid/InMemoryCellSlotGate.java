package com.ptr.grid;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "ptr.grid.gate", havingValue = "memory", matchIfMissing = true)
public class InMemoryCellSlotGate implements CellSlotGate {

    private final ConcurrentHashMap<String, AtomicInteger> counts = new ConcurrentHashMap<>();

    @Override
    public boolean tryEnter(String runKey, int cell, int capacity) {
        AtomicInteger n = counts.computeIfAbsent(key(runKey, cell), k -> new AtomicInteger(0));
        while (true) {
            int cur = n.get();
            if (cur >= capacity) {
                return false;
            }
            if (n.compareAndSet(cur, cur + 1)) {
                return true;
            }
        }
    }

    @Override
    public void leave(String runKey, int cell) {
        AtomicInteger n = counts.get(key(runKey, cell));
        if (n == null) {
            return;
        }
        n.updateAndGet(v -> Math.max(0, v - 1));
    }

    @Override
    public void clear(String runKey) {
        counts.keySet().removeIf(k -> k.startsWith(runKey + ":"));
    }

    private static String key(String runKey, int cell) {
        return runKey + ":" + cell;
    }
}
