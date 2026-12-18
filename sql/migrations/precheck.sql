SELECT plate_no, COUNT(*) FROM parking_record WHERE status=0 AND deleted=0 GROUP BY plate_no HAVING COUNT(*)>1;
SELECT space_id, COUNT(*) FROM parking_record WHERE status=0 AND deleted=0 AND space_id IS NOT NULL GROUP BY space_id HAVING COUNT(*)>1;
SELECT plate_no, COUNT(*) FROM membership_card WHERE status=1 AND deleted=0 AND end_time>=NOW() GROUP BY plate_no HAVING COUNT(*)>1;
SELECT record_id, COUNT(*) FROM billing_order WHERE record_id IS NOT NULL GROUP BY record_id HAVING COUNT(*)>1;
