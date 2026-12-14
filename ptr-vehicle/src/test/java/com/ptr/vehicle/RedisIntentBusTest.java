package com.ptr.vehicle;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;

class RedisIntentBusTest {

    private static LettuceConnectionFactory factory;
    private static RedisIntentBus bus;

    @BeforeAll
    static void connect() {
        factory = new LettuceConnectionFactory(new RedisStandaloneConfiguration("localhost", 6379));
        factory.afterPropertiesSet();
        StringRedisTemplate redis = new StringRedisTemplate(factory);
        redis.afterPropertiesSet();
        bus = new RedisIntentBus(redis, "ptr:test:");
    }

    @AfterAll
    static void close() {
        bus.clear("sim:intent");
        factory.destroy();
    }

    @Test
    void streamCountsThenClears() {
        String run = "sim:intent";
        bus.clear(run);
        bus.publish(run, new VehicleIntent(1, 3));
        bus.publish(run, new VehicleIntent(2, 3));
        bus.publish(run, new VehicleIntent(3, 1));
        assertEquals(3, bus.published(run));
        assertEquals(2, bus.countToward(run, 3));
        assertEquals(2, bus.peakCount(run));
        bus.clear(run);
        assertEquals(0, bus.published(run));
    }
}
