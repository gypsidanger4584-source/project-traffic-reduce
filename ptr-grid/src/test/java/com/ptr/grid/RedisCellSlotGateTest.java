package com.ptr.grid;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;

class RedisCellSlotGateTest {

    private static LettuceConnectionFactory factory;
    private static RedisCellSlotGate gate;

    @BeforeAll
    static void connect() {
        factory = new LettuceConnectionFactory(new RedisStandaloneConfiguration("localhost", 6379));
        factory.afterPropertiesSet();
        StringRedisTemplate redis = new StringRedisTemplate(factory);
        redis.afterPropertiesSet();
        gate = new RedisCellSlotGate(redis, "ptr:test:");
    }

    @AfterAll
    static void close() {
        gate.clear("sim:cap");
        factory.destroy();
    }

    @Test
    void stopsAtCapacityThenLeaveAndClear() {
        String run = "sim:cap";
        gate.clear(run);
        int entered = 0;
        for (int i = 0; i < 25; i++) {
            if (gate.tryEnter(run, 0, 20)) {
                entered++;
            }
        }
        assertEquals(20, entered);
        assertFalse(gate.tryEnter(run, 0, 20));

        gate.leave(run, 0);
        assertTrue(gate.tryEnter(run, 0, 20));

        gate.clear(run);
        assertTrue(gate.tryEnter(run, 0, 20));
        gate.clear(run);
    }
}
