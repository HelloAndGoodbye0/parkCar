import type { Pricing, FeeItem, OrderInput, Context, Routes, Tables } from './types.ts'
import type { Store } from './db.ts'
import { randomUUID } from 'node:crypto'
import { millis, stamp } from './db.ts'
import { check, cents, str, int, entity, access, id } from './common.ts'

const clock = (time: string) => time.split(':').reduce((sum, n) => sum * 60 + Number(n), 0)
const DAY = 86400000
export function calculate(start: string, end: string, rule: Pricing, memberFree: boolean) {
  const from = millis(start),
    to = millis(end)
  let free = rule.free_minutes * 60000
  const items: FeeItem[] = []
  const period = (a: number, b: number) => stamp(a).slice(5, 16) + ' ~ ' + stamp(b).slice(5, 16)
  const add = (type: FeeItem['type'], period: string | null, desc: string, amount: number) =>
    items.push({ type, period, desc, amount })
  if (memberFree || to - from <= free)
    add('FREE', null, memberFree ? '月卡有效期内免费' : '免费时长内停车', 0)
  else if (rule.rule_type === 1) add('ONCE', period(from, to), '按次收费', rule.first_hour_fee)
  else {
    const midnight = millis(start.slice(0, 10) + ' 00:00:00')
    const nights: [number, number][] = []
    if (rule.night_start && rule.night_end && rule.night_fee != null) {
      const begin = clock(rule.night_start) * 1000,
        finish = clock(rule.night_end) * 1000
      // Include the previous night's tail. Each overlapping night is charged once.
      for (let day = midnight - DAY; day < to; day += DAY) {
        const a = day + begin,
          b = day + finish + (begin > finish ? DAY : 0)
        if (a < to && b > from) {
          nights.push([a, b])
          add('NIGHT', period(a, b), '夜间收费', rule.night_fee)
        }
      }
    }
    let index = 0
    for (let day = midnight; day < to; day += DAY) {
      const a = Math.max(day, from),
        b = Math.min(day + DAY, to)
      let time = b - a
      while (index < nights.length && nights[index][1] <= a) index++
      for (let i = index; i < nights.length && nights[i][0] < b; i++)
        time -= Math.min(b, nights[i][1]) - Math.max(a, nights[i][0])
      const deduction = Math.min(free, time)
      time -= deduction
      free -= deduction
      if (time <= 0) continue
      const hours = Math.ceil(time / 3600000)
      const raw = rule.first_hour_fee + (hours - 1) * rule.hourly_fee
      const fee = Math.min(raw, rule.max_daily_fee ?? raw)
      add(
        'DAY',
        period(a, b),
        `计费 ${Math.ceil(time / 60000)} 分钟${fee < raw ? '（已达每日封顶）' : ''}`,
        fee,
      )
    }
  }
  return { amount: items.reduce((sum, item) => sum + item.amount, 0), feeItems: items }
}

export function activeRule(db: Store, area: number | null) {
  const rule = db.one<Tables['billing_rule']>(
    `SELECT * FROM billing_rule WHERE deleted=0
    ORDER BY (id=(SELECT billing_rule_id FROM parking_area WHERE id=?)) DESC,is_default DESC,id DESC LIMIT 1`,
    area,
  )
  check(rule, '尚未配置计费规则', 409)
  return rule
}
export function order(
  { db, user, now }: Context,
  { area_id, plate_no, amount, record_id = null, pay_type = 1, discount = 0, remark }: OrderInput,
) {
  check(discount <= amount, '减免不能超过应收金额')
  const paid_amount = amount - discount
  const order_no = now.replace(/\D/g, '') + randomUUID().replaceAll('-', '').slice(0, 14)
  const payment = { pay_type, status: 1, operator_id: user.id, pay_time: now }
  const order_id = db.insert('billing_order', {
    ...payment,
    order_no,
    record_id,
    area_id,
    plate_no,
    amount,
    discount,
    paid_amount,
    remark,
  })
  if (paid_amount > 0) db.insert('payment_record', { ...payment, order_id, amount: paid_amount })
  return { order_no, record_id, plate_no, amount, discount, paid_amount, pay_type }
}
function save({ db, b, p }: Context) {
  const rule_type = int(b.ruleType ?? 0, 0, 1)
  const night = !rule_type && (b.nightStart || b.nightEnd || b.nightFee != null)
  const valid = (v: unknown): v is string =>
    typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(v)
  const start = night ? b.nightStart : null,
    end = night ? b.nightEnd : null
  check(
    (!night && start === null && end === null) || (valid(start) && valid(end) && start !== end),
    '夜间区间不合法',
  )
  const data = {
    name: str(b.name, 80, true),
    rule_type,
    free_minutes: int(b.freeMinutes ?? 0),
    first_hour_fee: cents(b.firstHourFee),
    hourly_fee: cents(b.hourlyFee ?? 0),
    max_daily_fee: b.maxDailyFee == null ? null : cents(b.maxDailyFee),
    night_fee: night ? cents(b.nightFee) : null,
    night_start: start,
    night_end: end,
    remark: str(b.remark),
  }
  if (!p.id) return { id: db.insert('billing_rule', data) }
  const row = entity(db, 'billing_rule', p.id)
  db.update('billing_rule', row.id, { ...data, version: row.version + 1 })
}
export function billing({ get, write }: Routes) {
  const path = '/billing-rules'
  get(path, ({ db }) => db.all('SELECT * FROM billing_rule WHERE deleted=0 ORDER BY is_default DESC,id DESC'))
  get(path + '/active', ({ db, q, user }) => {
    const area = q.areaId ? id(q.areaId) : null
    if (area) access(user, area)
    return activeRule(db, area)
  })
  write('POST', path, '收费管理', '新增规则', save)
  write('PUT', path + '/:id', '收费管理', '修改规则', save)
  write('POST', path + '/:id/default', '收费管理', '设置默认规则', ({ db, p }) => {
    const rule = entity(db, 'billing_rule', p.id)
    db.run('UPDATE billing_rule SET is_default=0 WHERE is_default=1')
    db.update('billing_rule', rule.id, { is_default: 1 })
  })
  write('DELETE', path + '/:id', '收费管理', '删除规则', ({ db, p }) => {
    const rule = entity(db, 'billing_rule', p.id)
    check(
      !rule.is_default &&
        !db.one('SELECT id FROM parking_area WHERE billing_rule_id=? AND deleted=0', rule.id),
      '默认或已绑定的规则不可删除',
      409,
    )
    db.update('billing_rule', rule.id, { deleted: 1 })
  })
}
