import type { Store } from '../src/db.ts'
// Read one consistent snapshot from the previous Compose installation.
// No table names or SQL fragments are taken from user input.
import { execFileSync } from 'node:child_process'
import { existsSync, linkSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { defaultFile, money, openStore, stamp } from '../src/db.ts'

if (existsSync(defaultFile)) throw Error('目标库已存在，拒绝覆盖。请设置新的 DB_FILE。')
const temp = defaultFile + '.import-' + randomUUID()
const container = process.env.MYSQL_CONTAINER || 'parkcar-mysql'
function migrate(db: Store) {
  const tables = db.all<{ name: string }>(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name!='session' ORDER BY rowid",
  )
  const sql = ['SET time_zone="+08:00"', 'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY']
  for (const { name } of tables) {
    const cols = db.all<{ name: string }>('PRAGMA table_info(' + name + ')').map((c) => c.name)
      .filter((column) => name !== 'parking_record' || !['space_no', 'area_name'].includes(column))
    const fields = cols.map((k) => "'" + k + "'," + (money.has(k) ? 'ROUND(' + k + '*100)' : k))
    sql.push(`SELECT '${name}',JSON_OBJECT(${fields}) FROM ${name} ORDER BY id`)
  }
  sql.push('COMMIT')
  const dump = execFileSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'sh',
      '-c',
      'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot --batch --raw --skip-column-names --default-character-set=utf8mb4 park_car',
    ],
    { input: sql.join(';\n') + ';\n', encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  )
  const now = stamp()
  for (const line of dump.trimEnd().split(/\r?\n/)) {
    const [name, json] = line.split('\t')
    if (!tables.some((t) => t.name === name)) throw Error('未知数据表')
    const row = JSON.parse(json)
    if (!Number.isSafeInteger(row.id)) throw Error('超出安全整数范围')
    if (name === 'membership_card' && row.status === 1 && row.end_time < now) row.status = 0
    db.insert(name, row)
  }
  db.run(`UPDATE parking_record SET
    space_no=(SELECT space_no FROM parking_space WHERE id=parking_record.space_id),
    area_name=(SELECT name FROM parking_area WHERE id=parking_record.area_id)`)
  if (
    !db.one(
      "SELECT 1 FROM sys_user u JOIN sys_user_role ur ON ur.user_id=u.id JOIN sys_role r ON r.id=ur.role_id WHERE u.deleted=0 AND u.status=1 AND r.code='ADMIN'",
    )
  )
    throw Error('源库无可用管理员')
  if (db.one('PRAGMA integrity_check')?.integrity_check !== 'ok') throw Error('SQLite integrity check failed')
  for (const { name } of tables) console.log(name, db.one('SELECT count(*) n FROM ' + name)?.n)
}
try {
  const db = openStore(temp, migrate)
  db.close()
  // Publish only after commit and close. A concurrent startup cannot be overwritten.
  linkSync(temp, defaultFile)
  console.log('已导入', defaultFile)
} finally {
  if (existsSync(temp)) unlinkSync(temp)
}
