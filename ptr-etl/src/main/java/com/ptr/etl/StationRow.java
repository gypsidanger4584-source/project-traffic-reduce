package com.ptr.etl;

import com.ptr.domain.RoadRole;

public record StationRow(String code, String name, double lat, double lon, RoadRole role) {
    
}
