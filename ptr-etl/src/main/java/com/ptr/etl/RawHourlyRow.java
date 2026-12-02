package com.ptr.etl;

import java.time.LocalDate;
import com.ptr.domain.Direction;

public record RawHourlyRow(

    String stationCode,
    Direction direction,
    LocalDate obsDate,
    int hour,
    Integer volume,
    String dayOfWeek,
    String sourceFile
){}
    

