// src/index.js
import express from 'express'
import bodyParser from 'body-parser'
import cors from 'cors'
import dotenv from 'dotenv'
import { logger } from './utils/logger.js'
import { createNode } from './services/orbitdb-p2p.js'
import { connectIPFSAPI } from './services/ipfs-api.js'
import { startWatchdog } from './services/watchdog.js'
import { createStatusRouter } from './routes/status.routes.js'
import { createStoresRouter } from './routes/stores.routes.js'
import { bootstrapStores } from './services/stores.js'

dotenv.config()

const PORT = process.env.PORT || 4000

async function startServer() {
  let orbitdb
  let ipfs
  let libp2p
  let watchdog

  try {
    logger.info('🚀 Iniciando EcoLATAM OrbitDB Gateway...')

    // 1️⃣ Inicializar stack P2P completo (Libp2p + Helia + OrbitDB)
    const node = await createNode()
    orbitdb = node.orbitdb
    ipfs = node.ipfs
    libp2p = node.libp2p
    logger.info(`✅ OrbitDB listo — PeerID: ${libp2p.peerId.toString()}`)

    // 2️⃣ Conectar al nodo IPFS remoto (Kubo RPC)
    const ipfsRPC = connectIPFSAPI()
    await ipfsRPC.id()
    logger.info('✅ IPFS RPC conectado correctamente')

    const getNodeState = () => ({ orbitdb, ipfs, libp2p })

    // 3️⃣ Watchdog de reconexión
    const reconnectFn = async () => {
      logger.info('🔄 Reintentando inicialización completa de OrbitDB...')

      await Promise.allSettled([
        orbitdb?.stop?.(),
        ipfs?.stop?.(),
        libp2p?.stop?.()
      ])

      const refreshed = await createNode()
      orbitdb = refreshed.orbitdb
      ipfs = refreshed.ipfs
      libp2p = refreshed.libp2p

      logger.info(`✅ Nodo OrbitDB restaurado — PeerID: ${libp2p.peerId.toString()}`)
    }
    const minPeers = Number.isNaN(Number(process.env.WATCHDOG_MIN_PEERS))
      ? 0
      : Math.max(0, Number(process.env.WATCHDOG_MIN_PEERS))
    watchdog = startWatchdog({ getNodeState, reconnectFn, minPeers })

    // 4️⃣ Servidor Express
    const app = express()
    app.use(cors())
    app.use(bodyParser.json({ limit: '10mb' }))
    app.use(bodyParser.urlencoded({ extended: true }))
    app.locals.ipfsRPC = ipfsRPC

    // 5️⃣ Bootstrap y rutas
    await bootstrapStores(orbitdb)

    app.use('/status', createStatusRouter({ getNodeState, watchdog }))
    app.use('/stores', createStoresRouter(() => orbitdb))

    // 6️⃣ Ruta raíz
    app.get('/', (_, res) => {
      res.json({
        service: 'EcoLATAM OrbitDB Gateway',
        version: '1.0.0',
        message: 'Servicio operativo 🌿',
        uptime: process.uptime().toFixed(0) + 's'
      })
    })

    // 7️⃣ Iniciar servidor
    app.listen(PORT, () => {
      logger.info(`🌍 Gateway corriendo en puerto ${PORT}`)
    })

    // 8️⃣ Cierre limpio
    const gracefulShutdown = async () => {
      logger.info('🛑 Cerrando servicio...')
      watchdog?.stop()
      await Promise.allSettled([
        orbitdb?.stop?.(),
        ipfs?.stop?.(),
        libp2p?.stop?.()
      ])
      process.exit(0)
    }

    process.on('SIGINT', gracefulShutdown)
    process.on('SIGTERM', gracefulShutdown)
  } catch (err) {
    logger.error(`❌ Error crítico al iniciar el servicio: ${err.message}`, { err })
    process.exit(1)
  }
}

startServer()
