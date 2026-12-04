CREATE TABLE sim_run(
    id BIGSERIAL PRIMARY KEY,
    profile_id BIGINT NOT NULL REFERENCES demand_profile(id),
    mode VARCHAR(16) NOT NULL,
    status VARCHAR(16) NOT NULL,
    tick_count INTEGER NOT NULL DEFAULT 0,
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_sim_run_mode CHECK (mode In ('BASELINE', 'COOP')),
    CONSTRAINT ck_sim_run_status CHECK (status IN('PENDING', 'RUNNING','COMPLETED','FAILED'))
);

CREATE TABLE tick_log (
    id BIGSERIAL PRIMARY KEY,
    run_id BIGINT NOT NULL REFERENCES sim_run(id),
    tick_no INTEGER NOT NULL,
    sim_time_sec INTEGER NOT NULL,
    vehicle_count INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tick_log_run_tick UNIQUE (run_id, tick_no),
    CONSTRAINT ck_tick_log_tick_no CHECK (tick_no >= 0),
    CONSTRAINT ck_tick_log_duration CHECK (duration_ms >= 0)
);

CREATE INDEX idx_tick_log_run_id ON tick_log (run_id);