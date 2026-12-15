// `npm run demo`: the real app on the Vite dev server, signed in as a demo person, with no account, no key and no
// network. The Supabase the app talks to is the fake of the phone browser tests (e2e/support/fakeSupabase.ts), served
// on the same origin under `/auth/v1/` and `/rest/v1/`; its data is `demoWorld()` (frontend/demo/world.ts), held in
// this process, so a reload keeps what the visitor logged and a restart starts again. No env file is read.
//
//   npm run demo [-- --port <n>]
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createServer as createViteServer, type Plugin, type ViteDevServer } from 'vite'
import { FakeSupabase, sessionJson } from '../../e2e/support/fakeSupabase.ts'
import { E2E_USER } from '../../e2e/support/fixtures.ts'
import { storageKeyFor } from '../src/supabase.ts'
import { USER_ID_KEY } from '../src/utils/storage.ts'
import { demoWorld } from './world.ts'

export interface Demo {
  /** The page to open: `http://127.0.0.1:<port>/`. */
  url: string
  fake: FakeSupabase
  close: () => Promise<void>
}

const DEFAULT_PORT = 5180
const HOST = '127.0.0.1'
const FRONTEND_DIR = fileURLToPath(new URL('../', import.meta.url))
const SUPABASE_PATHS = ['/auth/v1/', '/rest/v1/']
/** Where the page keeps the start it was seeded for: a new start clears the browser's copy of the old one. */
const BOOT_KEY = 'demo-boot'

const readBody = async (req: IncomingMessage): Promise<string | null> => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : null
}

/**
 * Written into index.html before the app's own script: on the first page load of a start, clear what the browser kept
 * from an earlier start (the saved block, a running workout) and store the demo person's session and owner mark, so
 * the app opens signed in (without the mark it would clear the stored data, the start's mark included, and reload for
 * ever). A reload in the same start keeps everything.
 */
const seedPlugin = (boot: string, supabaseUrl: string): Plugin => {
  const script = `(() => {
  const s = localStorage
  if (s.getItem(${JSON.stringify(BOOT_KEY)}) === ${JSON.stringify(boot)}) return
  s.clear()
  s.setItem(${JSON.stringify(BOOT_KEY)}, ${JSON.stringify(boot)})
  s.setItem(${JSON.stringify(storageKeyFor(supabaseUrl))}, ${JSON.stringify(JSON.stringify(sessionJson()))})
  s.setItem(${JSON.stringify(USER_ID_KEY)}, ${JSON.stringify(E2E_USER.id)})
})()`
  return {
    name: 'demo-seed',
    transformIndexHtml: () => [{ tag: 'script', children: script, injectTo: 'head-prepend' }],
  }
}

/** The only `VITE_*` settings the app sees: the shell's own are dropped, so nothing points at a real service. */
const demoEnv = (origin: string): void => {
  for (const key of Object.keys(process.env)) if (key.startsWith('VITE_')) delete process.env[key]
  process.env.VITE_SUPABASE_URL = origin
  process.env.VITE_SUPABASE_ANON_KEY = 'demo'
}

/** Start the demo on `port` (0 picks a free one). Resolves once the page and the fake answer. */
export const startDemo = async ({ port = DEFAULT_PORT } = {}): Promise<Demo> => {
  const fake = new FakeSupabase(`${HOST}:${port}`)
  fake.world = demoWorld()
  let app: ((req: IncomingMessage, res: ServerResponse) => void) | null = null
  const server = createHttpServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://demo')
    if (SUPABASE_PATHS.some((p) => url.pathname.startsWith(p))) {
      readBody(req)
        .then((body) => {
          const reply = fake.respond(req.method ?? 'GET', url, body)
          res.writeHead(reply.status, reply.headers).end(reply.body)
        })
        .catch((error: unknown) => {
          console.error(`demo: ${req.method} ${url.pathname} failed:`, error)
          res.writeHead(500).end()
        })
      return
    }
    if (app) return app(req, res)
    res.writeHead(503).end('starting')
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, HOST, resolve)
  })
  const stopServer = async (): Promise<void> => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  const origin = `http://${HOST}:${(server.address() as AddressInfo).port}`
  let vite: ViteDevServer
  try {
    demoEnv(origin)
    vite = await createViteServer({
      configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
      root: FRONTEND_DIR,
      // No env file at all: the two settings above are everything the app needs.
      envDir: false,
      mode: 'development',
      appType: 'spa',
      clearScreen: false,
      logLevel: 'warn',
      server: { middlewareMode: true, hmr: { server } },
      plugins: [seedPlugin(String(Date.now()), origin)],
    })
  } catch (error) {
    // A listening server would keep the process (and a test) alive: close it, then fail.
    await stopServer()
    throw error
  }
  app = vite.middlewares
  return {
    url: `${origin}/`,
    fake,
    close: async () => {
      await vite.close()
      await stopServer()
    },
  }
}

const USAGE = 'usage: npm run demo [-- --port <n>]'

/** The port of `--port <n>` or `--port=<n>`; any other argument stops with the usage line. */
const portArg = (argv: string[]): number => {
  const refuse = (): never => {
    console.error(USAGE)
    process.exit(1)
  }
  let raw: string | undefined
  try {
    const options = { port: { type: 'string' } } as const
    const { values, tokens } = parseArgs({ args: argv, options, strict: true, tokens: true })
    // A bare `--` is an argument like any other here, not the end of the options.
    if (tokens.some((t) => t.kind === 'option-terminator')) refuse()
    raw = values.port
  } catch (error) {
    // parseArgs refuses an unknown option, a positional or a missing value with an ERR_PARSE_ARGS_* code.
    const code = (error as NodeJS.ErrnoException).code ?? ''
    if (!code.startsWith('ERR_PARSE_ARGS_')) throw error
    refuse()
  }
  if (raw === undefined) return argv.length === 0 ? DEFAULT_PORT : refuse()
  const port = Number(raw)
  if (raw === '' || !Number.isInteger(port) || port < 0 || port > 65535) refuse()
  return port
}

if (import.meta.main) {
  const port = portArg(process.argv.slice(2))
  let demo: Demo
  try {
    demo = await startDemo({ port })
  } catch (error) {
    const inUse = (error as NodeJS.ErrnoException).code === 'EADDRINUSE'
    console.error(
      inUse
        ? `error: port ${port} is in use; try npm run demo -- --port <n>`
        : `error: ${error instanceof Error ? error.message : String(error)}`,
    )
    process.exit(1)
  }
  console.log(
    [
      `Demo running at ${demo.url}`,
      'Signed in as a demo person with a block from the fallback planner. No account, no key, no network.',
      'What you log lives in memory: a restart starts again. Ctrl-C stops it.',
    ].join('\n'),
  )
  const stop = (): void => {
    demo.close().then(
      () => process.exit(0),
      (error: unknown) => {
        console.error(`error: ${error instanceof Error ? error.message : String(error)}`)
        process.exit(1)
      },
    )
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
