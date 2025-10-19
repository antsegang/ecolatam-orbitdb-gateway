import express from 'express'
import { getHealthStatus } from '../utils/health.js'
import { logger } from '../utils/logger.js'
import { listOpenStores, loadStoreList } from '../services/stores.js'

export function createStatusRouter({ getNodeState, watchdog }) {
  const router = express.Router()

  /**
   * GET /status → estado completo del servicio
   */
  router.get('/', async (req, res) => {
    try {
      const { orbitdb, ipfs, libp2p } = getNodeState()
      const status = await getHealthStatus({ orbitdb, ipfs, libp2p })
      status.stores = {
        open: listOpenStores(),
        registry: loadStoreList()
      }

      // Incluir métricas del watchdog si existen
      if (watchdog) {
        status.watchdog = {
          active: true,
          interval: process.env.WATCHDOG_INTERVAL || '20000',
          lastCheck: new Date().toISOString()
        }
      }

      return res.status(200).json(status)
    } catch (err) {
      logger.error(`❌ Error en /status: ${err.message}`)
      return res.status(500).json({ error: 'Internal Server Error' })
    }
  })

  /**
   * GET /status/ping → respuesta rápida (para load balancers)
   */
  router.get('/ping', (req, res) => {
    res.status(200).json({ ok: true, timestamp: new Date().toISOString() })
  })

  return router
}
