import type { Context, Query, Filter, Routes } from './types.ts'
import { check, id, access, filters, scope, page, date } from './common.ts'

const orders = `billing_order o LEFT JOIN parking_area a ON o.area_id=a.id
  LEFT JOIN parking_record r ON r.id=o.record_id`
const orderColumns = 'o.*,coalesce(r.area_name,a.name) area_name'
function range(q: Query, column: string): Filter {
  const conditions = ['deleted=0'],
    args: (string | number | null)[] = []
  if (q.areaId) {
    conditions.push('area_id=?')
    args.push(id(q.areaId))
  }
  if (q.startDate) {
    conditions.push(column + '>=?')
    args.push(date(q.startDate + ' 00:00:00'))
  }
  if (q.endDate) {
    conditions.push(column + '<=?')
    args.push(date(q.endDate + ' 23:59:59'))
  }
  return [conditions.join(' AND '), args]
}
export function reports({ get }: Routes) {
  get('/orders', (ctx) => {
    const [where, args] = filters(
      ctx.q,
      { plateNo: 'o.plate_no', payType: 'o.pay_type', areaId: 'o.area_id' },
      'o.pay_time',
    )
    return page(
      ctx,
      orders,
      `o.deleted=0 AND (${scope(ctx.user, 'o.area_id')} OR (o.area_id IS NULL AND o.operator_id=${id(ctx.user.id)})) AND ${where}`,
      args,
      orderColumns,
      'o.id DESC',
    )
  })
  get('/orders/:no', ({ db, p, user }) => {
    const order = db.one<{ id: number; area_id: number | null; operator_id: number | null }>(
      `SELECT ${orderColumns} FROM ${orders} WHERE o.order_no=? AND o.deleted=0`,
      p.no,
    )
    check(order, '订单不存在', 404)
    if (order.area_id != null || order.operator_id !== user.id) access(user, order.area_id)
    return { order, payments: db.all('SELECT * FROM payment_record WHERE order_id=?', order.id) }
  })
  function revenue({ db, q }: Context) {
    const [where, args] = range(q, 'pay_time')
    const length = q.granularity === 'month' ? 7 : q.granularity === 'year' ? 4 : 10
    const rows = db.all<{ date: string; amount: number; pay_type: number; count: number }>(
      `SELECT substr(pay_time,1,?) date,pay_type,sum(paid_amount) amount,count(*) count
      FROM billing_order WHERE status=1 AND ${where} GROUP BY date,pay_type ORDER BY date`,
      length,
      ...args,
    )
    const byPayType: Record<string, number> = { cash: 0, wechat: 0, alipay: 0, card: 0 }
    const items = new Map<string, { date: string; amount: number; orderCount: number }>()
    let total_amount = 0,
      orderCount = 0
    for (const row of rows) {
      const key = ['', 'cash', 'wechat', 'alipay', 'card'][row.pay_type]
      if (key) byPayType[key] += row.amount
      total_amount += row.amount
      orderCount += row.count
      const item = items.get(row.date) || { date: row.date, amount: 0, orderCount: 0 }
      item.amount += row.amount
      item.orderCount += row.count
      items.set(row.date, item)
    }
    for (const key in byPayType) byPayType[key] /= 100
    return { total_amount, orderCount, byPayType, items: [...items.values()] }
  }
  get('/reports/revenue', revenue, true)
  get(
    '/reports/revenue/export',
    (ctx) => {
      const rows = revenue(ctx).items.map((item) =>
        [item.date, item.orderCount, (item.amount / 100).toFixed(2)].join(','),
      )
      ctx.reply
        .type('text/csv;charset=utf-8')
        .header('Content-Disposition', 'attachment; filename=revenue.csv')
      return ['\uFEFF日期,订单数,营收(元)', ...rows].join('\r\n')
    },
    true,
  )
  get(
    '/reports/traffic',
    ({ db, q }) => {
      function traffic(column: string) {
        const [where, args] = range(q, column)
        const rows = db.all<{ day: string; count: number }>(
          `SELECT substr(${column},1,10) day,count(*) count FROM parking_record
        WHERE ${column} IS NOT NULL AND ${where} GROUP BY day ORDER BY day`,
          ...args,
        )
        return Object.fromEntries(rows.map((r) => [r.day, r.count]))
      }
      return { inMap: traffic('in_time'), outMap: traffic('out_time') }
    },
    true,
  )
}
