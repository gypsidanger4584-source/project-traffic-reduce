package com.ptr.sim;

import com.ptr.domain.SimMode;
import com.ptr.domain.SimRunStatus;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import com.ptr.grid.CellSlotGate;
import com.ptr.vehicle.IntentBus;

@Service
public class SimRunner {
    
    private static final Logger log = LoggerFactory.getLogger(SimRunner.class);

    private static final String INSERT_RUN_SQL = """
            INSERT INTO sim_run (profile_id, mode, status, started_at)
            VALUES (?, ?, ?, ?)
            RETURNING id
            """;
    
    private static final String INSERT_TICK_SQL = """
            INSERT INTO tick_log(run_id, tick_no, sim_time_sec, vehicle_count, duration_ms)
            VALUES (?, ?, ?, ?, ?)
            """;
    
    private static final String COMPLETE_RUN_SQL = """
            UPDATE sim_run
            SET status = ?, tick_count = ?, finished_at = ?
            WHERE id = ?
            """;

    private final JdbcTemplate jdbcTemplate;
    private final CellSlotGate gate;
    private final SimRunFinalizer finalizer;
    private final IntentBus intentBus;

    private static final int SIM_HOURS = 7;
    
    private final List<String> coreDetectorCodes;
    private final int workers;

    public SimRunner(
            JdbcTemplate jdbcTemplate,
            DetectorsProperties detectors,
            CellSlotGate gate,
            SimRunFinalizer finalizer,
            IntentBus intentBus,
            @Value("${ptr.sim.workers:1}") int workers) {
        this.jdbcTemplate = jdbcTemplate;
        this.coreDetectorCodes = detectors.core();
        this.gate = gate;
        this.finalizer = finalizer;
        this.intentBus = intentBus;
        this.workers = Math.max(1, workers);
    }

    public long run(long profileId, SimMode mode, int ticks) {
        return run(profileId, mode, ticks, 1.0);
    }

    public long run(long profileId, SimMode mode, int ticks, double demandScale) {
        return run(profileId, mode, ticks, demandScale, 90);
    }

    public long run(long profileId, SimMode mode, int ticks, double demandScale, int signalCycleSec) {
        Long runId = jdbcTemplate.queryForObject(
            INSERT_RUN_SQL,
            Long.class,
            profileId,
            mode.name(),
            SimRunStatus.RUNNING.name(),
            Timestamp.from(Instant.now()));

            DemandSchedule schedule = 
                DemandSchedule.load(jdbcTemplate, profileId, coreDetectorCodes);
            String runKey = "sim:" + runId;
            SimWorld world = new SimWorld(mode, gate, runKey, workers, intentBus, signalCycleSec);
        
        long loopStarted = System.nanoTime();
        int doneTicks = 0;
        try {
            for(int tick = 0; tick < ticks; tick++){
                long started = System.nanoTime();
                int spawn = (int) Math.floor(schedule.spawnPerTick(SIM_HOURS) * demandScale);
                world.spawn(spawn);
                world.tick();
                int vehicleCount = world.vehicleCount();
                long elapsedNanos = System.nanoTime() - started;
                int durationMs = (int) (elapsedNanos / 1_000_000L);
                if(durationMs == 0 && elapsedNanos > 0){
                    durationMs = 1;
                }
                jdbcTemplate.update(
                    INSERT_TICK_SQL,
                    runId, tick, tick, vehicleCount,durationMs);
                doneTicks = tick + 1;
            }

            long wallMs = (System.nanoTime() - loopStarted) / 1_000_000L;
            double tps = ticks / Math.max(wallMs / 1000.0,0.001);
            log.info(
                "sim_run {} perf: wallMs={}, ticksPerSec={}, workers={}",
                runId, wallMs, String.format("%.1f", tps), workers);
            log.info(
                "sim_run {} occupancy={}", runId, java.util.Arrays.toString(world.occupancy()));
            log.info("sim_run {} denied={}", runId, world.deniedCount());
            log.info("sim_run {} waits={}", runId, world.waitCount());
            int intents = intentBus.published(runKey);
            log.info("sim_run {} intents={}", runId, intents);
            log.info("sim_run {} signalWaits={}", runId, world.signalWaitCount());
            log.info("sim_run {} arrived={}", runId, world.arrivedCount());

            finalizer.complete(
                    runId,
                    ticks,
                    world.deniedCount(),
                    world.waitCount(),
                    intents,
                    world.signalWaitCount(),
                    world.arrivedCount());
        } catch (RuntimeException e) {
            jdbcTemplate.update(
                COMPLETE_RUN_SQL,
                SimRunStatus.FAILED.name(),
                doneTicks,
                Timestamp.from(Instant.now()),
                runId);
            log.error("sim_run {} failed after {} ticks", runId, doneTicks, e);
            throw e;
        } finally {
            world.close();
            intentBus.clear(runKey);
            gate.clear(runKey);
        }

        log.info(
                "sim_run {} completed: mode={}, ticks={}, demandScale={}, signalCycleSec={}",
                runId, mode, ticks, demandScale, signalCycleSec);
        return runId;
    }
    
}
