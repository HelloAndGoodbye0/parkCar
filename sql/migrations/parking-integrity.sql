-- 仅用于旧库。先备份、暂停写入并执行 precheck.sql，所有查询均无结果后执行一次。
-- MySQL DDL 隐式提交。不要在已有数据的环境重跑 init.sql。
UPDATE membership_card SET status = 0 WHERE status = 1 AND deleted = 0 AND end_time < NOW();

ALTER TABLE parking_record
    ADD active_plate VARCHAR(20) GENERATED ALWAYS AS (IF(status = 0 AND deleted = 0, plate_no, NULL)) VIRTUAL,
    ADD active_space BIGINT GENERATED ALWAYS AS (IF(status = 0 AND deleted = 0, space_id, NULL)) VIRTUAL,
    ADD UNIQUE KEY uk_active_plate (active_plate),
    ADD UNIQUE KEY uk_active_space (active_space);

ALTER TABLE membership_card
    ADD active_card_plate VARCHAR(20) GENERATED ALWAYS AS (IF(status = 1 AND deleted = 0, plate_no, NULL)) VIRTUAL,
    ADD UNIQUE KEY uk_active_card_plate (active_card_plate);

ALTER TABLE billing_order
    ADD UNIQUE KEY uk_record_order (record_id);
