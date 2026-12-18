package com.parkcar.module.parking.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.parkcar.common.BizException;
import com.parkcar.common.PageResult;
import com.parkcar.module.billing.dto.BillingDetail;
import com.parkcar.module.billing.entity.BillingOrder;
import com.parkcar.module.billing.entity.BillingRule;
import com.parkcar.module.billing.entity.PaymentRecord;
import com.parkcar.module.billing.mapper.BillingOrderMapper;
import com.parkcar.module.billing.mapper.PaymentRecordMapper;
import com.parkcar.module.billing.service.BillingService;
import com.parkcar.module.blacklist.entity.Blacklist;
import com.parkcar.module.blacklist.mapper.BlacklistMapper;
import com.parkcar.module.membership.entity.MembershipCard;
import com.parkcar.module.membership.mapper.MembershipCardMapper;
import com.parkcar.module.parking.entity.ParkingRecord;
import com.parkcar.module.parking.mapper.ParkingRecordMapper;
import com.parkcar.module.space.entity.ParkingArea;
import com.parkcar.module.space.entity.ParkingSpace;
import com.parkcar.module.space.mapper.ParkingAreaMapper;
import com.parkcar.module.space.mapper.ParkingSpaceMapper;
import com.parkcar.module.user.service.OperationLogService;
import com.parkcar.security.AreaScopeHelper;
import com.parkcar.security.UserContext;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;
import java.util.stream.Collectors;

/**
 * 车辆出入场服务（核心）
 */
@Service
@RequiredArgsConstructor
public class ParkingService {

    private final ParkingRecordMapper recordMapper;
    private final ParkingSpaceMapper spaceMapper;
    private final ParkingAreaMapper areaMapper;
    private final BillingOrderMapper orderMapper;
    private final PaymentRecordMapper paymentRecordMapper;
    private final MembershipCardMapper cardMapper;
    private final BlacklistMapper blacklistMapper;
    private final BillingService billingService;
    private final OperationLogService logService;
    private final AreaScopeHelper areaScope;

    // ==================== 入场 ====================

    @Transactional
    public Map<String, Object> vehicleIn(String plateNo, Long spaceId, Long areaId, String remark) {
        plateNo = normalizePlate(plateNo);

        areaScope.checkAreaAccess(areaId, "无权在该停车场入场");
        ParkingArea area = areaMapper.selectOne(new LambdaQueryWrapper<ParkingArea>()
                .eq(ParkingArea::getId, areaId).last("FOR SHARE"));
        if (area == null || !Integer.valueOf(1).equals(area.getStatus())) {
            throw BizException.conflict("停车场不存在或已停用");
        }

        // 1. 校验重复入场
        Long exist = recordMapper.selectCount(new LambdaQueryWrapper<ParkingRecord>()
                .eq(ParkingRecord::getPlateNo, plateNo)
                .eq(ParkingRecord::getStatus, 0));
        if (exist != null && exist > 0) {
            throw BizException.conflict("车牌[" + plateNo + "]已在场内");
        }

        // 2. 黑名单拦截
        Blacklist black = blacklistMapper.selectOne(new LambdaQueryWrapper<Blacklist>()
                .eq(Blacklist::getPlateNo, plateNo)
                .eq(Blacklist::getStatus, 1));
        if (black != null) {
            String reason = StringUtils.hasText(black.getReason()) ? "，原因：" + black.getReason() : "";
            logService.save("出入场", "车辆入场被拦截", "车牌[" + plateNo + "]在黑名单中，禁止入场" + reason);
            throw BizException.conflict("车牌[" + plateNo + "]在黑名单中，禁止入场" + reason);
        }

        // 3. 分配车位
        Long allocatedSpaceId = spaceId;
        boolean autoSpace = false;
        if (allocatedSpaceId == null) {
            ParkingSpace space = findFreeSpace(areaId);
            if (space == null) {
                throw BizException.conflict("无可用车位");
            }
            allocatedSpaceId = space.getId();
            autoSpace = true;
        } else {
            ParkingSpace target = spaceMapper.selectById(allocatedSpaceId);
            if (target == null) {
                throw BizException.conflict("车位不存在");
            }
            if (!areaId.equals(target.getAreaId())) {
                throw BizException.badRequest("所选车位不属于该停车场，请重新选择");
            }
            areaScope.checkAreaAccess(target.getAreaId(), "无权在[" + areaName(target.getAreaId()) + "]停车场入场");
            occupySpace(allocatedSpaceId, areaId);
        }

        // 4. 月卡判断（按实际入场区域：月卡仅在其所属停车场或全场通用卡有效）
        ParkingSpace space = spaceMapper.selectById(allocatedSpaceId);
        LocalDateTime enteredAt = LocalDateTime.now().withNano(0);
        MembershipCard card = validCard(plateNo, space.getAreaId(), enteredAt);

        // 5. 创建在场记录
        ParkingRecord record = new ParkingRecord();
        record.setPlateNo(plateNo);
        record.setSpaceId(allocatedSpaceId);
        record.setAreaId(space.getAreaId());
        record.setInTime(enteredAt);
        record.setStatus(0);
        record.setIsMember(card == null ? 0 : 1);
        record.setCardId(card == null ? null : card.getId());
        record.setChargeAmount(BigDecimal.ZERO);
        record.setPaidAmount(BigDecimal.ZERO);
        record.setDiscountAmount(BigDecimal.ZERO);
        record.setOperatorIn(UserContext.userId());
        record.setRemark(remark);
        try {
            recordMapper.insert(record);
        } catch (org.springframework.dao.DuplicateKeyException ex) {
            throw BizException.conflict("车牌或车位已有在场记录，请刷新");
        }

        logService.save("出入场", "车辆入场", "车牌[" + plateNo + "]入场，车位[" + space.getSpaceNo() + "]");

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("recordId", record.getId());
        data.put("plateNo", plateNo);
        data.put("spaceId", allocatedSpaceId);
        data.put("spaceNo", space.getSpaceNo());
        data.put("inTime", record.getInTime());
        data.put("isMember", card != null);
        data.put("autoSpace", autoSpace);
        return data;
    }

