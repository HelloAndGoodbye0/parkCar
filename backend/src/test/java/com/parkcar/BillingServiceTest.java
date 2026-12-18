package com.parkcar;

import com.parkcar.module.billing.entity.BillingRule;
import com.parkcar.module.billing.service.BillingService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.LocalTime;

import static org.junit.jupiter.api.Assertions.assertEquals;

class BillingServiceTest {
    private final BillingService service = new BillingService(null, null);
    private final BillingRule rule = new BillingRule();
    private final LocalDateTime start = LocalDateTime.of(2026, 1, 1, 12, 0);

    BillingServiceTest() {
        rule.setFreeMinutes(15);
        rule.setFirstHourFee(BigDecimal.valueOf(5));
        rule.setHourlyFee(BigDecimal.valueOf(3));
        rule.setMaxDailyFee(BigDecimal.TEN);
    }

    @ParameterizedTest
    @CsvSource({"900,0", "901,5", "4500,5", "4501,8", "10800,10"})
    void feeBoundaries(int seconds, int expected) {
        assertEquals(expected, service.calculate(start, start.plusSeconds(seconds), rule, false).intValueExact());
    }

    @Test
    void midnightPreservesSeconds() {
        LocalDateTime in = start.withHour(23).withMinute(59).withSecond(30);
        assertEquals(5, service.calculate(in, in.plusSeconds(901), rule, false).intValueExact());
    }

    @Test
    void nightChargedOnceAcrossMidnight() {
        rule.setNightStart(LocalTime.of(22, 0));
        rule.setNightEnd(LocalTime.of(6, 0));
        rule.setNightFee(BigDecimal.valueOf(9));
        assertEquals(9, service.calculate(start.withHour(23), start.plusHours(13), rule, false).intValueExact());
        assertEquals(0, service.calculate(start, start.plusDays(2), rule, true).signum());
    }
}
