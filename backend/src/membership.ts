import type { Context, Routes, Tables } from './types.ts'
import { check, int, id, cents, plate, str, date, entity, access, scope, page, filters } from './common.ts'
import { stamp, millis } from './db.ts'
import { order } from './billing.ts'

function savePackage({ db, b, p }: Context) {
  const start_time = date(b.startTime),
    end_time = date(b.endTime)
  check(!start_time || !end_time || end_time > start_time, '活动结束时间应晚于开始时间')
  const data = {
    name: str(b.name, 80, true),
    duration_days: int(b.durationDays, 1, 36500),
    price: cents(b.price),
    status: int(b.status ?? 1, 0, 1),
    start_time,
    end_time,
    remark: str(b.remark),
  }
  if (p.id) db.update('membership_package', entity(db, 'membership_package', p.id).id, data)
  else return { id: db.insert('membership_package', data) }
}
const available = 'status=1 AND (start_time IS NULL OR start_time<=?) AND (end_time IS NULL OR end_time>=?)'
const cards = `membership_card c LEFT JOIN parking_area a ON a.id=c.area_id
  LEFT JOIN membership_package m ON m.id=c.package_id`
const columns = "c.*,coalesce(a.name,'全场通用') area_name,m.name package_name"
function issue(ctx: Context) {
  const { db, user, b, p, now } = ctx
  const pkg = db.one<Tables['membership_package']>(
    'SELECT * FROM membership_package WHERE id=? AND deleted=0 AND ' + available,
    id(b.packageId),
    now,
    now,
  )
  check(pkg, '套餐不在可办理时间内', 409)
  const old = p.id ? entity(db, 'membership_card', p.id) : null
  const area_id = old ? old.area_id : b.areaId == null || b.areaId === '' ? null : id(b.areaId)
  access(user, area_id)
  if (area_id) check(entity(db, 'parking_area', area_id).status === 1, '停车场已停用，无法办理或续费', 409)
  check(old?.status !== 2, '已退订月卡不能续费', 409)
  if (old) check(b.expectedEndTime === old.end_time, '月卡到期时间已变化，请刷新后核对续费记录', 409)
  check(
    cents(b.expectedPrice) === pkg.price && int(b.expectedDurationDays, 1, 36500) === pkg.duration_days,
    '套餐价格或天数已变化，请刷新后重新确认',
    409,
  )
  const plate_no = old ? old.plate_no : plate(b.plateNo)
  check(
    !db.one('SELECT 1 FROM blacklist WHERE deleted=0 AND status=1 AND plate_no=?', plate_no),
    '黑名单车辆无法办理或续费月卡',
    409,
  )
  ctx.info = plate_no
  db.run(
    'UPDATE membership_card SET status=0 WHERE plate_no=? AND status=1 AND end_time<? AND deleted=0',
    plate_no,
    now,
  )
  check(
    !db.one(
      'SELECT id FROM membership_card WHERE plate_no=? AND deleted=0 AND status=1 AND id<>?',
      plate_no,
      old?.id || 0,
    ),
    '该车牌已有有效月卡，请续费',
    409,
  )
  const active = old && old.end_time >= now
  const start_time = active ? old.start_time : now
  const base = active ? old.end_time : now
  const end_time = stamp(millis(base) + pkg.duration_days * 86400000)
  const data = { package_id: pkg.id, start_time, end_time, status: 1 }
  if (old) db.update('membership_card', old.id, data)
  const cardId =
    old?.id ??
    db.insert('membership_card', {
      ...data,
      area_id,
      plate_no,
      owner_name: str(b.ownerName, 50),
      owner_phone: str(b.ownerPhone, 32),
    })
  const payment = order(ctx, {
    area_id,
    plate_no,
    amount: pkg.price,
    remark: (old ? '月卡续费' : '办理月卡') + '[' + pkg.name + ']',
  })
  return {
    cardId,
    plate_no,
    area_id,
    end_time,
    start_time,
    amount: pkg.price,
    orderNo: payment.order_no,
  }
}

export function membership({ get, write }: Routes) {
  const packages = '/membership/packages',
    path = '/membership/cards',
    label = '会员月卡'
  get(packages, ({ db, q, now }) =>
    q.all === 'true'
      ? db.all('SELECT * FROM membership_package WHERE deleted=0')
      : db.all('SELECT * FROM membership_package WHERE deleted=0 AND ' + available, now, now),
  )
  write('POST', packages, label, '新增套餐', savePackage)
  write('PUT', packages + '/:id', label, '修改套餐', savePackage)
  write('DELETE', packages + '/:id', label, '删除套餐', ({ db, p }) => {
    const pkg = entity(db, 'membership_package', p.id)
    check(
      !db.one('SELECT id FROM membership_card WHERE package_id=? AND deleted=0', pkg.id),
      '套餐已使用，请改为下架',
      409,
    )
    db.update('membership_package', pkg.id, { deleted: 1 })
  })
  get(path, (ctx) => {
    const { q, user, now } = ctx
    const [where, args] = filters(q, { plateNo: 'c.plate_no', areaId: 'c.area_id' })
    let condition = `c.deleted=0 AND ${scope(user, 'c.area_id')} AND ${where}`
    if (q.status != null && q.status !== '') {
      condition += ' AND (CASE WHEN c.status=1 AND c.end_time<? THEN 0 ELSE c.status END)=?'
      args.push(now, int(q.status, 0, 2))
    }
    const result = page<Tables['membership_card']>(ctx, cards, condition, args, columns, 'c.id DESC')
    for (const row of result.records) if (row.status === 1 && row.end_time < now) row.status = 0
    return result
  })
  get(path + '/plate/:plateNo', ({ db, user, p, now }) =>
    db.one(
      `SELECT ${columns} FROM ${cards}
    WHERE c.deleted=0 AND c.status=1 AND c.plate_no=? AND c.start_time<=? AND c.end_time>=? AND ${scope(user, 'c.area_id')}`,
      plate(p.plateNo),
      now,
      now,
    ),
  )
  write('POST', path, label, '办理月卡', issue, false)
  write('POST', path + '/:id/renew', label, '续费月卡', issue, false)
  write('DELETE', path + '/:id', label, '退订月卡', ({ db, p }) => {
    db.update('membership_card', entity(db, 'membership_card', p.id).id, { status: 2 })
  })
}
