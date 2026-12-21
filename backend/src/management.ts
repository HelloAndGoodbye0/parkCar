import type { Account, Context, Routes, Tables } from './types.ts'
import type { Store } from './db.ts'
import bcrypt from 'bcryptjs'
import { profile, check, str, id, int, plate, page, filters, scope, entity } from './common.ts'

function hash(password: unknown) {
  check(
    typeof password === 'string' && password.length >= 6 && Buffer.byteLength(password) <= 72,
    '密码至少6位，最多72字节',
  )
  return bcrypt.hashSync(password, 10)
}
function saveUser({ db, b, p, user }: Context) {
  check(Array.isArray(b.roleIds) && b.roleIds.length, '请选择角色')
  check(b.areaIds == null || Array.isArray(b.areaIds))
  const roles = [...new Set(b.roleIds.map(id))]
  const areas = [...new Set((b.areaIds || []).map(id))]
  for (const aid of areas) entity(db, 'parking_area', aid)
  const codes = roles.map((r) => entity(db, 'sys_role', r).code)
  const data = { real_name: str(b.realName, 50), phone: str(b.phone, 32) }
  let uid
  if (p.id) {
    uid = entity(db, 'sys_user', p.id).id
    check(uid !== user.id || codes.includes('ADMIN'), '不能移除自己的管理员权限')
    db.update('sys_user', uid, data)
    db.run('DELETE FROM sys_user_role WHERE user_id=?', uid)
    db.run('DELETE FROM sys_user_area WHERE user_id=?', uid)
  } else
    uid = db.insert('sys_user', {
      ...data,
      username: str(b.username, 50, true),
      password: hash(b.password || '123456'),
    })
  for (const role_id of roles) db.insert('sys_user_role', { user_id: uid, role_id })
  for (const area_id of areas) db.insert('sys_user_area', { user_id: uid, area_id })
  return { id: uid }
}

// A disabled area temporarily masks free spaces without changing their stored state.
const spaceStatus = '(CASE WHEN a.status=0 AND s.status=0 THEN 2 ELSE s.status END)'

function overview({ db, user, q }: Context) {
  const area = q.areaId ? id(q.areaId) : null
  const keys = ['total', 'free', 'occupied', 'disabled', 'maintaining'] as const
  type Totals = Record<(typeof keys)[number], number>
  const byArea = db.all<Totals & { area_id: number; area_name: string }>(
    `SELECT a.id area_id,a.name area_name,count(*) total,
    sum(${spaceStatus}=0) free,sum(s.status=1) occupied,
    sum(${spaceStatus}=2) disabled,sum(s.status=3) maintaining
    FROM parking_space s JOIN parking_area a ON s.area_id=a.id
    WHERE s.deleted=0 AND a.deleted=0 AND ${scope(user, 'a.id')} AND (? IS NULL OR a.id=?)
    GROUP BY a.id ORDER BY a.sort,a.id`,
    area,
    area,
  )
  const result = { byArea, total: 0, free: 0, occupied: 0, disabled: 0, maintaining: 0, occupancyRate: 0 }
  for (const key of keys) result[key] = byArea.reduce((sum, r) => sum + r[key], 0)
  result.occupancyRate = result.total ? result.occupied / result.total : 0
  return result
}
function saveArea({ db, b, p }: Context) {
  const rule = b.billingRuleId == null ? null : entity(db, 'billing_rule', b.billingRuleId).id
  const data = {
    name: str(b.name, 60, true),
    location: str(b.location),
    sort: int(b.sort ?? 0),
    status: int(b.status ?? 1, 0, 1),
    billing_rule_id: rule,
  }
  if (!p.id) return { id: db.insert('parking_area', data) }
  db.update('parking_area', entity(db, 'parking_area', p.id).id, data)
}
function refresh(db: Store, area: number) {
  db.run(
    'UPDATE parking_area SET space_count=(SELECT count(*) FROM parking_space WHERE area_id=? AND deleted=0) WHERE id=?',
    area,
    area,
  )
}
// Match the ASCII case folding of SQLite NOCASE.
const numberKey = (value: string) => value.replace(/[a-z]/g, c => c.toUpperCase())

