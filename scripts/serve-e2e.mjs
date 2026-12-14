import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import {
	cp,
	mkdir,
	mkdtemp,
	readFile,
	rm,
	stat,
	symlink,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const work = await mkdtemp(join(tmpdir(), 'baro-browser-tests-'))
let build
let server
let stopping = false
async function stop(code = 0) {
	if (stopping) return
	stopping = true
	build?.kill('SIGTERM')
	if (server) {
		server.closeAllConnections()
		await new Promise(resolve => server.close(resolve))
	}
	await rm(work, { recursive: true, force: true })
	process.exit(code)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())

try {
	// Copy only build inputs. Never copy .env, Git metadata, browser data or out/.
	for (const name of [
		'src',
		'public',
		'package.json',
		'tsconfig.json',
		'next.config.ts',
		'postcss.config.mjs',
	])
		await cp(join(source, name), join(work, name), { recursive: true })
	// A test-only entry supplies deterministic address results to the real form.
	// It exists only in this isolated build, never in src/app or a release.
	const groupFixture = join(work, 'src/app/e2e-travel-groups')
	await mkdir(groupFixture, { recursive: true })
	await cp(
		join(source, 'tests/e2e/fixtures/travel-groups-page.tsx'),
		join(groupFixture, 'page.tsx'),
	)
	await symlink(
		join(source, 'node_modules'),
		join(work, 'node_modules'),
		'junction',
	)
	const env = { ...process.env }
	for (const key of Object.keys(env))
		if (key.startsWith('NEXT_PUBLIC_')) env[key] = ''
	Object.assign(env, {
		NEXT_TELEMETRY_DISABLED: '1',
		SITES_STATIC_EXPORT: '1',
		NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY: '',
		NEXT_PUBLIC_SUPABASE_URL: 'https://baro-e2e.invalid',
		NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_browser_fixture_only',
		NEXT_PUBLIC_TRAVEL_API_URL:
			'https://baro-e2e.invalid/functions/v1/travel-api',
		NEXT_PUBLIC_BRAND_CATALOG_URL: 'http://127.0.0.1:4173/catalog/brands.json',
		NEXT_PUBLIC_OVERPASS_URL: 'http://127.0.0.1:4173/__e2e/overpass',
	})
	build = spawn(
		process.execPath,
		[join(work, 'node_modules/next/dist/bin/next'), 'build', '--webpack'],
		{
			cwd: work,
			env,
			stdio: 'inherit',
		},
	)
	const code = await new Promise((resolve, reject) => {
		build.once('error', reject)
		build.once('exit', resolve)
	})
	build = null
	if (code !== 0) throw new Error(`Browser fixture build failed (${code})`)
	const root = join(work, 'out')
	const mime = {
		'.html': 'text/html',
		'.js': 'text/javascript',
		'.css': 'text/css',
		'.json': 'application/json',
		'.svg': 'image/svg+xml',
		'.png': 'image/png',
		'.jpg': 'image/jpeg',
		'.webp': 'image/webp',
		'.ico': 'image/x-icon',
		'.webmanifest': 'application/manifest+json',
		'.txt': 'text/plain',
	}
	server = createServer(async (request, response) => {
		try {
			if (!['GET', 'HEAD'].includes(request.method)) {
				response.writeHead(405).end()
				return
			}
			const pathname = decodeURIComponent(
				new URL(request.url, 'http://127.0.0.1:4173').pathname,
			)
			let file = resolve(root, '.' + pathname)
			const local = relative(root, file)
			if (local === '..' || local.startsWith('..' + sep))
				throw new Error('Outside static root')
			if ((await stat(file)).isDirectory()) file = join(file, 'index.html')
			const body = await readFile(file)
			response.writeHead(200, {
				'content-type': `${mime[extname(file)] || 'application/octet-stream'}; charset=utf-8`,
				'cache-control': 'no-store',
			})
			response.end(request.method === 'HEAD' ? undefined : body)
		} catch {
			response.writeHead(404).end('Not found')
		}
	})
	server.on('error', error => {
		console.error(error.message)
		void stop(1)
	})
	server.listen(4173, '127.0.0.1', () =>
		console.log('Isolated browser fixture ready at http://127.0.0.1:4173'),
	)
} catch (error) {
	console.error(error.message)
	await stop(1)
}
