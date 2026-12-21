import { millis, stamp } from './db.js'
export function check(ok, message = '参数不正确', statusCode = 400) {
  if (!ok) throw Object.assign(new Error(message), { statusCode })
}
export function str(v, max = 200, required = false) {
  if (v == null && !required) return null
  check(typeof v === 'string' && v.length <= max && (!required || v.trim()), '请检查必填项及文本长度')
  return v.trim()
}
export const plate = (v) => str(v, 20, true).toUpperCase()
export function int(v, min = 0, max = 2147483647) {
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
export const id = (v) => int(v, 1, Number.MAX_SAFE_INTEGER)
export function cents(v) {
  check(
    (typeof v === 'number' || typeof v === 'string') && /^\d{1,8}(\.\d{1,2})?$/.test(String(v)),
    '金额应为非负数，最多两位小数',
  )
  return Math.round(+v * 100)
}
export function date(v) {
  if (!v) return null
  const s = str(v, 19).replace('T', ' ')
  check(
    /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) && Number.isFinite(millis(s)) && stamp(millis(s)) === s,
    '时间格式不正确',
  )
  return s
}
export function entity(db, table, key) {
  const row = db.one(`SELECT * FROM ${table} WHERE id=? AND deleted=0`, id(key))
  check(row, '记录不存在', 404)
  return row
}
export function access(user, area) {
  check(user.admin || user.areaIds.includes(area), '无权操作该停车场', 403)
}
// Values come from validated integer IDs loaded from SQLite, never from the URL.
export function scope(user, column = 'area_id') {
  return user.admin ? '1' : `${column} IN (SELECT area_id FROM sys_user_area WHERE user_id=${id(user.id)})`
}
export function page({ db, q }, from, where, args = [], columns = '*', order = 'id DESC') {
  const current = int(q.page ?? 1, 1),
    size = int(q.size ?? 10, 1, 500)
  const sql = ` FROM ${from} WHERE ${where}`
  const { total } = db.one('SELECT count(*) total' + sql, ...args)
  const records = db.all(
    `SELECT ${columns}${sql} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...args,
    size,
    (current - 1) * size,
  )
  return { current, size, total, pages: Math.ceil(total / size), records }
}
export function filters(q, fields, time) {
  const conditions = ['1'],
    args = []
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

export function profile(db, row) {
  const roles = db
    .all(
      'SELECT code FROM sys_role JOIN sys_user_role ON role_id=sys_role.id WHERE user_id=? AND deleted=0',
      row.id,
    )
    .map((r) => r.code)
  const areaIds = db.all('SELECT area_id FROM sys_user_area WHERE user_id=?', row.id).map((r) => r.area_id)
  const { password, ...info } = row
  return { ...info, roles, areaIds, admin: roles.includes('ADMIN') }
}
