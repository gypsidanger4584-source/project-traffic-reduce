package com.ptr.vehicle;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.domain.Range;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "ptr.grid.gate", havingValue = "redis")
public class RedisIntentBus implements IntentBus {

    private static final Logger log = LoggerFactory.getLogger(RedisIntentBus.class);
    private static final int TTL_SEC = 3600;

    private final StringRedisTemplate redis;
    private final String prefix;

    public RedisIntentBus(
            StringRedisTemplate redis,
            @Value("${ptr.redis-key-prefix:ptr:}") String prefix) {
        this.redis = redis;
        this.prefix = prefix;
        log.info("RedisIntentBus active prefix={}", prefix);
    }

    @Override
    public void publish(String runKey, VehicleIntent intent) {
        String key = streamKey(runKey);
        Map<String, String> body = Map.of(
                "vehicleId", Long.toString(intent.vehicleId()),
                "toCell", Integer.toString(intent.toCell()));
        redis.opsForStream().add(key, body);
        redis.expire(key, Duration.ofSeconds(TTL_SEC));
    }

    @Override
    public int countToward(String runKey, int cell) {
        String want = Integer.toString(cell);
        int n = 0;
        List<MapRecord<String, Object, Object>> rows = redis.opsForStream()
                .range(streamKey(runKey), Range.unbounded());
        if (rows == null) {
            return 0;
        }
        for (MapRecord<String, Object, Object> row : rows) {
            if (want.equals(String.valueOf(row.getValue().get("toCell")))) {
                n++;
            }
        }
        return n;
    }

    @Override
    public int peakCount(String runKey) {
        List<MapRecord<String, Object, Object>> rows = redis.opsForStream()
                .range(streamKey(runKey), Range.unbounded());
        if (rows == null || rows.isEmpty()) {
            return 0;
        }
        java.util.HashMap<String, Integer> counts = new java.util.HashMap<>();
        int peak = 0;
        for (MapRecord<String, Object, Object> row : rows) {
            String cell = String.valueOf(row.getValue().get("toCell"));
            int n = counts.merge(cell, 1, Integer::sum);
            peak = Math.max(peak, n);
        }
        return peak;
    }

    @Override
    public int published(String runKey) {
        Long size = redis.opsForStream().size(streamKey(runKey));
        return size == null ? 0 : size.intValue();
    }

    @Override
    public void clear(String runKey) {
        redis.delete(streamKey(runKey));
    }

    private String streamKey(String runKey) {
        return prefix + runKey + ":intent";
    }
}
