package com.parkcar;

import com.parkcar.common.BizException;
import com.parkcar.module.billing.entity.BillingRule;
import com.parkcar.module.billing.mapper.BillingOrderMapper;
import com.parkcar.module.billing.service.BillingService;
import com.parkcar.module.membership.mapper.MembershipCardMapper;
import com.parkcar.module.parking.entity.ParkingRecord;
import com.parkcar.module.parking.mapper.ParkingRecordMapper;
import com.parkcar.module.parking.service.ParkingService;
import com.parkcar.module.space.entity.ParkingArea;
import com.parkcar.module.space.mapper.ParkingAreaMapper;
import com.parkcar.module.space.mapper.ParkingSpaceMapper;
import com.parkcar.security.AreaScopeHelper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ParkingServiceTest {
    @Mock ParkingRecordMapper records;
    @Mock ParkingSpaceMapper spaces;
    @Mock ParkingAreaMapper areas;
    @Mock BillingOrderMapper orders;
    @Mock MembershipCardMapper cards;
    @Mock BillingService billing;
    @Mock AreaScopeHelper scope;
    @InjectMocks ParkingService service;

    @Test
    void disabledAreaRejectsEntryBeforeAllocation() {
        ParkingArea area = new ParkingArea();
        area.setStatus(0);
        when(areas.selectOne(any())).thenReturn(area);
        assertThrows(BizException.class, () -> service.vehicleIn("京A12345", null, 1L, null));
        verifyNoInteractions(records, spaces);
    }

    @Test
    void manualExitRequiresLockedActiveRecord() {
        assertThrows(BizException.class, () -> service.manualOut(1L, null));
        verify(records).selectInRecordForUpdate(1L);
        verifyNoInteractions(orders, spaces);
    }

    @Test
    void changedPriceRejectsSettlementBeforeWriting() {
        ParkingRecord record = new ParkingRecord();
        record.setPlateNo("京A12345");
        record.setAreaId(1L);
        record.setInTime(LocalDateTime.now().minusHours(2));
        when(records.selectInRecordForUpdate(1L)).thenReturn(record);
        when(billing.activeRule(1L)).thenReturn(new BillingRule());
        when(billing.calculate(any(), any(), any(), eq(false))).thenReturn(BigDecimal.TEN);
        assertThrows(BizException.class, () -> service.outSettle(1L, 1, null, null, BigDecimal.ONE, false));
        verifyNoInteractions(orders, spaces);
        verify(records, never()).updateById(any(ParkingRecord.class));
    }
}
