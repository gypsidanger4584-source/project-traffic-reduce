package com.ptr.etl;

import com.ptr.domain.RoadRole;
import java.util.Map;
import org.springframework.boot.context.properties.ConfigurationProperties;


@ConfigurationProperties(prefix = "ptr.etl")
public record RoadRoleProperties(
    String topisDir,
    Map<String, RoadRole> roadRoles

){}