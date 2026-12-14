package com.ptr.sim;

import com.ptr.domain.SimRunStatus;
import java.sql.Timestamp;
import java.time.Instant;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SimRunFinalizer {
    private final JdbcTemplate jdbcTemplate;

    public SimRunFinalizer(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    private static final String COMPLETE_RUN_SQL = """
            UPDATE sim_run
            SET status = ?, tick_count = ?, finished_at = ?
            WHERE id = ?
            """;

    private static final String INSERT_METRIC_SQL = """
            INSERT INTO run_metric (run_id, metric_key, metric_value)
            VALUES (?, ?, ?)
            """;

    @Transactional
    public void complete(
            long runId, int ticks, int denied, int waits, int intents, int signalWaits, int arrived) {
        jdbcTemplate.update(COMPLETE_RUN_SQL,
            SimRunStatus.COMPLETED.name(), ticks,
            Timestamp.from(Instant.now()), runId);
        jdbcTemplate.update(INSERT_METRIC_SQL, runId, "denied", denied);
        jdbcTemplate.update(INSERT_METRIC_SQL, runId, "waits", waits);
        jdbcTemplate.update(INSERT_METRIC_SQL, runId, "intents", intents);
        jdbcTemplate.update(INSERT_METRIC_SQL, runId, "signal_waits", signalWaits);
        jdbcTemplate.update(INSERT_METRIC_SQL, runId, "arrived", arrived);
    }
}
