package com.parkcar.module.report.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;
import java.util.Map;

/**
 * 报表聚合查询
 */
@Mapper
public interface ReportMapper {

    /**
     * 按日/月/年营收汇总（已支付订单），areaId 为空时统计全部区域
     */
    @Select("<script>" +
            "SELECT DATE_FORMAT(create_time, '${fmt}') AS `date`, " +
            "COUNT(*) AS orderCount, COALESCE(SUM(paid_amount), 0) AS amount " +
            "FROM billing_order " +
            "WHERE status = 1 AND deleted = 0 " +
            "AND create_time &gt;= #{start} AND create_time &lt;= #{end} " +
            "<if test='areaId != null'> AND area_id = #{areaId} </if>" +
            "GROUP BY DATE_FORMAT(create_time, '${fmt}') ORDER BY `date`" +
            "</script>")
    List<Map<String, Object>> revenueByDate(@Param("start") String start,
                                            @Param("end") String end,
                                            @Param("fmt") String fmt,
                                            @Param("areaId") Long areaId);

    /**
     * 按支付方式汇总，areaId 为空时统计全部区域
     */
    @Select("<script>" +
            "SELECT pay_type, COUNT(*) AS orderCount, COALESCE(SUM(paid_amount), 0) AS amount " +
            "FROM billing_order " +
            "WHERE status = 1 AND deleted = 0 " +
            "AND create_time &gt;= #{start} AND create_time &lt;= #{end} " +
            "<if test='areaId != null'> AND area_id = #{areaId} </if>" +
            "GROUP BY pay_type" +
            "</script>")
    List<Map<String, Object>> revenueByPayType(@Param("start") String start,
                                               @Param("end") String end,
                                               @Param("areaId") Long areaId);

    /**
     * 每日入场车次，areaId 为空时统计全部区域
     */
    @Select("<script>" +
            "SELECT DATE(in_time) AS `date`, COUNT(*) AS count " +
            "FROM parking_record " +
            "WHERE in_time &gt;= #{start} AND in_time &lt;= #{end} AND deleted = 0 " +
            "<if test='areaId != null'> AND area_id = #{areaId} </if>" +
            "GROUP BY DATE(in_time) ORDER BY `date`" +
            "</script>")
    List<Map<String, Object>> inTrafficByDate(@Param("start") String start,
                                              @Param("end") String end,
                                              @Param("areaId") Long areaId);

    /**
     * 每日出场车次，areaId 为空时统计全部区域
     */
    @Select("<script>" +
            "SELECT DATE(out_time) AS `date`, COUNT(*) AS count " +
            "FROM parking_record " +
            "WHERE out_time &gt;= #{start} AND out_time &lt;= #{end} AND deleted = 0 " +
            "<if test='areaId != null'> AND area_id = #{areaId} </if>" +
            "GROUP BY DATE(out_time) ORDER BY `date`" +
            "</script>")
    List<Map<String, Object>> outTrafficByDate(@Param("start") String start,
                                               @Param("end") String end,
                                               @Param("areaId") Long areaId);
}
