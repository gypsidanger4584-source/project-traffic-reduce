package com.ptr.etl;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

@Component
public class EtlMasterLoader implements ApplicationRunner {

    private final EtlService etlService;
    private final boolean loadMasterOnStartup;
    private final boolean loadRawOnStartup;

    public EtlMasterLoader(
            EtlService etlService,
            @Value("${ptr.etl.load-master-on-startup:false}") boolean loadMasterOnStartup,
            @Value("${ptr.etl.load-raw-on-startup:false}") boolean loadRawOnStartup) {
        this.etlService = etlService;
        this.loadMasterOnStartup = loadMasterOnStartup;
        this.loadRawOnStartup = loadRawOnStartup;
    }

    @Override
    public void run(ApplicationArguments args) throws Exception {
        if (loadRawOnStartup) {
            etlService.loadDetectorMaster();
            etlService.loadRawHourly();
            return;
        }
        if (loadMasterOnStartup) {
            etlService.loadDetectorMaster();
        }
    }
}