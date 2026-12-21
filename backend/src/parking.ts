import type { Context, ParkingRecord, Routes, Tables, Values } from './types.ts'
import type { Store } from './db.ts'
import { check, id, cents, plate, str, entity, access, scope, page, filters } from './common.ts'
import { millis } from './db.ts'
import { calculate, activeRule, order, billing } from './billing.ts'

function card(db: Store, number: string, area: number | null, now: string) {
  return db.one<Tables['membership_card']>(
    `SELECT * FROM membership_card WHERE plate_no=? AND status=1 AND deleted=0
    AND start_time<=? AND end_time>=? AND (area_id IS NULL OR area_id=?)`,
    number,
    now,
    now,
    area,
  )
}
function enter({ db, b, user, now }: Context) {
  const plate_no = plate(b.plateNo),
    area_id = id(b.areaId)
  access(user, area_id)
  const area = entity(db, 'parking_area', area_id)
  check(area.status === 1, '停车场已停用', 409)
  check(
    !db.one('SELECT id FROM blacklist WHERE deleted=0 AND status=1 AND plate_no=?', plate_no),
    '黑名单车辆禁止入场',
    409,
  )
  check(
    !db.one('SELECT id FROM parking_record WHERE deleted=0 AND status=0 AND plate_no=?', plate_no),
    '该车已在场内',
    409,
  )
  const autoSpace = b.spaceId == null || b.spaceId === ''
  const space = autoSpace
    ? db.one<Tables['parking_space']>(
        'SELECT * FROM parking_space WHERE area_id=? AND status=0 AND deleted=0 ORDER BY space_no LIMIT 1',
        area_id,
      )
    : entity(db, 'parking_space', b.spaceId)
  check(space && space.area_id === area_id && space.status === 0, '无可用车位或车位不属于该停车场', 409)
  check(
    db.run('UPDATE parking_space SET status=1,update_time=? WHERE id=? AND status=0', now, space.id).changes,
    '车位已被占用',
    409,
  )
  const member = card(db, plate_no, area_id, now)
  const recordId = db.insert('parking_record', {
    area_id,
    plate_no,
    space_id: space.id,
    space_no: space.space_no,
    area_name: area.name,
    in_time: now,
    operator_in: user.id,
    remark: str(b.remark),
    card_id: member?.id ?? null,
    is_member: member ? 1 : 0,
  })
  return {
    recordId,
    plate_no,
    spaceId: space.id,
    spaceNo: space.space_no,
    inTime: now,
    isMember: !!member,
    autoSpace,
  }
}
function duration(row: ParkingRecord, now: string) {
  const durationSeconds = Math.max(0, Math.floor((millis(row.out_time || now) - millis(row.in_time)) / 1000))
  return { durationSeconds, durationMinutes: Math.floor(durationSeconds / 60) }
}
function records(ctx: Context, current: boolean) {
  const [where, args] = filters(ctx.q, { plateNo: 'r.plate_no', areaId: 'r.area_id' }, 'r.in_time')
  let status = current ? 'r.status=0' : 'r.status IN (1,2)'
  if (!current && ctx.q.status != null && ctx.q.status !== '') {
    check(ctx.q.status === '1' || ctx.q.status === '2', '出场状态不合法')
    status = 'r.status=?'
    args.unshift(Number(ctx.q.status))
  }
  const data = page<ParkingRecord>(
    ctx,
    'parking_record r',
    `r.deleted=0 AND ${status} AND ${scope(ctx.user, 'r.area_id')} AND ${where}`,
    args,
    'r.*',
    'r.id DESC',
  )
  for (const row of data.records) Object.assign(row, duration(row, ctx.now))
  return data
}
function exit(ctx: Context, mode: 'preview' | 'manual' | 'settle') {
  const { db, b, p, user, now } = ctx
  const preview = mode === 'preview',
    manual = mode === 'manual'
  const row = db.one<ParkingRecord>(
    `SELECT * FROM parking_record WHERE deleted=0 AND status=0 AND ${preview ? 'plate_no' : 'id'}=?`,
    preview ? plate(b.plateNo) : id(manual ? p.id : b.recordId),
  )
  check(row, '未找到在场记录或车辆已离场', 409)
  access(user, row.area_id)
  const { plate_no, area_id, space_id } = row
  const space = space_id ? entity(db, 'parking_space', space_id) : null
  ctx.info = plate_no
  const result = { plate_no, recordId: row.id, spaceNo: space?.space_no ?? '', outTime: now }
  const update: Values = { out_time: now, status: manual ? 2 : 1, operator_out: user.id }
  if (manual) {
    const reason = str(b.remark, 200, true)
    update.remark = [row.remark, '手工出场原因：' + reason].filter(Boolean).join('\n')
  } else {
    const rule = activeRule(db, area_id)
    const member = card(db, plate_no, area_id, now)
    const { amount, feeItems } = calculate(row.in_time, now, rule, !!member)
    if (preview)
      return {
        ...result,
        rule: { ...rule, ruleId: rule.id },
        amount,
        feeItems,
        payable_amount: amount,
        discount: 0,
        inTime: row.in_time,
        isMember: row.is_member,
        memberFree: !!member,
        ...duration(row, now),
      }
    check(
      cents(b.expectedAmount) === amount && b.expectedMemberFree === !!member,
      '金额或月卡资格变化，请重新试算',
      409,
    )
    const discount = cents(b.discount ?? 0)
    const payType = member ? 4 : b.payType
    check(typeof payType === 'number' && (member || [1, 2, 3].includes(payType)), '支付方式不正确')
    const payment = order(ctx, {
      record_id: row.id,
      area_id,
      plate_no,
      amount,
      discount,
      pay_type: payType,
      remark: str(b.remark),
    })
    Object.assign(update, {
      charge_amount: amount,
      discount_amount: discount,
      paid_amount: payment.paid_amount,
      billing_rule_id: rule.id,
      card_id: member?.id ?? null,
      is_member: member ? 1 : 0,
    })
    Object.assign(result, payment)
  }
  if (space)
    check(
      db.run(
        'UPDATE parking_space SET status=0,update_time=? WHERE id=? AND status=1 AND area_id=?',
        now,
        space_id,
        area_id,
      ).changes,
      '车位状态异常，出场已取消',
      409,
    )
  db.update('parking_record', row.id, update)
  return result
}
export function parking(routes: Routes) {
  billing(routes)
  const { get, write } = routes
  get('/records/current', (ctx) => records(ctx, true))
  get('/records', (ctx) => records(ctx, false))
  write('POST', '/records/in', '出入场', '车辆入场', enter, false)
  write('POST', '/records/out/preview', '出入场', '出场试算', (ctx) => exit(ctx, 'preview'), false)
  write('POST', '/records/out/settle', '出入场', '出场结算', (ctx) => exit(ctx, 'settle'), false)
  write('POST', '/records/:id/manual-out', '出入场', '手工出场', (ctx) => exit(ctx, 'manual'), false)
}
