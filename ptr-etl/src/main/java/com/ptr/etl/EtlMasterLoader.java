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
    private final boolean filterWeekdayOnStartup;
    private final boolean buildProfilesOnStartup;

    public EtlMasterLoader(
            EtlService etlService,
            @Value("${ptr.etl.load-master-on-startup:false}") boolean loadMasterOnStartup,
            @Value("${ptr.etl.load-raw-on-startup:false}") boolean loadRawOnStartup,
            @Value("${ptr.etl.build-profiles-on-startup:false}") boolean buildProfilesOnStartup,
            @Value("${ptr.etl.filter-weekday-on-startup:false}") boolean filterWeekdayOnStartup) {
        this.etlService = etlService;
        this.loadMasterOnStartup = loadMasterOnStartup;
        this.loadRawOnStartup = loadRawOnStartup;
        this.filterWeekdayOnStartup = filterWeekdayOnStartup;
        this.buildProfilesOnStartup = buildProfilesOnStartup;
    }

    @Override
    public void run(ApplicationArguments args) throws Exception {
        if (loadRawOnStartup) {
            etlService.loadDetectorMaster();
            etlService.loadRawHourly();
            etlService.filterWeekdayToHourly();
            return;
        }

        if(buildProfilesOnStartup){
            etlService.buildDemandProfiles(2025);
            return;
        }
        
        if (filterWeekdayOnStartup){
            etlService.filterWeekdayToHourly();
            return;
        }
        if (loadMasterOnStartup) {
            etlService.loadDetectorMaster();
        }
    }
}