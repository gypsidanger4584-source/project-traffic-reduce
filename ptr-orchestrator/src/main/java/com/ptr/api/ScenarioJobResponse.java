package com.ptr.api;

import java.util.Map;

public record ScenarioJobResponse(
        long id,
        String status,
        int ticks,
        double demandScale,
        int signalCycleSec,
        Long baselineRunId,
        Long coopRunId,
        Map<String, Double> baseline,
        Map<String, Double> coop,
        String errorMessage) {
}
