-- Scenario playground: run parameters, pair jobs, metrics.
-- Status QUEUED lives on scenario_job, not sim_run.

ALTER TABLE sim_run ADD COLUMN demand_scale DOUBLE PRECISION NOT NULL DEFAULT 1.0;
ALTER TABLE sim_run ADD COLUMN signal_cycle_sec INTEGER NOT NULL DEFAULT 90;
ALTER TABLE sim_run ADD COLUMN engine VARCHAR(16) NOT NULL DEFAULT 'INTERNAL';

ALTER TABLE sim_run ADD CONSTRAINT ck_sim_run_demand_scale
    CHECK (demand_scale > 0 AND demand_scale <= 3);
ALTER TABLE sim_run ADD CONSTRAINT ck_sim_run_signal_cycle
    CHECK (signal_cycle_sec BETWEEN 20 AND 180);
ALTER TABLE sim_run ADD CONSTRAINT ck_sim_run_engine
    CHECK (engine IN ('INTERNAL', 'SUMO'));

CREATE TABLE run_metric (
    id           BIGSERIAL PRIMARY KEY,
    run_id       BIGINT NOT NULL REFERENCES sim_run (id),
    metric_key   VARCHAR(64) NOT NULL,
    metric_value DOUBLE PRECISION NOT NULL,
    CONSTRAINT uq_run_metric UNIQUE (run_id, metric_key)
);

CREATE INDEX idx_run_metric_run_id ON run_metric (run_id);

CREATE TABLE scenario_job (
    id                BIGSERIAL PRIMARY KEY,
    profile_id        BIGINT NOT NULL REFERENCES demand_profile (id),
    demand_scale      DOUBLE PRECISION NOT NULL,
    signal_cycle_sec  INTEGER NOT NULL,
    ticks             INTEGER NOT NULL,
    baseline_run_id   BIGINT REFERENCES sim_run (id),
    coop_run_id       BIGINT REFERENCES sim_run (id),
    status            VARCHAR(16) NOT NULL,
    error_message     TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at       TIMESTAMPTZ,
    CONSTRAINT ck_scenario_job_status
        CHECK (status IN ('QUEUED', 'RUNNING', 'DONE', 'FAILED')),
    CONSTRAINT ck_scenario_job_scale
        CHECK (demand_scale > 0 AND demand_scale <= 3),
    CONSTRAINT ck_scenario_job_cycle
        CHECK (signal_cycle_sec BETWEEN 20 AND 180),
    CONSTRAINT ck_scenario_job_ticks
        CHECK (ticks BETWEEN 10 AND 3600)
);
