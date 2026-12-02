package com.ptr.etl;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

@Component
public class EtlMasterLoader implements ApplicationRunner {

    private final EtlService etlService;
    private final boolean loadOnStartup;

    public EtlMasterLoader(
            EtlService etlService,
            @Value("${ptr.etl.load-master-on-startup:false}") boolean loadOnStartup) {
        this.etlService = etlService;
        this.loadOnStartup = loadOnStartup;
    }

    @Override
    public void run(ApplicationArguments args) throws Exception {
        if (!loadOnStartup) {
            return;
        }
        etlService.loadDetectorMaster();
    }
}