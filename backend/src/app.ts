import type { FastifyRequest, FastifyError } from 'fastify'
import type { Store } from './db.ts'
import type { Account, Context, Body, Query, Handler, Routes, WriteMethod } from './types.ts'
declare module 'fastify' {
  interface FastifyInstance {
    store: Store
  }
}
import Fastify from 'fastify'
import bcrypt from 'bcryptjs'
import { randomBytes, createHash } from 'node:crypto'
import { openStore, publicData, stamp } from './db.ts'
import { check, str, profile } from './common.ts'
import { management } from './management.ts'
import { parking } from './parking.ts'
import { membership } from './membership.ts'
import { reports } from './reports.ts'

const digest = (token: string) => createHash('sha256').update(token).digest('hex')
export function createApp({ file, logger = false }: { file?: string; logger?: boolean } = {}) {
  const db = openStore(file)
  const app = Fastify({ logger, bodyLimit: 256 * 1024 })
  app.decorate('store', db)
  app.addHook('onClose', async () => db.close())
  app.setErrorHandler<FastifyError>((error, req, reply) => {
    const conflict = error.message.includes('UNIQUE constraint failed')
    const code = conflict ? 409 : error.statusCode || 500
    if (code >= 500) req.log.error(error)
    reply.code(code).send({
      code,
      message: conflict ? '记录重复，请刷新后重试' : code >= 500 ? '服务器内部错误' : error.message,
      data: null,
    })
  })
  const ok = (data: unknown) => ({ code: 0, message: '成功', data: publicData(data ?? null) })
  app.get('/health', () => ok(db.one('SELECT 1 AS ready')))
  function log(
    req: FastifyRequest,
    user: Pick<Account, 'id' | 'username'>,
    module: string,
    action: string,
    content: string,
  ) {
    db.insert('operation_log', {
      user_id: user.id,
      username: user.username,
      module,
      action,
      content,
      ip: req.ip,
    })
  }
  app.post<{ Body: Body }>('/api/auth/login', async (req) => {
    const { username, password } = req.body || {}
    const row = db.one<Account>(
      'SELECT * FROM sys_user WHERE username=? AND deleted=0 AND status=1',
      str(username, 50, true),
    )
    check(
      row &&
        typeof password === 'string' &&
        Buffer.byteLength(password) <= 72 &&
        (await bcrypt.compare(password, row.password)),
      '用户名或密码错误',
      401,
    )
    const token = randomBytes(32).toString('hex')
    return db.transaction(() => {
      const current = db.one<Account>(
        'SELECT * FROM sys_user WHERE id=? AND password=? AND deleted=0 AND status=1',
        row.id,
        row.password,
      )
      check(current, '账号状态已变化', 401)
      db.run('DELETE FROM session WHERE expires<=?', Date.now())
      db.insert('session', { digest: digest(token), user_id: row.id, expires: Date.now() + 86400000 })
      log(req, current, '认证', '登录', '登录成功')
      return ok({ token, user: profile(db, current) })
    })
  })

  // Mutations authenticate and audit inside the same SQLite write transaction.
  function route(
    method: WriteMethod | 'GET',
    url: string,
    handler: Handler,
    admin = true,
    audit?: [string, string],
  ) {
    app.route<{ Body: Body; Querystring: Query; Params: Record<string, string> }>({
      method,
      url: '/api' + url,
      ...(method === 'POST' && url === '/spaces/batch' ? { bodyLimit: 1024 * 1024 } : {}),
      handler: async (req, reply) => {
        const execute = () => {
          const token = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1]
          const row =
            token &&
            db.one<Account>(
              'SELECT u.* FROM session s JOIN sys_user u ON u.id=s.user_id WHERE digest=? AND expires>? AND u.status=1 AND u.deleted=0',
              digest(token),
              Date.now(),
            )
          check(row, '请重新登录', 401)
          const user = profile(db, row)
          check(user.admin || (!admin && user.roles.includes('OPERATOR')), '无权执行此操作', 403)
          const b = req.body ?? {}
          check(typeof b === 'object' && !Array.isArray(b))
          const ctx: Context = { user, db, b, q: req.query, p: req.params, now: stamp(), reply }
          const data = handler(ctx)
          if (audit)
            log(
              req,
              user,
              ...audit,
              [
                ctx.info || b.plateNo || b.name || b.username || b.spaceNo || '',
                req.params.id ||
                  b.recordId ||
                  (data && typeof data === 'object' && 'id' in data ? data.id : '') ||
                  '',
              ]
                .join(' ')
                .trim(),
            )
          return reply.getHeader('content-type') ? data : ok(data)
        }
        return method === 'GET' ? execute() : db.transaction(execute)
      },
    })
  }
  const get: Routes['get'] = (url, handler, admin = false) => route('GET', url, handler, admin)
  const write: Routes['write'] = (method, url, module, action, handler, admin = true) =>
    route(method, url, handler, admin, [module, action])
  get('/auth/me', ({ user }) => user)
  for (const register of [management, parking, membership, reports]) register({ get, write })
  return app
}
