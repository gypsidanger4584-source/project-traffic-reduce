package com.ptr.grid;

import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.redis.core.Cursor;
import org.springframework.data.redis.core.ScanOptions;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

/**
 * Occupancy counter per cell. Not a mutex: up to {@code capacity} holders.
 * TTL is crash cleanup, refreshed on enter.
 */
@Component("redisCellSlotGate")
@ConditionalOnProperty(name = "ptr.grid.gate", havingValue = "redis")
public class RedisCellSlotGate implements CellSlotGate {

    private static final Logger log = LoggerFactory.getLogger(RedisCellSlotGate.class);
    private static final int TTL_SEC = 3600;

    private static final DefaultRedisScript<Long> TRY_ENTER = script("""
            local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
            if cur >= tonumber(ARGV[1]) then
              return 0
            end
            redis.call('INCR', KEYS[1])
            redis.call('EXPIRE', KEYS[1], ARGV[2])
            return 1
            """);

    private static final DefaultRedisScript<Long> LEAVE = script("""
            local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
            if cur <= 0 then
              redis.call('DEL', KEYS[1])
              return 0
            end
            local nxt = redis.call('DECR', KEYS[1])
            if nxt <= 0 then
              redis.call('DEL', KEYS[1])
            end
            return nxt
            """);

    private final StringRedisTemplate redis;
    private final String prefix;

    public RedisCellSlotGate(
            StringRedisTemplate redis,
            @Value("${ptr.redis-key-prefix:ptr:}") String prefix) {
        this.redis = redis;
        this.prefix = prefix;
        log.info("RedisCellSlotGate active prefix={}", prefix);
    }

    @Override
    public boolean tryEnter(String runKey, int cell, int capacity) {
        Long ok = redis.execute(
                TRY_ENTER,
                List.of(key(runKey, cell)),
                Integer.toString(capacity),
                Integer.toString(TTL_SEC));
        return ok != null && ok == 1L;
    }

    @Override
    public void leave(String runKey, int cell) {
        redis.execute(LEAVE, List.of(key(runKey, cell)));
    }

    @Override
    public void clear(String runKey) {
        String match = prefix + runKey + ":cell:*";
        List<String> keys = new ArrayList<>();
        ScanOptions options = ScanOptions.scanOptions().match(match).count(64).build();
        try (Cursor<String> cursor = redis.scan(options)) {
            while (cursor.hasNext()) {
                keys.add(cursor.next());
            }
        }
        if (!keys.isEmpty()) {
            redis.delete(keys);
        }
    }

    private String key(String runKey, int cell) {
        return prefix + runKey + ":cell:" + cell;
    }

    private static DefaultRedisScript<Long> script(String lua) {
        DefaultRedisScript<Long> script = new DefaultRedisScript<>();
        script.setScriptText(lua);
        script.setResultType(Long.class);
        return script;
    }
}