function numbering({ db, q }: Context) {
  const area = entity(db, 'parking_area', q.areaId)
  const rows = db.all<{ area_id: number; space_no: string }>(
    'SELECT area_id, space_no FROM parking_space WHERE deleted=0 ORDER BY id DESC',
  )
  // Prefer the most common sequence, then the newest example, then its padded run.
  const groups = new Map<string, { prefix: string; suffix: string; start: number; width: number; count: number; newest: number }>()
  for (const [index, row] of rows.entries()) {
    if (row.area_id !== area.id) continue
    // Only the candidate sequence varies within a group. Try the last run
    // first so a single example still uses the previous numbering convention.
    for (const match of [...row.space_no.matchAll(/\d+/g)].reverse()) {
      const digits = match[0]
      if (digits.length > 10) continue
      const prefix = row.space_no.slice(0, match.index)
      const suffix = row.space_no.slice(match.index + digits.length)
      const key = JSON.stringify([numberKey(prefix), numberKey(suffix)])
      const group = groups.get(key) || { prefix, suffix, start: 1, width: 1, count: 0, newest: index }
      group.start = Math.max(group.start, Number(digits) + 1)
      if (digits.startsWith('0')) group.width = Math.max(group.width, digits.length)
      group.count++
      groups.set(key, group)
    }
  }
  const best = [...groups.values()].sort((a, b) =>
    b.count - a.count || a.newest - b.newest || (a.count > 1 ? b.width - a.width : 0),
  )[0]
  const prefix = best?.prefix ?? (area.name.replace(/区$/, '').slice(0, 30) || area.name) + '-'
  const suffix = best?.suffix ?? ''
  const width = best?.width ?? 3
  const taken = rows.map(row => row.space_no)
  const keys = new Set(taken.map(numberKey))
  const base = numberKey(prefix)
  let start = best?.start ?? 1
  const tail = numberKey(suffix)
  while (start <= 9999999999 && keys.has(base + String(start).padStart(width, '0') + tail)) start++
  return { prefix, suffix, start: start <= 9999999999 ? start : null, width, taken }
}

// Called inside the same write transaction as the mutation.
function checkSpaceSnapshot(db: Store, row: Tables['parking_space'], expected: unknown) {
  check(expected && typeof expected === 'object' && !Array.isArray(expected), '请刷新车位列表后重试', 409)
  const before = expected as Record<string, unknown>
  const area = entity(db, 'parking_area', row.area_id)
  check(
    before.id === row.id && before.areaId === row.area_id && before.spaceNo === row.space_no &&
      before.storedStatus === row.status && before.type === row.type && before.remark === row.remark &&
      before.areaStatus === area.status && before.areaName === area.name,
    '车位或所属停车场信息已变化，请核对最新信息后重试',
    409,
  )
}

function saveSpace({ db, b, p }: Context, batch = false) {
  const area_id = entity(db, 'parking_area', b.areaId).id
  const type = int(b.type ?? 0, 0, 3),
    remark = str(b.remark)
  const numbers = batch ? b.spaceNos : [b.spaceNo]
  check(Array.isArray(numbers) && numbers.length > 0 && numbers.length <= 5000, '请提供1至5000个车位编号')
  const ids: number[] = []
  for (const number of numbers) {
    const data = { area_id, type, remark, space_no: str(number, 50, true) }
    if (p.id) {
      const old = entity(db, 'parking_space', p.id)
      checkSpaceSnapshot(db, old, b.expected)
      check(old.status !== 1 || old.area_id === area_id, '占用车位不能跨场移动', 409)
      check(old.status !== 1 || old.space_no === data.space_no, '占用车位不能修改编号', 409)
      db.update('parking_space', old.id, data)
      refresh(db, old.area_id)
      ids.push(old.id)
    } else ids.push(db.insert('parking_space', data))
  }
  refresh(db, area_id)
  if (!batch) return { id: ids[0] }
  // The transaction owns this contiguous range of newly allocated row IDs.
  const first = db.one<{ id: number; offset: number }>(
    `SELECT f.id, (SELECT count(*) FROM parking_space
      WHERE deleted=0 AND area_id=? AND space_no < f.space_no) AS offset
     FROM (SELECT id, space_no FROM parking_space WHERE id BETWEEN ? AND ? ORDER BY space_no LIMIT 1) f`,
    area_id, ids[0], ids[ids.length - 1],
  )!
  return { count: ids.length, ids, firstId: first.id, firstOffset: first.offset }
}

