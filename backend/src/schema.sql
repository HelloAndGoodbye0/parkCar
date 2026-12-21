-- SQLite schema v1. All monetary columns store integer cents.

CREATE TABLE sys_user (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL COLLATE NOCASE,
  password TEXT NOT NULL,
  real_name TEXT,
  phone TEXT,
  status INTEGER NOT NULL DEFAULT 1,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  update_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  deleted INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE sys_role (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  remark TEXT,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  update_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  deleted INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE sys_user_role (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  role_id INTEGER NOT NULL
) STRICT;

CREATE TABLE operation_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER,
  username TEXT COLLATE NOCASE,
  module TEXT,
  action TEXT,
  content TEXT,
  ip TEXT,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours'))
) STRICT;

CREATE TABLE parking_area (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  location TEXT,
  space_count INTEGER NOT NULL DEFAULT 0,
  billing_rule_id INTEGER,
  sort INTEGER NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 1,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  update_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  deleted INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE parking_space (
  id INTEGER PRIMARY KEY,
  area_id INTEGER NOT NULL,
  space_no TEXT NOT NULL COLLATE NOCASE,
  type INTEGER NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 0,
  remark TEXT,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  update_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  deleted INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE billing_rule (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  rule_type INTEGER NOT NULL DEFAULT 0,
  free_minutes INTEGER NOT NULL DEFAULT 0,
  first_hour_fee INTEGER NOT NULL DEFAULT 0 CHECK (first_hour_fee>=0),
  hourly_fee INTEGER NOT NULL DEFAULT 0 CHECK (hourly_fee>=0),
  max_daily_fee INTEGER CHECK (max_daily_fee>=0),
  night_start TEXT,
  night_end TEXT,
  night_fee INTEGER CHECK (night_fee>=0),
  is_default INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  remark TEXT,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  update_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  deleted INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE parking_record (
  id INTEGER PRIMARY KEY,
  plate_no TEXT NOT NULL COLLATE NOCASE,
  space_id INTEGER,
  space_no TEXT,
  area_name TEXT,
  area_id INTEGER,
  in_time TEXT NOT NULL,
  out_time TEXT,
  status INTEGER NOT NULL DEFAULT 0,
  is_member INTEGER NOT NULL DEFAULT 0,
  card_id INTEGER,
  billing_rule_id INTEGER,
  charge_amount INTEGER NOT NULL DEFAULT 0 CHECK (charge_amount>=0),
  paid_amount INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount>=0),
  discount_amount INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount>=0),
  operator_in INTEGER,
  operator_out INTEGER,
  remark TEXT,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  update_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  deleted INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE billing_order (
  id INTEGER PRIMARY KEY,
  order_no TEXT NOT NULL,
  record_id INTEGER,
  area_id INTEGER,
  plate_no TEXT COLLATE NOCASE,
  amount INTEGER NOT NULL DEFAULT 0 CHECK (amount>=0),
  discount INTEGER NOT NULL DEFAULT 0 CHECK (discount>=0),
  paid_amount INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount>=0),
  pay_type INTEGER,
  status INTEGER NOT NULL DEFAULT 0,
  operator_id INTEGER,
  pay_time TEXT,
  remark TEXT,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  update_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  deleted INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE payment_record (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL,
  pay_type INTEGER NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0 CHECK (amount>=0),
  transaction_no TEXT,
  status INTEGER NOT NULL DEFAULT 1,
  operator_id INTEGER,
  pay_time TEXT
) STRICT;

CREATE TABLE membership_package (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  duration_days INTEGER NOT NULL,
  price INTEGER NOT NULL DEFAULT 0 CHECK (price>=0),
  status INTEGER NOT NULL DEFAULT 1,
  start_time TEXT,
  end_time TEXT,
  remark TEXT,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  update_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  deleted INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE membership_card (
  id INTEGER PRIMARY KEY,
  area_id INTEGER,
  plate_no TEXT NOT NULL COLLATE NOCASE,
  package_id INTEGER,
  owner_name TEXT,
  owner_phone TEXT,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  status INTEGER NOT NULL DEFAULT 1,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  update_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  deleted INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE blacklist (
  id INTEGER PRIMARY KEY,
  plate_no TEXT NOT NULL COLLATE NOCASE,
  reason TEXT,
  status INTEGER NOT NULL DEFAULT 1,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  create_by INTEGER,
  update_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  deleted INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE daily_report (
  id INTEGER PRIMARY KEY,
  report_date TEXT NOT NULL,
  total_amount INTEGER NOT NULL DEFAULT 0 CHECK (total_amount>=0),
  order_count INTEGER NOT NULL DEFAULT 0,
  cash_amount INTEGER NOT NULL DEFAULT 0 CHECK (cash_amount>=0),
  wechat_amount INTEGER NOT NULL DEFAULT 0 CHECK (wechat_amount>=0),
  alipay_amount INTEGER NOT NULL DEFAULT 0 CHECK (alipay_amount>=0),
  card_amount INTEGER NOT NULL DEFAULT 0 CHECK (card_amount>=0),
  in_count INTEGER NOT NULL DEFAULT 0,
  out_count INTEGER NOT NULL DEFAULT 0,
  avg_duration_min INTEGER NOT NULL DEFAULT 0,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours'))
) STRICT;

CREATE TABLE sys_user_area (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  area_id INTEGER NOT NULL,
  create_time TEXT NOT NULL DEFAULT (datetime('now','+8 hours'))
) STRICT;
CREATE TABLE session (
  digest TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES sys_user(id),
  expires INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX username ON sys_user(username) WHERE deleted=0;
CREATE UNIQUE INDEX role_code ON sys_role(code);
CREATE UNIQUE INDEX user_role ON sys_user_role(user_id,role_id);
CREATE UNIQUE INDEX user_area ON sys_user_area(user_id,area_id);
CREATE UNIQUE INDEX space_number ON parking_space(space_no) WHERE deleted=0;
CREATE INDEX available ON parking_space(area_id,status,space_no) WHERE deleted=0;
CREATE UNIQUE INDEX active_plate ON parking_record(plate_no) WHERE deleted=0 AND status=0;
CREATE UNIQUE INDEX active_space ON parking_record(space_id) WHERE deleted=0 AND status=0;
CREATE UNIQUE INDEX active_card ON membership_card(plate_no) WHERE deleted=0 AND status=1;
CREATE UNIQUE INDEX banned ON blacklist(plate_no) WHERE deleted=0;
CREATE UNIQUE INDEX default_rule ON billing_rule(is_default) WHERE deleted=0 AND is_default=1;
CREATE UNIQUE INDEX order_number ON billing_order(order_no);
CREATE UNIQUE INDEX settled ON billing_order(record_id);
CREATE INDEX paid ON billing_order(pay_time,area_id);
CREATE INDEX arrivals ON parking_record(status,in_time);
CREATE INDEX departures ON parking_record(out_time);
CREATE INDEX log_time ON operation_log(create_time);
