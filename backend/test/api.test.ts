import type { TestContext } from 'node:test'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.ts'
import { calculate } from '../src/billing.ts'
import { stamp, millis } from '../src/db.ts'

async function fixture(t: TestContext) {
  const app = createApp({ file: ':memory:' })
  t.after(async () => {
    await app.close()
  })
  function client(token?: string) {
    return async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, payload?: object, code = 200) => {
      const res = await app.inject({
        method,
        url: '/api' + path,
        payload,
        headers: token ? { authorization: 'Bearer ' + token } : {},
      })
      assert.equal(res.statusCode, code, method + ' ' + path + ' ' + res.body)
      assert.equal(res.json().code, code === 200 ? 0 : code)
      return res.json().data
    }
  }
  const login = async (username: string) =>
    client(
      (
        await client()('POST', '/auth/login', {
          username,
          password: username === 'admin' ? process.env.ADMIN_PASSWORD || '123456' : '123456',
        })
      ).token,
    )
  await client()('GET', '/areas', undefined, 401)
  return { app, api: await login('admin'), login, db: app.store }
}
const monthly = { packageId: 1, expectedPrice: 300, expectedDurationDays: 30 }
const vehicle = { plateNo: '京A12345', areaId: 1 }
test('duplicate arrivals, amount confirmation, transaction rollback, release and duplicate settlement', async (t) => {
  const { api, db } = await fixture(t)
  const entered = await api('POST', '/records/in', vehicle)
  await api('POST', '/records/in', vehicle, 409)
  await api('POST', '/records/in', { plateNo: 'B', areaId: 1, spaceId: entered.spaceId }, 409)
  await api('PUT', '/spaces/' + entered.spaceId + '/status', { status: 0, expected: (await api('GET', '/spaces')).records[0] }, 409)
  db.run("UPDATE parking_record SET in_time=datetime(in_time,'-30 minutes')")
  const preview = await api('POST', '/records/out/preview', vehicle)
  assert.ok(preview.amount >= 5)
  const body = {
    recordId: entered.recordId,
    payType: 2,
    expectedMemberFree: false,
    expectedAmount: preview.amount,
    discount: 0.25,
  }
  await api('POST', '/records/out/settle', { ...body, expectedAmount: 0 }, 409)
  await api('POST', '/records/out/settle', { ...body, discount: 0.005 }, 400)
  db.run('UPDATE parking_space SET status=3 WHERE id=?', entered.spaceId)
  await api('POST', '/records/out/settle', body, 409)
  assert.equal(db.one('SELECT count(*) n FROM billing_order')?.n, 0)
  db.run('UPDATE parking_space SET status=1 WHERE id=?', entered.spaceId)
  const done = await api('POST', '/records/out/settle', body)
  assert.equal(done.paidAmount, preview.amount - 0.25)
  await api('POST', '/records/out/settle', body, 409)
  await api('POST', '/records/' + entered.recordId + '/manual-out', {}, 409)
  assert.equal((await api('GET', '/orders/' + done.orderNo)).payments[0].amount, done.paidAmount)
  assert.equal((await api('GET', '/reports/revenue')).byPayType.wechat, done.paidAmount)
  assert.equal((await api('GET', '/spaces/overview')).free, 60)
  const next = await api('POST', '/records/in', vehicle)
  await api('POST', '/records/' + next.recordId + '/manual-out', { remark: '误入' })
  assert.equal((await api('GET', '/records/current')).total, 0)
})
test('manual exit requires a reason, retains notes and is searchable without an order', async (t) => {
  const { api } = await fixture(t)
  const entry = await api('POST', '/records/in', { ...vehicle, remark: '入口备注' })
  const path = '/records/' + entry.recordId + '/manual-out'
  await api('POST', path, { remark: '  ' }, 400)
  assert.equal((await api('GET', '/records/current')).total, 1)
  await api('POST', path, { remark: '误入' })
  assert.equal((await api('GET', '/records')).total, 1)
  assert.equal((await api('GET', '/records?status=1')).total, 0)
  const history = await api('GET', '/records?status=2&areaId=1')
  assert.equal(history.records[0].remark, '入口备注\n手工出场原因：误入')
  assert.equal((await api('GET', '/orders')).total, 0)
  assert.equal((await api('GET', '/spaces/overview')).free, 60)
})
test('blacklist blocks new cards and renewals without charging', async (t) => {
  const { api } = await fixture(t)
  const path = '/membership/cards'
  const card = await api('POST', path, { ...monthly, ...vehicle })
  await api('POST', '/blacklist', vehicle)
  await api('POST', '/blacklist', { plateNo: 'BAN' })
  await api('POST', path, { ...monthly, areaId: 1, plateNo: 'ban' }, 409)
  await api('POST', path + '/' + card.cardId + '/renew', { ...monthly, expectedEndTime: card.endTime }, 409)
  assert.equal((await api('GET', '/orders')).total, 1)
  assert.equal((await api('GET', path)).records[0].endTime, card.endTime)
})
test('operator area scope, user roles, disabled users and revocation', async (t) => {
  const { api, login } = await fixture(t)
  const { id } = await api('POST', '/users', {
    username: 'cashier',
    password: '123456',
    roleIds: [2],
    areaIds: [1],
  })
  const op = await login('cashier')
  assert.equal((await op('GET', '/areas')).length, 1)
  assert.equal((await op('GET', '/spaces/overview')).total, 20)
  await op('GET', '/users', undefined, 403)
  await op('GET', '/reports/traffic', undefined, 403)
  await op('POST', '/membership/cards', { plateNo: 'X', ...monthly }, 403)
  await op('POST', '/records/in', { ...vehicle, areaId: 2 }, 403)
  const other = await api('POST', '/records/in', { ...vehicle, areaId: 2 })
  await op('POST', '/records/' + other.recordId + '/manual-out', {}, 403)
  assert.equal((await op('GET', '/records/current')).total, 0)
  assert.ok(!(await api('GET', '/users')).records.some((u: object) => 'password' in u))
  await api('PUT', '/users/' + id + '/status', { status: 0 })
  await op('GET', '/auth/me', undefined, 401)
})
test('package renewal, expiration, membership exit and blacklist', async (t) => {
  const { api, db } = await fixture(t)
  const ban = await api('POST', '/blacklist', vehicle)
  await api('POST', '/records/in', vehicle, 409)
  await api('DELETE', '/blacklist/' + ban.id)
  const card = await api('POST', '/membership/cards', { ...vehicle, ...monthly })
  await api('POST', '/membership/cards', { ...vehicle, ...monthly }, 409)
  const path = '/membership/cards/' + card.cardId + '/renew'
  const request = { ...monthly, expectedEndTime: card.endTime }
  const renewed = await api('POST', path, request)
  await api('POST', path, request, 409)
  assert.equal((await api('GET', '/orders')).total, 2)
  assert.equal((await api('GET', '/membership/cards')).records[0].endTime, renewed.endTime)
  assert.equal(millis(renewed.endTime) - millis(card.endTime), 30 * 86400000)
  assert.equal(renewed.startTime, card.startTime)
  const { recordId } = await api('POST', '/records/in', vehicle)
  assert.equal((await api('POST', '/records/out/preview', vehicle)).memberFree, true)
  const result = await api('POST', '/records/out/settle', {
    recordId,
    expectedAmount: 0,
    expectedMemberFree: true,
  })
  assert.equal(result.payType, 4)
  db.run("UPDATE membership_card SET end_time='2020-01-01 00:00:00'")
  assert.equal((await api('GET', '/membership/cards?status=0')).records[0].status, 0)
  const next = await api('POST', '/membership/cards', { ...vehicle, ...monthly })
  await api('DELETE', '/membership/cards/' + next.cardId)
  await api('POST', '/membership/cards/' + next.cardId + '/renew', { ...monthly }, 409)
})
test('stale prices, stale durations and disabled areas cannot create orders or extend cards', async (t) => {
  const { api } = await fixture(t)
  const path = '/membership/cards'
  const card = await api('POST', path, { ...vehicle, ...monthly })
  const renew = path + '/' + card.cardId + '/renew'
  const rejectBoth = async () => {
    await api('POST', path, { ...vehicle, ...monthly, plateNo: 'NEW' }, 409)
    await api('POST', renew, { ...monthly, expectedEndTime: card.endTime }, 409)
    assert.equal((await api('GET', '/orders')).total, 1)
    const cards = await api('GET', path)
    assert.equal(cards.total, 1)
    assert.equal(cards.records[0].endTime, card.endTime)
  }
  const update = (price: number, durationDays: number) =>
    api('PUT', '/membership/packages/1', { name: '月卡', price, durationDays })
  await update(450, 30)
  await rejectBoth()
  await update(300, 10)
  await rejectBoth()
  await update(300, 30)
  await api('PUT', '/areas/1', { name: 'A区', status: 0 })
  await rejectBoth()
  await api('POST', path, { ...monthly, plateNo: 'GLOBAL' })
})
test('expired renewal restarts the validity period', async (t) => {
  const { api, db } = await fixture(t)
  const card = await api('POST', '/membership/cards', { ...vehicle, ...monthly })
  const expectedEndTime = '2020-01-31 00:00:00'
  db.run("UPDATE membership_card SET start_time='2020-01-01 00:00:00',end_time=?", expectedEndTime)
  const renewed = await api('POST', '/membership/cards/' + card.cardId + '/renew', {
    ...monthly, expectedEndTime,
  })
  assert.ok(renewed.startTime > expectedEndTime)
  assert.equal(millis(renewed.endTime) - millis(renewed.startTime), 30 * 86400000)
  assert.equal((await api('GET', '/membership/cards')).records[0].startTime, renewed.startTime)
})
test('occupied spaces keep their identity and duration matches the preview to the second', async (t) => {
  const { api, db } = await fixture(t)
  const entry = await api('POST', '/records/in', vehicle)
  const path = '/spaces/' + entry.spaceId
  const expected = (await api('GET', '/spaces')).records[0]
  await api('PUT', path, { areaId: 1, spaceNo: 'NEW', expected }, 409)
  await api('PUT', path, { areaId: 2, spaceNo: entry.spaceNo, expected }, 409)
  db.run("UPDATE parking_record SET in_time=datetime('now','+8 hours','-901 seconds')")
  const preview = await api('POST', '/records/out/preview', vehicle)
  assert.equal(preview.spaceNo, entry.spaceNo)
  assert.equal(preview.durationSeconds, (millis(preview.outTime) - millis(preview.inTime)) / 1000)
  assert.ok(preview.durationSeconds >= 901)
  assert.equal(preview.amount, 5)
  const current = (await api('GET', '/records/current')).records[0]
  assert.ok(current.durationSeconds >= preview.durationSeconds)
})
test('disabled areas retain capacity but have no available spaces', async (t) => {
  const { api } = await fixture(t)
  await api('PUT', '/areas/1', { name: '停用区', status: 0 })
  const stats = await api('GET', '/spaces/overview')
  assert.equal(stats.total, 60)
  assert.equal(stats.free, 40)
  assert.equal(stats.disabled, 20)
  assert.equal((await api('GET', '/spaces?status=0')).total, stats.free)
  const disabled = await api('GET', '/spaces?status=2')
  assert.equal(disabled.total, stats.disabled)
  assert.equal(disabled.records[0].status, 2)
  assert.equal(disabled.records[0].storedStatus, 0)
  await api('PUT', '/spaces/1/status', { status: 2, expected: disabled.records[0] })
  await api('PUT', '/areas/1', { name: 'A区', status: 1 })
  assert.equal((await api('GET', '/spaces?status=0')).total, 59)
  assert.equal((await api('GET', '/spaces?status=2')).total, 1)
})
test('only unexpired memberships block area deletion', async (t) => {
  const { api, db } = await fixture(t)
  const { id } = await api('POST', '/areas', { name: '临时区' })
  await api('POST', '/membership/cards', { ...vehicle, areaId: id, ...monthly })
  await api('DELETE', '/areas/' + id, undefined, 409)
  db.run("UPDATE membership_card SET end_time='2020-01-01 00:00:00' WHERE area_id=?", id)
  await api('DELETE', '/areas/' + id)
})
test('completed records retain entry names after a space move and area rename', async (t) => {
  const { api } = await fixture(t)
  const entry = await api('POST', '/records/in', vehicle)
  await api('POST', '/records/out/settle', {
    recordId: entry.recordId, expectedAmount: 0, expectedMemberFree: false, payType: 1,
  })
  await api('PUT', '/spaces/' + entry.spaceId, { areaId: 2, spaceNo: 'B-NEW', expected: (await api('GET', '/spaces')).records[0] })
  await api('PUT', '/areas/1', { name: '新区' })
  const record = (await api('GET', '/records')).records[0]
  assert.equal(record.areaName, 'A区')
  const order = (await api('GET', '/orders')).records[0]
  assert.equal(order.areaName, record.areaName)
  assert.equal((await api('GET', '/orders/' + order.orderNo)).order.areaName, record.areaName)
  assert.equal(record.spaceNo, entry.spaceNo)
})
test('stale space edits, status updates and deletes cannot overwrite another administrator', async (t) => {
  const { api, login } = await fixture(t)
  const second = await login('admin')
  const getRow = async () => (await api('GET', '/spaces?size=100')).records.find((r: { id: number }) => r.id === 1)
  const expected = await getRow()
  await api('PUT', '/spaces/1', { expected, areaId: 2, spaceNo: 'B-NEW', type: 1 })
  await second('PUT', '/spaces/1', { ...expected, expected, remark: '旧页面' }, 409)
  await second('PUT', '/spaces/1/status', { expected, status: 2 }, 409)
  await second('DELETE', '/spaces/1', { expected }, 409)
  await second('DELETE', '/spaces/1', {}, 409)
  const moved = await getRow()
  assert.equal(moved.spaceNo, 'B-NEW')
  assert.equal(moved.areaId, 2)
  assert.equal(moved.type, 1)
  assert.equal(moved.status, 0)
  await api('PUT', '/spaces/1', { ...moved, expected: moved, remark: '新备注' })
  await second('DELETE', '/spaces/1', { expected: moved }, 409)
  const edited = await getRow()
  await api('PUT', '/spaces/1/status', { expected: edited, status: 3 })
  await second('DELETE', '/spaces/1', { expected: edited }, 409)
  await second('DELETE', '/spaces/1', { expected: await getRow() })
})
test('numbering prefers a padded sequence over a floor number when samples tie', async (t) => {
  const { api } = await fixture(t)
  const { id } = await api('POST', '/areas', { name: '地下车库' })
  const spaceNos = ['D-001-B1', 'D-002-B1', 'D-001-B2', 'D-002-B2']
  await api('POST', '/spaces/batch', { areaId: id, spaceNos })
  const data = await api('GET', '/spaces/numbering?areaId=' + id)
  assert.deepEqual([data.prefix, data.start, data.width, data.suffix], ['D-', 3, 3, '-B2'])
})
test('numbering suggests the next global free number and ignores deleted spaces', async (t) => {
  const { api } = await fixture(t)
  const path = '/spaces/numbering?areaId=1'
  const first = await api('GET', path)
  assert.deepEqual([first.prefix, first.start, first.width], ['A-', 21, 3])
  const other = await api('POST', '/spaces', { areaId: 2, spaceNo: 'a-021' })
  await api('POST', '/spaces', { areaId: 1, spaceNo: 'VIP-900' })
  const next = await api('GET', path)
  assert.equal(next.start, 22)
  assert.ok(next.taken.includes('a-021'))
  await api('POST', '/spaces/batch', { areaId: 1, spaceNos: ['A-022', 'A-021'] }, 409)
  assert.equal((await api('GET', path)).start, 22)
  const otherRow = (await api('GET', '/spaces?areaId=2')).records[0]
  await api('DELETE', '/spaces/' + other.id, { expected: otherRow })
  assert.equal((await api('GET', path)).start, 21)
  const area = await api('POST', '/areas', { name: 'D区' })
  const empty = await api('GET', '/spaces/numbering?areaId=' + area.id)
  assert.deepEqual([empty.prefix, empty.start, empty.width], ['D-', 1, 3])
})
test('suffixes, ten-digit starts, global collisions and exhausted sequences', async (t) => {
  const { api } = await fixture(t)
  const { id } = await api('POST', '/areas', { name: '新区' })
  const path = '/spaces/numbering?areaId=' + id
  await api('POST', '/spaces/batch', { areaId: id, spaceNos: ['D-021-东', 'D-022-东'] })
  await api('POST', '/spaces', { areaId: 1, spaceNo: 'd-023-东' })
  const next = await api('GET', path)
  assert.deepEqual([next.prefix, next.start, next.width, next.suffix], ['D-', 24, 3, '-东'])
  await api('POST', '/spaces/batch', { areaId: id, spaceNos: ['VIP-1000000001', 'VIP-1000000002'] })
  assert.equal((await api('GET', path)).start, 1000000003)
  await api('POST', '/spaces', { areaId: id, spaceNo: 'VIP-9999999999' })
  assert.equal((await api('GET', path)).start, null)
})
test('batch accepts 5000 long Chinese numbers and locates the first row in area order', async (t) => {
  const { api } = await fixture(t)
  const spaceNos = Array.from({ length: 5000 }, (_, i) => '东'.repeat(46) + String(i).padStart(4, '0')).reverse()
  const result = await api('POST', '/spaces/batch', { areaId: 1, spaceNos })
  assert.equal(result.count, 5000)
  assert.equal(result.ids.length, 5000)
  assert.equal(result.firstOffset, 20)
  const page = await api('GET', '/spaces?areaId=1&page=2&size=20')
  assert.equal(page.records[0].id, result.ids[4999])
  await api('POST', '/spaces/batch', { areaId: 1, spaceNos: [...spaceNos, 'extra'] }, 400)
})
test('numbering varies the sequence before a fixed numeric suffix', async (t) => {
  const { api } = await fixture(t)
  const { id } = await api('POST', '/areas', { name: '地下二层' })
  await api('POST', '/spaces/batch', { areaId: id, spaceNos: ['D-021-B2', 'D-022-B2'] })
  const data = await api('GET', '/spaces/numbering?areaId=' + id)
  assert.deepEqual([data.prefix, data.start, data.width, data.suffix], ['D-', 23, 3, '-B2'])
})
test('focus follows the first new space across page boundaries after concurrent changes', async (t) => {
  const { api } = await fixture(t)
  const batch = await api('POST', '/spaces/batch', { areaId: 1, spaceNos: ['A-022', 'A-021'] })
  assert.equal(batch.firstId, batch.ids[1])
  const path = '/spaces?areaId=1&page=2&size=20&focusId=' + batch.firstId
  assert.equal((await api('GET', path)).current, 2)
  await api('DELETE', '/spaces/1', { expected: (await api('GET', '/spaces')).records[0] })
  const updated = await api('GET', path)
  assert.equal(updated.current, 1)
  assert.equal(updated.records[19].id, batch.firstId)
  await api('POST', '/spaces', { areaId: 1, spaceNo: 'A-000' })
  assert.equal((await api('GET', path)).current, 2)
})
test('area status, custom rules, atomic batch creation and soft deletion', async (t) => {
  const { api } = await fixture(t)
  const rule = await api('POST', '/billing-rules', { name: '按次', ruleType: 1, firstHourFee: 3.25 })
  const area = { name: 'D', billingRuleId: rule.id, status: 0 }
  const { id } = await api('POST', '/areas', area)
  await api('POST', '/spaces/batch', { areaId: id, spaceNos: ['D1', 'D1'] }, 409)
  assert.equal((await api('GET', '/spaces?areaId=' + id)).total, 0)
  await api('POST', '/spaces/batch', { areaId: id, spaceNos: ['D1', 'D2'] })
  await api('POST', '/records/in', { ...vehicle, areaId: id }, 409)
  await api('PUT', '/areas/' + id, { ...area, status: 1 })
  assert.equal((await api('GET', '/billing-rules/active?areaId=' + id)).firstHourFee, 3.25)
  await api('DELETE', '/billing-rules/' + rule.id, undefined, 409)
  await api('POST', '/billing-rules/' + rule.id + '/default')
  const space = (await api('GET', '/spaces?areaId=' + id)).records[0]
  await api('DELETE', '/spaces/' + space.id, { expected: space })
  await api('POST', '/spaces', { spaceNo: space.spaceNo, areaId: id })
})
test('second precision, caps, midnight and night overlap', () => {
  const rule = { free_minutes: 15, first_hour_fee: 500, hourly_fee: 300, max_daily_fee: 1000 }
  const fee = (seconds: number, start = '2026-01-01 10:00:00') =>
    calculate(start, stamp(millis(start) + seconds * 1000), rule, false).amount
  for (const [s, n] of [
    [900, 0],
    [901, 500],
    [4500, 500],
    [4501, 800],
    [10800, 1000],
  ])
    assert.equal(fee(s), n)
  assert.equal(fee(901, '2026-01-01 23:59:30'), 500)
  Object.assign(rule, { night_start: '22:00:00', night_end: '06:00:00', night_fee: 900 })
  assert.equal(fee(7200, '2026-01-01 23:00:00'), 900)
  assert.equal(fee(3600, '2026-01-01 05:00:00'), 900)
  assert.equal(fee(86400, '2026-01-01 23:00:00'), 2800)
})

