ALTER TABLE detector DROP CONSTRAINT ck_detector_road_role;
ALTER TABLE detector ADD CONSTRAINT ck_detector_road_role
        CHECK (road_role IN('MAIN','PARALLEL','CROSS','EXTENSION','EXIT_SINK','OTHER'));