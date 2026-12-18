import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import {
  type IncomingMessage,
  request as httpRequest,
} from 'node:http'
import { request as httpsRequest } from 'node:https'
import {
  join,
  resolve,
} from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig } from 'vite'

function serveLeaderboardJson(): Plugin {
  return {
    name: 'serve-leaderboard-json',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.startsWith('/hsr-optimizer/leaderboard/') && req.url.endsWith('.json')) {
          const filename = req.url.replace('/hsr-optimizer/leaderboard/', '')
          const filePath = join(server.config.root, 'public', 'leaderboard', filename)
          try {
            const content = readFileSync(filePath, 'utf-8')
            res.setHeader('Content-Type', 'application/json')
            res.end(content)
          } catch {
            next()
          }
          return
        }
        next()
      })
    },
  }
}

/**
 * The archiver sends no CORS headers, so a browser won't let the page read its warp history when
 * the two sit on different origins. In dev the dev server makes the call instead: the page asks
 * for /archiver-bridge/... with an X-Archer-Upstream header naming the archiver, and the server
 * forwards it, where CORS doesn't apply.
 */
function archiverBridge(): Plugin {
  const prefix = '/archiver-bridge/'
  return {
    name: 'archiver-bridge',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith(prefix)) return next()

        const upstream = req.headers['x-archiver-upstream']
        if (typeof upstream !== 'string' || !/^https?:\/\//.test(upstream)) {
          res.statusCode = 400
          res.end('the archiver bridge needs an X-Archer-Upstream header naming the archiver')
          return
        }

        // Bridge-only: ARCHIVER_BRIDGE_INSECURE=1 reaches an archiver on a privately-signed
        // certificate without verifying it, which is what a home-lab CA needs
        const target = new URL(req.url.slice(prefix.length - 1), upstream)
        const forward = (remote: IncomingMessage) => {
          res.statusCode = remote.statusCode ?? 502
          const contentType = remote.headers['content-type']
          if (contentType) res.setHeader('content-type', contentType)
          remote.pipe(res)
        }
        const request = target.protocol === 'https:'
          ? httpsRequest(target, { rejectUnauthorized: process.env.ARCHIVER_BRIDGE_INSECURE !== '1' }, forward)
          : httpRequest(target, forward)
        request.on('error', (e) => {
          res.statusCode = 502
          res.end(`the archiver bridge could not reach the archiver: ${e.message}`)
        })
        request.end()
      })
    },
  }
}

export default defineConfig({
  base: '/hsr-optimizer',
  plugins: [
    serveLeaderboardJson(),
    archiverBridge(),
    react(),
  ],
  resolve: {
    tsconfigPaths: true,
    alias: {
      // colorthief/internals barrel includes WasmQuantizer with a broken wasm import.
      // Alias to the specific source modules we need, bypassing the barrel entirely.
      'colorthief-pipeline': resolve(import.meta.dirname, 'node_modules/colorthief/src/pipeline.ts'),
      'colorthief-swatches': resolve(import.meta.dirname, 'node_modules/colorthief/src/swatches.ts'),
      'colorthief-mmcq': resolve(import.meta.dirname, 'node_modules/colorthief/src/quantizers/mmcq.ts'),
    },
  },
  optimizeDeps: {
    include: ['colorthief-pipeline', 'colorthief-swatches', 'colorthief-mmcq'],
  },
  build: {
    target: 'esnext',
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: /node_modules[\\/](react|react-dom)[\\/]/, priority: 20 },
            { name: 'ag-grid', test: /node_modules[\\/]ag-grid/, priority: 15 },
            { name: 'recharts', test: /node_modules[\\/](recharts|d3-)/, priority: 15 },
            { name: 'mantine', test: /node_modules[\\/]@mantine/, priority: 15 },
            { name: 'spine', test: /node_modules[\\/]@esotericsoftware/, priority: 15 },
            { name: 'i18n', test: /node_modules[\\/](i18next|js-yaml|react-i18next)/, priority: 15 },
            { name: 'vendor-misc', test: /node_modules/, priority: 1 },
          ],
        },
        minify: {
          compress: {
            dropConsole: true,
            dropDebugger: true,
          },
        },
      },
    },
    cssCodeSplit: true,
    sourcemap: false,
  },
  preview: {
    port: 3000,
    host: '127.0.0.1',
    strictPort: true,
  },
  server: {
    open: true,
    port: 3000,
    warmup: {
      clientFiles: [
        'src/index.tsx',
        'src/App.tsx',
        'src/lib/tabs/Tabs.tsx',
        'src/lib/sets/setConfigRegistry.ts',
      ],
    },
    watch: {
      ignored: [
        '**/public/assets/**',
        '**/public/leaderboard/**',
        '**/.*/**',
      ],
    },
  },
  test: {
    environment: 'node',
    slowTestThreshold: 500,
    exclude: ['node_modules/**', 'tests/**', 'plans/**'],
    execArgv: ['--no-webstorage'],
  },
  worker: {
    format: 'iife',
    rolldownOptions: {
      output: {
        format: 'iife',
        codeSplitting: false,
      },
    },
  },
})