test('parallel API calls cannot allocate one plate twice, CSV and anonymous routes', async (t) => {
  const { app, db } = await fixture(t)
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'admin', password: process.env.ADMIN_PASSWORD || '123456' },
  })
  const headers = { authorization: 'Bearer ' + login.json().data.token }
  const post = (url: string, payload: object) =>
    app.inject({ method: 'POST', url: '/api' + url, payload, headers })
  const arrivals = await Promise.all([post('/records/in', vehicle), post('/records/in', vehicle)])
  assert.deepEqual(arrivals.map((r) => r.statusCode).sort(), [200, 409])
  const recordId = arrivals.find((r) => r.statusCode === 200)!.json().data.recordId
  const settle = { recordId, expectedMemberFree: false, expectedAmount: 0, payType: 1 }
  const exits = await Promise.all([
    post('/records/out/settle', settle),
    post('/records/' + recordId + '/manual-out', { remark: '误入' }),
  ])
  assert.deepEqual(exits.map((r) => r.statusCode).sort(), [200, 409])
  assert.equal(db.one('SELECT count(*) count FROM parking_space WHERE status=1')?.count, 0)
  const csv = await app.inject({ url: '/api/reports/revenue/export', headers })
  assert.equal(csv.statusCode, 200)
  assert.match(String(csv.headers['content-type']), /^text\/csv/)
  assert.match(csv.body, /日期,订单数,营收/)
  assert.equal((await app.inject({ url: '/health' })).statusCode, 200)
})

test('schema creates snapshot columns directly without a database version', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const { readFileSync } = await import('node:fs')
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(readFileSync(new URL('../src/schema.sql', import.meta.url), 'utf8'))
    db.prepare('SELECT space_no, area_name FROM parking_record')
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 0)
  } finally {
    db.close()
  }
})

test('SQLite file preserves sessions and orders across restarts and does not reseed', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'parkcar-test-'))
  const file = join(dir, 'test.sqlite')
  let app = createApp({ file })
  t.after(async () => {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'admin', password: process.env.ADMIN_PASSWORD || '123456' },
  })
  const headers = { authorization: 'Bearer ' + login.json().data.token }
  const response = await app.inject({
    method: 'POST',
    url: '/api/membership/cards',
    payload: { ...vehicle, ...monthly },
    headers,
  })
  assert.equal(response.statusCode, 200)
  await app.close()
  app = createApp({ file })
  const result = await app.inject({ url: '/api/orders', headers })
  assert.equal(result.json().data.records[0].paidAmount, 300)
  assert.equal(app.store.one('SELECT count(*) n FROM parking_space')?.n, 60)
})
