package com.ptr.sim;

import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "ptr.detectors")
public record DetectorsProperties(
    List<String> core,
    List<String> exitSink
) {
    
}
