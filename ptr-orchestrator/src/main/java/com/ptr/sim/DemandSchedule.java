package com.ptr.sim;

import java.util.HashMap;
import java.util.Map;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;

public class DemandSchedule {

    private final Map<Integer, Integer> vphByHour;

    public DemandSchedule(Map<Integer, Integer> vphByHour) {
        this.vphByHour = Map.copyOf(vphByHour);
    }

    public int spawnPerTick(int hour) {
        int vph = vphByHour.getOrDefault(hour,0);
        return vph / 3600;
    }

    public static DemandSchedule load(
            JdbcTemplate jdbc, long profileId, List<String> codes) {
        String placeholders = String.join(",", codes.stream().map(c ->"?").toList());
        String sql = """
                SELECT s.hour, COALESCE(SUM(s.vehs_per_hour),0)
                FROM demand_profile_slot s
                JOIN detector_direction dd ON dd.id = s.detector_direction_id
                JOIN detector d ON d.id = dd.detector_id
                WHERE s.profile_id = ?
                    AND dd.dir = 'IN'
                    AND d.code IN (%s)
                GROUP BY s.hour
                ORDER BY s.hour
                """.formatted(placeholders);

            Map<Integer, Integer> map = new HashMap<>();
            List<Object> args = new java.util.ArrayList<>();
            args.add(profileId);
            args.addAll(codes);
            jdbc.query(sql, rs -> {
                map.put(rs.getInt(1), rs.getInt(2));
            }, args.toArray());
            return new DemandSchedule(map);
            }
    
}
