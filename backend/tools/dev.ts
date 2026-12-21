import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const script = fileURLToPath(import.meta.url)
const root = path.resolve(path.dirname(script), '../..')
process.chdir(root)
const key = createHash('sha256').update(root).digest('hex').slice(0, 20)
const pipe =
  process.platform === 'win32' ? '\\\\.\\pipe\\parkcar-' + key : path.join(root, '.local-dev/dev.sock')
const url = 'http://localhost:5173/'
function send(command: string) {
  return new Promise<string | null>((resolve, reject) => {
    const socket = net.connect(pipe, () => socket.write(command))
    socket.setTimeout(15000, () => socket.destroy(new Error('Dev server timed out')))
    socket.once('data', (data) => resolve(data.toString()))
    socket.once('error', (e: NodeJS.ErrnoException) =>
      ['ENOENT', 'ECONNREFUSED'].includes(e.code || '') ? resolve(null) : reject(e),
    )
  })
}
function dependencies(dir: string) {
  const installed = fs.statSync(dir + '/node_modules/.package-lock.json', { throwIfNoEntry: false })
  if (installed && installed.mtimeMs >= fs.statSync(dir + '/package-lock.json').mtimeMs) return
  console.log('Installing ' + dir + ' dependencies...')
  const args = ['ci', '--no-fund', '--no-audit', '--registry=https://registry.npmjs.org']
  const win = process.platform === 'win32'
  execFileSync(win ? 'cmd.exe' : 'npm', win ? ['/d', '/c', 'npm.cmd', ...args] : args, {
    cwd: dir,
    stdio: 'inherit',
  })
}
async function serve() {
  const { createApp } = await import('../src/app.ts')
  const viteModule = '../../frontend/node_modules/vite/dist/node/index.js'
  const {
    createServer,
  }: {
    createServer(options: {
      root: string
      server: { strictPort: boolean; port: number }
    }): Promise<{ listen(): Promise<unknown>; close(): Promise<void> }>
  } = await import(viteModule)
  const api = createApp({ logger: true })
  await api.listen({ host: '127.0.0.1', port: 8080 })
  process.env.PARKCAR_API_TARGET = 'http://127.0.0.1:8080'
  const vite = await createServer({
    root: path.resolve('frontend'),
    server: { strictPort: true, port: 5173 },
  })
  await vite.listen()
  const control = net.createServer((socket) => {
    socket.on('error', () => {})
    socket.once('data', async (data) => {
      if (data.toString() !== 'stop') return socket.end('ready')
      control.close()
      await vite.close()
      await api.close()
      socket.end('stopped', () => process.exit(0))
    })
  })
  control.listen(pipe)
}
async function main(command = 'start') {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 13)) throw Error('Please install Node.js 22.13 or newer')
  if (command === 'serve') return serve()
  if (!['start', 'restart', 'stop'].includes(command)) throw Error('Use runDev.bat [start|stop|restart]')
  if (command !== 'start') {
    console.log((await send('stop')) || 'Already stopped')
    if (command === 'stop') return
  }
  if (!(await send('status'))) {
    fs.mkdirSync('.local-dev', { recursive: true })
    dependencies('backend')
    dependencies('frontend')
    const fd = fs.openSync('.local-dev/dev.log', 'w')
    const child = spawn(process.execPath, ['--experimental-strip-types', script, 'serve'], {
      detached: true,
      windowsHide: true,
      stdio: ['ignore', fd, fd],
    })
    fs.closeSync(fd)
    child.unref()
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null)
        throw Error('Startup failed. Check ports 8080 and 5173 and .local-dev/dev.log')
      if (await send('status')) break
      await sleep(200)
    }
  }
  const res = await fetch(url + 'api/areas', { signal: AbortSignal.timeout(5000) })
  if (res.status !== 401 || (await res.json()).code !== 401) throw Error('API proxy check failed')
  console.log('Ready: ' + url + ' (Fastify 8080, SQLite). Stop with runDev.bat stop')
}
main(process.argv[2]).catch((e) => {
  console.error(e)
  process.exit(1)
})
