package com.ptr.api;

import com.ptr.domain.SimMode;
import com.ptr.sim.SimRunner;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.Executor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class ScenarioJobService {

    private static final Logger log = LoggerFactory.getLogger(ScenarioJobService.class);

    private static final String INSERT_SQL = """
            INSERT INTO scenario_job (profile_id, demand_scale, signal_cycle_sec, ticks, status)
            VALUES (?, ?, ?, ?, 'QUEUED')
            RETURNING id
            """;

    private final JdbcTemplate jdbc;
    private final SimRunner simRunner;
    private final Executor executor;

    public ScenarioJobService(
            JdbcTemplate jdbc,
            SimRunner simRunner,
            @Qualifier("scenarioJobExecutor") Executor executor) {
        this.jdbc = jdbc;
        this.simRunner = simRunner;
        this.executor = executor;
    }

    public long enqueue(Long profileId, Integer ticks, Double demandScale, Integer signalCycleSec) {
        long profile = profileId == null ? 1L : profileId;
        int tickCount = ticks == null ? 20 : ticks;
        double scale = demandScale == null ? 1.0 : demandScale;
        int cycle = signalCycleSec == null ? 90 : signalCycleSec;
        if (tickCount < 10 || tickCount > 3600) {
            throw new IllegalArgumentException("ticks must be 10..3600");
        }
        if (scale <= 0 || scale > 3) {
            throw new IllegalArgumentException("demandScale must be in (0, 3]");
        }
        if (cycle < 20 || cycle > 180) {
            throw new IllegalArgumentException("signalCycleSec must be 20..180");
        }
        Long id = jdbc.queryForObject(INSERT_SQL, Long.class, profile, scale, cycle, tickCount);
        executor.execute(() -> execute(id));
        return id;
    }

    public ScenarioJobResponse get(long id) {
        Map<String, Object> row;
        try {
            row = jdbc.queryForMap("""
                    SELECT id, status, ticks, demand_scale, signal_cycle_sec,
                           baseline_run_id, coop_run_id, error_message
                    FROM scenario_job WHERE id = ?
                    """, id);
        } catch (EmptyResultDataAccessException e) {
            throw new JobNotFoundException(id);
        }
        Long baselineId = asLong(row.get("baseline_run_id"));
        Long coopId = asLong(row.get("coop_run_id"));
        return new ScenarioJobResponse(
                ((Number) row.get("id")).longValue(),
                (String) row.get("status"),
                ((Number) row.get("ticks")).intValue(),
                ((Number) row.get("demand_scale")).doubleValue(),
                ((Number) row.get("signal_cycle_sec")).intValue(),
                baselineId,
                coopId,
                metrics(baselineId),
                metrics(coopId),
                (String) row.get("error_message"));
    }

    private void execute(long id) {
        Map<String, Object> row = jdbc.queryForMap(
                "SELECT profile_id, ticks, demand_scale, signal_cycle_sec FROM scenario_job WHERE id = ?", id);
        long profileId = ((Number) row.get("profile_id")).longValue();
        int ticks = ((Number) row.get("ticks")).intValue();
        double demandScale = ((Number) row.get("demand_scale")).doubleValue();
        int signalCycleSec = ((Number) row.get("signal_cycle_sec")).intValue();
        jdbc.update("UPDATE scenario_job SET status = 'RUNNING' WHERE id = ?", id);
        Long baselineId = null;
        Long coopId = null;
        try {
            baselineId = simRunner.run(profileId, SimMode.BASELINE, ticks, demandScale, signalCycleSec);
            coopId = simRunner.run(profileId, SimMode.COOP, ticks, demandScale, signalCycleSec);
            jdbc.update("""
                    UPDATE scenario_job
                    SET status = 'DONE', baseline_run_id = ?, coop_run_id = ?, finished_at = ?
                    WHERE id = ?
                    """, baselineId, coopId, Timestamp.from(Instant.now()), id);
        } catch (RuntimeException e) {
            String message = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
            if (message.length() > 500) {
                message = message.substring(0, 500);
            }
            jdbc.update("""
                    UPDATE scenario_job
                    SET status = 'FAILED', error_message = ?, finished_at = ?,
                        baseline_run_id = ?, coop_run_id = ?
                    WHERE id = ?
                    """, message, Timestamp.from(Instant.now()), baselineId, coopId, id);
            log.error("scenario_job {} failed", id, e);
        }
    }

    private Map<String, Double> metrics(Long runId) {
        Map<String, Double> metrics = new LinkedHashMap<>();
        if (runId == null) {
            return metrics;
        }
        jdbc.query(
                "SELECT metric_key, metric_value FROM run_metric WHERE run_id = ? ORDER BY metric_key",
                rs -> {
                    metrics.put(rs.getString(1), rs.getDouble(2));
                },
                runId);
        return metrics;
    }

    private static Long asLong(Object value) {
        return value == null ? null : ((Number) value).longValue();
    }
}