    // ==================== 查询 ====================

    public PageResult<Map<String, Object>> currentPage(long page, long size, String plateNo) {
        LambdaQueryWrapper<ParkingRecord> qw = new LambdaQueryWrapper<>();
        qw.eq(ParkingRecord::getStatus, 0);
        List<Long> visible = areaScope.visibleAreaIds();
        if (visible != null) {
            if (visible.isEmpty()) {
                return PageResult.of(0, page, size, new ArrayList<>());
            }
            qw.in(ParkingRecord::getAreaId, visible);
        }
        qw.like(StringUtils.hasText(plateNo), ParkingRecord::getPlateNo, plateNo);
        qw.orderByDesc(ParkingRecord::getId);
        Page<ParkingRecord> p = recordMapper.selectPage(new Page<>(page, size), qw);
        List<Map<String, Object>> records = p.getRecords().stream().map(this::toCurrentView).collect(Collectors.toList());
        return PageResult.of(p.getTotal(), page, size, records);
    }

    public PageResult<Map<String, Object>> historyPage(long page, long size, String plateNo, Long areaId,
                                                       LocalDateTime startTime, LocalDateTime endTime) {
        LambdaQueryWrapper<ParkingRecord> qw = new LambdaQueryWrapper<>();
        qw.eq(ParkingRecord::getStatus, 1);
        List<Long> visible = areaScope.visibleAreaIds();
        if (visible != null) {
            if (visible.isEmpty()) {
                return PageResult.of(0, page, size, new ArrayList<>());
            }
            qw.in(ParkingRecord::getAreaId, visible);
        }
        qw.eq(areaId != null, ParkingRecord::getAreaId, areaId);
        qw.like(StringUtils.hasText(plateNo), ParkingRecord::getPlateNo, plateNo);
        qw.ge(startTime != null, ParkingRecord::getInTime, startTime);
        qw.le(endTime != null, ParkingRecord::getInTime, endTime);
        qw.orderByDesc(ParkingRecord::getId);
        Page<ParkingRecord> p = recordMapper.selectPage(new Page<>(page, size), qw);
        List<Map<String, Object>> records = p.getRecords().stream().map(r -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", r.getId());
            m.put("plateNo", r.getPlateNo());
            m.put("spaceNo", r.getSpaceId() == null ? "" : spaceNo(r.getSpaceId()));
            m.put("areaName", r.getAreaId() == null ? "" : areaName(r.getAreaId()));
            m.put("inTime", r.getInTime());
            m.put("outTime", r.getOutTime());
            m.put("durationMinutes", durationMinutes(r));
            m.put("isMember", r.getIsMember());
            m.put("chargeAmount", r.getChargeAmount());
            m.put("paidAmount", r.getPaidAmount());
            m.put("discountAmount", r.getDiscountAmount());
            return m;
        }).collect(Collectors.toList());
        return PageResult.of(p.getTotal(), page, size, records);
    }

    // ==================== 出场 ====================

    public Map<String, Object> outPreview(String plateNo) {
        plateNo = normalizePlate(plateNo);
        ParkingRecord record = currentInRecord(plateNo);
        areaScope.checkAreaAccess(record.getAreaId(), "无权操作该停车场的车辆");
        BillingRule rule = billingService.activeRule(record.getAreaId());
        // 出场时实时判断月卡有效性：有效期内免费，过期/无卡按普通规则计费
        LocalDateTime outTime = LocalDateTime.now().withNano(0);
        MembershipCard card = validCard(record.getPlateNo(), record.getAreaId(), outTime);
        boolean memberFree = card != null;
        BillingDetail detail = billingService.calculateDetail(record.getInTime(), outTime, rule, memberFree);
        Map<String, Object> data = toPreview(record, rule, memberFree, detail, outTime);
        logService.save("出入场", "出场试算", "车牌[" + plateNo + "]试算金额" + detail.getTotal());
        return data;
    }

    @Transactional
    public Map<String, Object> outSettle(Long recordId, Integer payType, BigDecimal discount, String remark,
                                          BigDecimal expectedAmount, boolean expectedMemberFree) {
        // 行锁防止并发出场
        ParkingRecord record = recordMapper.selectInRecordForUpdate(recordId);
        if (record == null) {
            throw BizException.conflict("未找到在场记录或该车辆正在结算中");
        }
        areaScope.checkAreaAccess(record.getAreaId(), "无权操作该停车场的车辆");
        BillingRule rule = billingService.activeRule(record.getAreaId());
        // 出场时实时判断月卡有效性：有效期内免费，过期/无卡按普通规则计费
        LocalDateTime outTime = LocalDateTime.now().withNano(0);
        MembershipCard card = validCard(record.getPlateNo(), record.getAreaId(), outTime);
        boolean memberFree = card != null;
        BigDecimal amount = billingService.calculate(record.getInTime(), outTime, rule, memberFree);
        if (amount.compareTo(expectedAmount) != 0 || memberFree != expectedMemberFree) {
            throw BizException.conflict("费用或月卡资格已变化，请重新试算后确认");
        }
        if (!memberFree && (payType == null || payType < 1 || payType > 3)) {
            throw BizException.badRequest("请选择有效的支付方式");
        }
        discount = discount == null ? BigDecimal.ZERO : discount;
        if (discount.stripTrailingZeros().scale() > 2 || discount.compareTo(BigDecimal.ZERO) < 0 || discount.compareTo(amount) > 0) {
            throw BizException.badRequest("减免金额不合法");
        }
        BigDecimal payable = amount.subtract(discount);
        Integer finalPayType = payType;
        if (memberFree) {
            payable = BigDecimal.ZERO;
            discount = BigDecimal.ZERO;
            finalPayType = 4; // 月卡抵扣
        }

        // 生成订单
        BillingOrder order = new BillingOrder();
        order.setOrderNo(genOrderNo());
        order.setRecordId(record.getId());
        order.setAreaId(record.getAreaId());
        order.setPlateNo(record.getPlateNo());
        order.setAmount(amount);
        order.setDiscount(discount);
        order.setPaidAmount(payable);
        order.setPayType(finalPayType);
        order.setStatus(1);
        order.setOperatorId(UserContext.userId());
        order.setPayTime(outTime);
        order.setRemark(remark);
        orderMapper.insert(order);

        // 支付流水
        if (finalPayType != null && finalPayType != 4) {
            PaymentRecord payment = new PaymentRecord();
            payment.setOrderId(order.getId());
            payment.setPayType(finalPayType);
            payment.setAmount(payable);
            payment.setStatus(1);
            payment.setOperatorId(UserContext.userId());
            payment.setPayTime(outTime);
            paymentRecordMapper.insert(payment);
        }

        // 更新停车记录
        ParkingRecord update = new ParkingRecord();
        update.setId(record.getId());
        update.setOutTime(outTime);
        update.setStatus(1);
        update.setBillingRuleId(rule.getId());
        update.setChargeAmount(amount);
        update.setPaidAmount(payable);
        update.setDiscountAmount(discount);
        update.setIsMember(memberFree ? 1 : 0);
        if (card != null) {
            update.setCardId(card.getId());
        }
        update.setOperatorOut(UserContext.userId());
        recordMapper.updateById(update);

        // 释放车位
        if (record.getSpaceId() != null) {
            releaseSpace(record.getSpaceId());
        }

        String spaceNo = record.getSpaceId() == null ? "" : spaceNo(record.getSpaceId());
        logService.save("出入场", "车辆出场", "车牌[" + record.getPlateNo() + "]出场，实收" + payable
                + (finalPayType == 4 ? "(月卡)" : ""));

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("orderNo", order.getOrderNo());
        data.put("recordId", record.getId());
        data.put("plateNo", record.getPlateNo());
        data.put("amount", amount);
        data.put("discount", discount);
        data.put("paidAmount", payable);
        data.put("payType", finalPayType);
        data.put("outTime", update.getOutTime());
        data.put("spaceNo", spaceNo);
        return data;
    }

    @Transactional
    public Map<String, Object> manualOut(Long recordId, String remark) {
        ParkingRecord record = recordMapper.selectInRecordForUpdate(recordId);
        if (record == null || record.getStatus() != 0) {
            throw BizException.conflict("未找到在场记录");
        }
        areaScope.checkAreaAccess(record.getAreaId(), "无权操作该停车场的车辆");
        ParkingRecord update = new ParkingRecord();
        update.setId(record.getId());
        update.setOutTime(LocalDateTime.now());
        update.setStatus(2); // 异常完结
        update.setOperatorOut(UserContext.userId());
        update.setRemark(remark);
        recordMapper.updateById(update);
        if (record.getSpaceId() != null) {
            releaseSpace(record.getSpaceId());
        }
        logService.save("出入场", "手工出场", "车牌[" + record.getPlateNo() + "]手工完结");
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("recordId", record.getId());
        data.put("plateNo", record.getPlateNo());
        data.put("outTime", update.getOutTime());
        return data;
    }

    // ==================== 私有方法 ====================

    private String normalizePlate(String plateNo) {
        if (!StringUtils.hasText(plateNo)) {
            throw BizException.badRequest("车牌号不能为空");
        }
        return plateNo.trim().toUpperCase();
    }

    private ParkingRecord currentInRecord(String plateNo) {
        ParkingRecord record = recordMapper.selectOne(new LambdaQueryWrapper<ParkingRecord>()
                .eq(ParkingRecord::getPlateNo, plateNo)
                .eq(ParkingRecord::getStatus, 0));
        if (record == null) {
            throw BizException.notFound("未找到车牌[" + plateNo + "]的在场记录");
        }
        return record;
    }

    private MembershipCard validCard(String plateNo, Long areaId, LocalDateTime at) {
        // 月卡仅在其所属停车场(areaId 匹配)或全场通用卡(areaId 为空)有效
        return cardMapper.selectOne(new LambdaQueryWrapper<MembershipCard>()
                .eq(MembershipCard::getPlateNo, plateNo)
                .eq(MembershipCard::getStatus, 1)
                .le(MembershipCard::getStartTime, at)
                .ge(MembershipCard::getEndTime, at)
                .and(areaId != null, w -> w.isNull(MembershipCard::getAreaId)
                        .or().eq(MembershipCard::getAreaId, areaId))
                .last("LIMIT 1"));
    }

    private ParkingSpace findFreeSpace(Long areaId) {
        LambdaQueryWrapper<ParkingSpace> qw = new LambdaQueryWrapper<>();
        qw.eq(ParkingSpace::getStatus, 0);
        List<Long> visible = areaScope.visibleAreaIds();
        if (visible != null) {
            // 收费员：仅能在负责区域内自动分配
            if (areaId != null) {
                if (!visible.contains(areaId)) {
                    throw BizException.forbidden("无权在[" + areaName(areaId) + "]停车场入场");
                }
                qw.eq(ParkingSpace::getAreaId, areaId);
            } else if (!visible.isEmpty()) {
                qw.in(ParkingSpace::getAreaId, visible);
            } else {
                return null; // 未分配任何负责区域
            }
        } else {
            qw.eq(areaId != null, ParkingSpace::getAreaId, areaId);
        }
        qw.orderByAsc(ParkingSpace::getSpaceNo);
        List<ParkingSpace> spaces = spaceMapper.selectList(qw);
        if (spaces.isEmpty()) {
            return null;
        }
        // 原子占位：状态=0 且 id=目标 时更新为占用，失败则换下一个
        for (ParkingSpace s : spaces) {
            int rows = spaceMapper.update(null, new LambdaUpdateWrapper<ParkingSpace>()
                    .eq(ParkingSpace::getId, s.getId())
                    .eq(ParkingSpace::getAreaId, areaId)
                    .eq(ParkingSpace::getStatus, 0)
                    .set(ParkingSpace::getStatus, 1));
            if (rows > 0) {
                return s;
            }
        }
        return null;
    }

    private void occupySpace(Long spaceId, Long areaId) {
        int rows = spaceMapper.update(null, new LambdaUpdateWrapper<ParkingSpace>()
                .eq(ParkingSpace::getId, spaceId)
                .eq(ParkingSpace::getAreaId, areaId)
                .eq(ParkingSpace::getStatus, 0)
                .set(ParkingSpace::getStatus, 1));
        if (rows == 0) {
            throw BizException.conflict("车位不存在或已被占用");
        }
    }

    private void releaseSpace(Long spaceId) {
        int rows = spaceMapper.update(null, new LambdaUpdateWrapper<ParkingSpace>()
                .eq(ParkingSpace::getId, spaceId)
                .eq(ParkingSpace::getStatus, 1)
                .set(ParkingSpace::getStatus, 0));
        if (rows != 1) {
            throw BizException.conflict("车位状态异常，未完成出场，请核对");
        }
    }

    private String spaceNo(Long spaceId) {
        ParkingSpace space = spaceMapper.selectById(spaceId);
        return space == null ? "" : space.getSpaceNo();
    }

    private String areaName(Long areaId) {
        ParkingArea area = areaMapper.selectById(areaId);
        return area == null ? "" : area.getName();
    }

    private long durationMinutes(ParkingRecord r) {
        LocalDateTime end = r.getOutTime() == null ? LocalDateTime.now() : r.getOutTime();
        return Math.max(0, Duration.between(r.getInTime(), end).toMinutes());
    }

    private Map<String, Object> toCurrentView(ParkingRecord r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", r.getId());
        m.put("plateNo", r.getPlateNo());
        m.put("spaceNo", r.getSpaceId() == null ? "" : spaceNo(r.getSpaceId()));
        m.put("areaName", r.getAreaId() == null ? "" : areaName(r.getAreaId()));
        m.put("inTime", r.getInTime());
        m.put("durationMinutes", durationMinutes(r));
        m.put("isMember", r.getIsMember());
        m.put("remark", r.getRemark());
        return m;
    }

    private Map<String, Object> toPreview(ParkingRecord r, BillingRule rule, boolean memberFree, BillingDetail detail, LocalDateTime outTime) {
        Map<String, Object> ruleMap = new LinkedHashMap<>();
        ruleMap.put("ruleId", rule.getId());
        ruleMap.put("name", rule.getName());
        ruleMap.put("ruleType", rule.getRuleType());
        ruleMap.put("freeMinutes", rule.getFreeMinutes());
        ruleMap.put("firstHourFee", rule.getFirstHourFee());
        ruleMap.put("hourlyFee", rule.getHourlyFee());
        ruleMap.put("maxDailyFee", rule.getMaxDailyFee());

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("recordId", r.getId());
        m.put("plateNo", r.getPlateNo());
        m.put("inTime", r.getInTime());
        m.put("outTime", outTime);
        m.put("durationMinutes", Duration.between(r.getInTime(), outTime).toMinutes());
        m.put("isMember", r.getIsMember());
        m.put("memberFree", memberFree);
        m.put("spaceNo", r.getSpaceId() == null ? "" : spaceNo(r.getSpaceId()));
        m.put("rule", ruleMap);
        m.put("amount", detail.getTotal());
        m.put("feeItems", detail.getItems());
        m.put("discount", BigDecimal.ZERO);
        m.put("payableAmount", detail.getTotal());
        return m;
    }

    private String genOrderNo() {
        return LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMddHHmmss"))
                + String.format("%06d", ThreadLocalRandom.current().nextInt(1000000));
    }
}
