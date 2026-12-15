package com.ptr.sumo;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

public final class SumoBridgeClient implements AutoCloseable {
    private final Process process;
    private final BufferedWriter writer;
    private final BufferedReader reader;
    private final ObjectMapper mapper = new ObjectMapper();

    private SumoBridgeClient(Process process) {
        this.process = process;
        this.writer = new BufferedWriter(new OutputStreamWriter(process.getOutputStream(), StandardCharsets.UTF_8));
        this.reader = new BufferedReader(new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8));
    }

    public static SumoBridgeClient start(Path python, Path bridgePy, Path net, Path routes) throws IOException {
        ProcessBuilder builder = new ProcessBuilder(
                python.toString(),
                "-u",
                bridgePy.toString(),
                "--serve",
                "--net", net.toString(),
                "--routes", routes.toString());
        builder.redirectError(ProcessBuilder.Redirect.INHERIT);
        builder.environment().putIfAbsent("SUMO_HOME", "C:\\Program Files\\SUMO");
        return new SumoBridgeClient(builder.start());
    }

    public SumoStep step() throws IOException {
        JsonNode node = request("{\"op\":\"step\"}");
        List<SumoVehicle> vehicles = new ArrayList<>();
        for (JsonNode vehicle : node.get("vehicles")) {
            vehicles.add(new SumoVehicle(
                    vehicle.get("id").asText(),
                    vehicle.get("speed").asDouble(),
                    vehicle.get("x").asDouble(),
                    vehicle.get("y").asDouble(),
                    vehicle.get("edge").asText()));
        }
        return new SumoStep(node.get("time").asDouble(), vehicles);
    }

    public void slow(String vehicleId, double speed, double durationSec) throws IOException {
        String body = mapper.createObjectNode()
                .put("op", "slow")
                .put("id", vehicleId)
                .put("speed", speed)
                .put("duration", durationSec)
                .toString();
        request(body);
    }

    private JsonNode request(String line) throws IOException {
        writer.write(line);
        writer.newLine();
        writer.flush();
        String response = reader.readLine();
        if (response == null) {
            String detail = process.isAlive() ? "still running" : "exit=" + process.exitValue();
            throw new IOException("bridge closed, " + detail);
        }
        JsonNode node = mapper.readTree(response);
        if (!node.path("ok").asBoolean(false)) {
            throw new IOException(node.path("error").asText("bridge error"));
        }
        return node;
    }

    @Override
    public void close() throws IOException {
        try {
            if (process.isAlive()) {
                request("{\"op\":\"close\"}");
            }
        } catch (IOException ignored) {
            // The process may already be gone. destroy() still runs.
        } finally {
            writer.close();
            process.destroy();
            try {
                process.waitFor(5, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
    }
}
