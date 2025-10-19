import os from 'os'
import process from 'process'
import { logger } from './logger.js'

/**
 * Genera un snapshot del estado del sistema y del nodo OrbitDB/Helia.
 * Recibe las instancias para poder consultar peers, stores y uptime.
 */
export async function getHealthStatus({ orbitdb = null, ipfs = null, libp2p = null }) {
  try {
    const memory = process.memoryUsage()
    const uptime = process.uptime()
    const peers = libp2p ? await libp2p.getPeers() : []
    const stores = orbitdb ? Object.keys(orbitdb.databases || {}) : []

    return {
      service: 'ecolatam-orbitdb-gateway',
      timestamp: new Date().toISOString(),
      system: {
        hostname: os.hostname(),
        platform: os.platform(),
        arch: os.arch(),
        uptime: `${Math.floor(uptime)}s`,
        memory: {
          rss: (memory.rss / 1024 / 1024).toFixed(2) + ' MB',
          heapUsed: (memory.heapUsed / 1024 / 1024).toFixed(2) + ' MB'
        }
      },
      network: {
        peerCount: peers.length,
        peerIds: peers.map((p) => p.toString()).slice(0, 5) // muestra hasta 5 peers
      },
      orbitdb: orbitdb
        ? {
            id: orbitdb.identity.id,
            openStores: stores.length,
            storeNames: stores
          }
        : null,
      ipfs: ipfs
        ? {
            blockstore: ipfs.blockstore ? 'active' : 'unavailable',
            hasRepo: !!ipfs.repo
          }
        : null
    }
  } catch (err) {
    logger.error(`Health check failed: ${err.message}`)
    return { error: 'Health check failed', details: err.message }
  }
}
