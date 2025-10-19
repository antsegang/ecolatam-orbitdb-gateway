import { logger } from '../utils/logger.js'

/**
 * Inicia un watchdog que monitorea el estado de Libp2p y OrbitDB.
 * Si detecta desconexión o caída de peers, intenta reconectar.
 *
 * @param {Object} deps - { getNodeState, reconnectFn, minPeers }
 */
export function startWatchdog({ getNodeState, reconnectFn, minPeers = 0 }) {
  const interval = parseInt(process.env.WATCHDOG_INTERVAL || '20000', 10) // cada 20s
  const requiredPeers = Number.isNaN(Number(minPeers)) ? 0 : Math.max(0, Number(minPeers))
  let reconnecting = false
  let reconnectCount = 0

  if (requiredPeers > 0) {
    logger.info(`🕒 Watchdog iniciado (intervalo ${interval / 1000}s, peers mínimos ${requiredPeers})`)
  } else {
    logger.info(`🕒 Watchdog en modo observación (intervalo ${interval / 1000}s, sin reconexión automática por peers)`)
  }

  const timer = setInterval(async () => {
    try {
      const { libp2p } = getNodeState()
      const peers = libp2p ? await libp2p.getPeers() : []
      const peerCount = peers.length

      if (requiredPeers === 0) {
        logger.debug(`🌐 Peers actuales: ${peerCount} — sin política de reconexión automática`)
        return
      }

      if (peerCount < requiredPeers && !reconnecting) {
        reconnecting = true
        reconnectCount++
        logger.warn(`⚠️  Peers (${peerCount}) por debajo de mínimo (${requiredPeers}) — intento de reconexión #${reconnectCount}`)

        try {
          await reconnectFn()
          reconnecting = false
          logger.info('🔄 Reconexión exitosa, OrbitDB restaurado')
        } catch (reErr) {
          logger.error(`❌ Error al reconectar OrbitDB: ${reErr.message}`)
          reconnecting = false
        }
      } else if (peerCount >= requiredPeers) {
        logger.debug(`🌐 Peers activos: ${peerCount}`)
      }
    } catch (err) {
      logger.error(`❌ Error en Watchdog: ${err.message}`)
    }
  }, interval)

  return {
    stop: () => {
      clearInterval(timer)
      logger.info('🛑 Watchdog detenido')
    }
  }
}