export function management({ get, write }: Routes) {
  const sys = '系统管理',
    space = '车位管理'
  get('/users/roles', ({ db }) => db.all('SELECT * FROM sys_role WHERE deleted=0'), true)
  get(
    '/users',
    (ctx) => {
      const { db, q } = ctx
      const [where, args] = filters(q, { status: 'status' })
      const keyword = str(q.keyword) || ''
      const result = page<Account>(
        ctx,
        'sys_user',
        where + " AND deleted=0 AND (instr(username,?) OR instr(coalesce(real_name,''),?))",
        [...args, keyword, keyword],
      )
      return { ...result, records: result.records.map((row) => profile(db, row)) }
    },
    true,
  )
  write('POST', '/users', sys, '新增用户', saveUser)
  write('PUT', '/users/:id', sys, '修改用户', saveUser)
  for (const [method, path, label] of [
    ['PUT', '/status', '修改用户状态'],
    ['DELETE', '', '删除用户'],
    ['PUT', '/password', '重置密码'],
  ] as const) {
    write(method, '/users/:id' + path, sys, label, ({ db, p, b, user }) => {
      const uid = entity(db, 'sys_user', p.id).id
      check(path === '/password' || uid !== user.id, '不能停用或删除自己')
      db.update(
        'sys_user',
        uid,
        path === '/password'
          ? { password: hash(b.password) }
          : path
            ? { status: int(b.status, 0, 1) }
            : { deleted: 1 },
      )
      db.run('DELETE FROM session WHERE user_id=?', uid)
    })
  }
  get(
    '/logs',
    (ctx) =>
      page(
        ctx,
        'operation_log',
        ...filters(ctx.q, { username: 'username', module: 'module' }, 'create_time'),
      ),
    true,
  )
  get('/areas', ({ db, user }) =>
    db.all(`SELECT a.*,r.name billing_rule_name FROM parking_area a
    LEFT JOIN billing_rule r ON r.id=a.billing_rule_id AND r.deleted=0
    WHERE a.deleted=0 AND ${scope(user, 'a.id')} ORDER BY a.sort,a.id`),
  )
  write('POST', '/areas', space, '新增停车场', saveArea)
  write('PUT', '/areas/:id', space, '修改停车场', saveArea)
  write('DELETE', '/areas/:id', space, '删除停车场', ({ db, p, now }) => {
    const area = entity(db, 'parking_area', p.id)
    check(!db.one('SELECT 1 FROM parking_space WHERE area_id=? AND deleted=0', area.id), '请先移除车位', 409)
    check(
      !db.one(
        'SELECT 1 FROM membership_card WHERE area_id=? AND status=1 AND deleted=0 AND end_time>=?',
        area.id,
        now,
      ),
      '停车场仍有关联月卡',
      409,
    )
    db.update('parking_area', area.id, { deleted: 1 })
    db.run('DELETE FROM sys_user_area WHERE area_id=?', area.id)
  })
  get('/spaces', (ctx) => {
    const [where, args] = filters(ctx.q, { areaId: 's.area_id', type: 's.type', status: spaceStatus })
    const from = 'parking_space s JOIN parking_area a ON s.area_id=a.id'
    const condition = `s.deleted=0 AND a.deleted=0 AND ${scope(ctx.user, 's.area_id')} AND ${where}`
    let query = ctx.q
    if (query.focusId) {
      const size = int(query.size ?? 10, 1, 500)
      const target = ctx.db.one<{ space_no: string }>(
        `SELECT s.space_no FROM ${from} WHERE ${condition} AND s.id=?`, ...args, id(query.focusId),
      )
      if (target) {
        const rank = ctx.db.one<{ n: number }>(
          `SELECT count(*) n FROM ${from} WHERE ${condition} AND s.space_no<?`, ...args, target.space_no,
        )!
        query = { ...query, page: String(1 + Math.floor(rank.n / size)) }
      }
    }
    return page(
      { ...ctx, q: query },
      from,
      condition,
      args,
      `s.id,s.area_id,s.space_no,s.type,s.remark,s.create_time,s.update_time,
       s.status stored_status,${spaceStatus} status,a.name area_name,a.status area_status`,
      's.space_no',
    )
  })
  get('/spaces/numbering', numbering, true)
  get('/spaces/overview', overview)
  get('/reports/occupancy', overview, true)
  write('POST', '/spaces', space, '新增车位', saveSpace)
  write('POST', '/spaces/batch', space, '批量新增车位', (ctx) => saveSpace(ctx, true))
  write('PUT', '/spaces/:id', space, '修改车位', saveSpace)
  for (const remove of [true, false]) {
    write(
      remove ? 'DELETE' : 'PUT',
      remove ? '/spaces/:id' : '/spaces/:id/status',
      space,
      remove ? '删除车位' : '调整车位状态',
      ({ db, p, b }) => {
        const row = entity(db, 'parking_space', p.id)
        checkSpaceSnapshot(db, row, b.expected)
        check(row.status !== 1, '车位被占用', 409)
        const status = remove ? 0 : b.status
        check(typeof status === 'number' && [0, 2, 3].includes(status), '车位状态不合法')
        db.update('parking_space', row.id, remove ? { deleted: 1 } : { status })
        if (remove) refresh(db, row.area_id)
      },
    )
  }
  get(
    '/blacklist',
    (ctx) => {
      const [where, args] = filters(ctx.q, { plateNo: 'plate_no' })
      return page(ctx, 'blacklist', 'deleted=0 AND ' + where, args)
    },
    true,
  )
  write('POST', '/blacklist', '黑名单', '加入黑名单', ({ db, b, user }) => ({
    id: db.insert('blacklist', {
      plate_no: plate(b.plateNo),
      reason: str(b.reason),
      create_by: user.id,
    }),
  }))
  write('DELETE', '/blacklist/:id', '黑名单', '移除黑名单', ({ db, p }) => {
    db.update('blacklist', entity(db, 'blacklist', p.id).id, { deleted: 1 })
  })
}
