import type { SQLInputValue } from 'node:sqlite'
import type { Row, Values } from './types.ts'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'

export const defaultFile = resolve(
  process.env.DB_FILE || fileURLToPath(new URL('../data/parkcar.sqlite', import.meta.url)),
)
export const stamp = (ms = Date.now()) => new Date(ms + 28800000).toISOString().slice(0, 19).replace('T', ' ')
export const millis = (s: string) => Date.parse(s.replace(' ', 'T') + '+08:00')
export const money = new Set(
  'first_hour_fee hourly_fee night_fee max_daily_fee charge_amount paid_amount discount_amount amount discount price total_amount cash_amount wechat_amount alipay_amount card_amount payable_amount'.split(
    ' ',
  ),
)

export function publicData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(publicData)
  if (!value || typeof value !== 'object') return value
  const result: Record<string, unknown> = {}
  for (const [key, v] of Object.entries(value)) {
    if (['password', 'deleted'].includes(key)) continue
    result[key.replace(/_([a-z])/g, (_, c) => c.toUpperCase())] =
      typeof v === 'number' && money.has(key) ? v / 100 : publicData(v)
  }
  return result
}

export function openStore(file = defaultFile, init: (store: Store) => void = seed) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON')
  const store = createStore(db)
  try {
    store.transaction(() => {
      const version = store.one('PRAGMA user_version')?.user_version
      if (!version) {
        db.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'))
        init(store)
      }

      // Fresh databases and legacy MySQL imports start with the same v1 schema.
      if (!version || version === 1) {
        db.exec(`
          ALTER TABLE parking_record ADD COLUMN space_no TEXT;
          ALTER TABLE parking_record ADD COLUMN area_name TEXT;
          UPDATE parking_record SET
            space_no=(SELECT space_no FROM parking_space WHERE id=parking_record.space_id),
            area_name=(SELECT name FROM parking_area WHERE id=parking_record.area_id);
          PRAGMA user_version=2;
        `)
      } else if (version !== 2) throw new Error('Unsupported database version: ' + version)
    })
    return store
  } catch (e) {
    db.close()
    throw e
  }
}

export type Store = ReturnType<typeof createStore>
function createStore(db: DatabaseSync) {
  // node:sqlite cannot infer result columns from SQL. Keep assertions at this boundary.
  const one = <T extends object = Row>(sql: string, ...args: SQLInputValue[]) =>
    db.prepare(sql).get(...args) as T | undefined
  const all = <T extends object = Row>(sql: string, ...args: SQLInputValue[]) =>
    db.prepare(sql).all(...args) as T[]
  const run = (sql: string, ...args: SQLInputValue[]) => db.prepare(sql).run(...args)
  // Only internal table names and explicitly selected columns are passed here.
  function insert(table: string, values: Values) {
    const keys = Object.keys(values)
    return Number(
      run(`INSERT INTO ${table} (${keys}) VALUES (${keys.map(() => '?')})`, ...Object.values(values))
        .lastInsertRowid,
    )
  }
  function update(table: string, id: number, values: Values) {
    const set = Object.keys(values).map((k) => k + '=?')
    return run(
      `UPDATE ${table} SET ${set},update_time=? WHERE id=? AND deleted=0`,
      ...Object.values(values),
      stamp(),
      id,
    ).changes
  }
  function transaction<T>(work: () => T): T {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      if (result != null && typeof result === 'object' && 'then' in result && result.then)
        throw new Error('SQLite transactions must be synchronous')
      db.exec('COMMIT')
      return result
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  return { one, all, run, insert, update, transaction, close: () => db.close() }
}

function seed({ insert }: Store) {
  const password = process.env.ADMIN_PASSWORD || '123456'
  if (password.length < 6 || Buffer.byteLength(password) > 72) throw new Error('Invalid ADMIN_PASSWORD')
  const user_id = insert('sys_user', {
    username: 'admin',
    password: bcrypt.hashSync(password, 10),
    real_name: '系统管理员',
  })
  const role_id = insert('sys_role', { code: 'ADMIN', name: '管理员' })
  insert('sys_role', { code: 'OPERATOR', name: '收费员' })
  insert('sys_user_role', { user_id, role_id })
  insert('billing_rule', {
    name: '标准计时',
    free_minutes: 15,
    first_hour_fee: 500,
    hourly_fee: 300,
    max_daily_fee: 3000,
    is_default: 1,
  })
  insert('billing_rule', { name: '按次收费', rule_type: 1, first_hour_fee: 1000 })
  for (const [i, prefix] of ['A', 'B', 'C'].entries()) {
    const area_id = insert('parking_area', {
      name: prefix + '区',
      location: ['地面一层东侧', '地面一层西侧', '负一层'][i],
      sort: i + 1,
      space_count: 20,
    })
    for (let n = 1; n <= 20; n++)
      insert('parking_space', {
        area_id,
        space_no: prefix + '-' + String(n).padStart(3, '0'),
        type: n <= 10 ? 0 : n <= 12 ? 1 : n <= 14 ? 2 : 3,
      })
  }
  for (const [name, duration_days, price] of [
    ['月卡', 30, 30000],
    ['季卡', 90, 80000],
    ['年卡', 365, 280000],
  ])
    insert('membership_package', { name, duration_days, price })
}
