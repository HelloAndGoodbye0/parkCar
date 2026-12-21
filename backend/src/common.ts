import type { Store } from './db.ts'
import type { SQLInputValue } from 'node:sqlite'
import type { Tables, Account, Context, Filter, Query, User, Row } from './types.ts'
import { millis, stamp } from './db.ts'
export function check(ok: unknown, message = '参数不正确', statusCode = 400): asserts ok {
  if (!ok) throw Object.assign(new Error(message), { statusCode })
}
export function str(v: unknown, max: number, required: true): string
export function str(v: unknown, max?: number, required?: boolean): string | null
export function str(v: unknown, max = 200, required = false) {
  if (v == null && !required) return null
  check(typeof v === 'string' && v.length <= max && (!required || v.trim()), '请检查必填项及文本长度')
  return v.trim()
}
export const plate = (v: unknown) => str(v, 20, true).toUpperCase()
export function int(v: unknown, min = 0, max = 2147483647) {
  check(
    (typeof v === 'number' || typeof v === 'string') &&
      /^\d+$/.test(String(v)) &&
      Number.isSafeInteger(+v) &&
      +v >= min &&
      +v <= max,
    '整数参数超出范围',
  )
  return +v
}
export const id = (v: unknown) => int(v, 1, Number.MAX_SAFE_INTEGER)
export function cents(v: unknown) {
  check(
    (typeof v === 'number' || typeof v === 'string') && /^\d{1,8}(\.\d{1,2})?$/.test(String(v)),
    '金额应为非负数，最多两位小数',
  )
  return Math.round(+v * 100)
}
export function date(v: unknown) {
  if (!v) return null
  const s = str(v, 19, true).replace('T', ' ')
  check(
    /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) && Number.isFinite(millis(s)) && stamp(millis(s)) === s,
    '时间格式不正确',
  )
  return s
}
export function entity<K extends keyof Tables>(db: Store, table: K, key: unknown) {
  const row = db.one<Tables[K]>(`SELECT * FROM ${table} WHERE id=? AND deleted=0`, id(key))
  check(row, '记录不存在', 404)
  return row
}
export function access(user: User, area: number | null) {
  check(user.admin || (area != null && user.areaIds.includes(area)), '无权操作该停车场', 403)
}
// Values come from validated integer IDs loaded from SQLite, never from the URL.
export function scope(user: User, column = 'area_id') {
  return user.admin ? '1' : `${column} IN (SELECT area_id FROM sys_user_area WHERE user_id=${id(user.id)})`
}
export function page<T extends object = Row>(
  { db, q }: Context,
  from: string,
  where: string,
  args: SQLInputValue[] = [],
  columns = '*',
  order = 'id DESC',
) {
  const current = int(q.page ?? 1, 1),
    size = int(q.size ?? 10, 1, 500)
  const sql = ` FROM ${from} WHERE ${where}`
  const total = db.one<{ total: number }>('SELECT count(*) total' + sql, ...args)!.total
  const records = db.all<T>(
    `SELECT ${columns}${sql} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...args,
    size,
    (current - 1) * size,
  )
  return { current, size, total, pages: Math.ceil(total / size), records }
}
export function filters(q: Query, fields: Record<string, string>, time?: string): Filter {
  const conditions = ['1'],
    args: SQLInputValue[] = []
  for (const [param, column] of Object.entries(fields)) {
    if (q[param] == null || q[param] === '') continue
    const like = ['plateNo', 'username'].includes(param)
    conditions.push(like ? `instr(upper(${column}),upper(?))>0` : column + '=?')
    args.push(like || param === 'module' ? str(q[param]) : int(q[param]))
  }
  if (time)
    for (const [key, op] of [
      ['startTime', '>='],
      ['endTime', '<='],
    ]) {
      if (q[key]) {
        conditions.push(time + op + '?')
        args.push(date(q[key]))
      }
    }
  return [conditions.join(' AND '), args]
}

export function profile(db: Store, row: Account) {
  const roles = db
    .all<{
      code: string
    }>('SELECT code FROM sys_role JOIN sys_user_role ON role_id=sys_role.id WHERE user_id=? AND deleted=0', row.id)
    .map((r) => r.code)
  const areaIds = db
    .all<{ area_id: number }>('SELECT area_id FROM sys_user_area WHERE user_id=?', row.id)
    .map((r) => r.area_id)
  const { password, ...info } = row
  return { ...info, roles, areaIds, admin: roles.includes('ADMIN') }
}
