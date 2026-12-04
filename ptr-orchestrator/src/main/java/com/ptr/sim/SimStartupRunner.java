package com.ptr.sim;

import com.ptr.domain.SimMode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

@Component
public class SimStartupRunner implements ApplicationRunner {

    private final SimRunner simRunner;
    private final boolean runOnStartup;
    private final long profileId;
    private final SimMode mode;
    private final int ticks;

    public SimStartupRunner(
        SimRunner simRunner,
        @Value("${ptr.sim.run-on-startup:false}") boolean runOnStartup,
        @Value("${ptr.sim.profile-id:1}") long profileId,
        @Value("${ptr.sim.mode:BASELINE}") SimMode mode,
        @Value("${ptr.sim.ticks:100}") int ticks) {
        this.simRunner = simRunner;
        this.runOnStartup = runOnStartup;
        this.profileId = profileId;
        this.mode = mode;
        this.ticks = ticks;
        }

        @Override
        public void run(ApplicationArguments args) {
            if(!runOnStartup) {
                return;
            }

            simRunner.run(profileId, mode, ticks);
        }
}
