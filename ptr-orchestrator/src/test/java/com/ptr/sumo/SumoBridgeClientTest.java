package com.ptr.sumo;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;

class SumoBridgeClientTest {

    @Test
    void slowDownLowersSpeed() throws Exception {
        Path root = repoRoot();
        Path python = python312();
        Path net = root == null ? null : root.resolve("sumo/gangnam-yangjae.net.xml");
        Path routes = root == null ? null : root.resolve("sumo/smoke.rou.xml");
        assumeTrue(root != null && python != null && Files.isRegularFile(net) && Files.isRegularFile(routes),
                "local SUMO net and CPython required");

        try (SumoBridgeClient bridge = SumoBridgeClient.start(
                python, root.resolve("sumo-bridge/bridge.py"), net, routes)) {
            SumoVehicle vehicle = null;
            for (int i = 0; i < 30 && vehicle == null; i++) {
                SumoStep step = bridge.step();
                if (!step.vehicles().isEmpty()) {
                    vehicle = step.vehicles().get(0);
                }
            }
            assertNotNull(vehicle);
            assertTrue(vehicle.speedMps() > 0);
            double before = vehicle.speedMps();
            bridge.slow(vehicle.id(), 2.0, 3.0);
            double after = before;
            for (int i = 0; i < 5; i++) {
                for (SumoVehicle current : bridge.step().vehicles()) {
                    if (current.id().equals(vehicle.id())) {
                        after = current.speedMps();
                    }
                }
            }
            assertTrue(after < before, "before=" + before + " after=" + after);
            assertFalse(Double.isNaN(after));
        }
    }

    private static Path repoRoot() {
        Path dir = Path.of("").toAbsolutePath();
        for (int i = 0; i < 5 && dir != null; i++) {
            if (Files.isRegularFile(dir.resolve("sumo-bridge/bridge.py"))) {
                return dir;
            }
            dir = dir.getParent();
        }
        return null;
    }

    private static Path python312() {
        String local = System.getenv("LOCALAPPDATA");
        if (local == null) {
            return null;
        }
        Path python = Path.of(local, "Programs", "Python", "Python312", "python.exe");
        return Files.isRegularFile(python) ? python : null;
    }
}
