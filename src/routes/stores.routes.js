import express from 'express'
import { authMiddleware } from '../middleware/auth.js'
import {
  openStore,
  getStore,
  listOpenStores,
  loadStoreList,
  bootstrapStores
} from '../services/stores.js'
import { auditLog } from '../services/audit.js'
import { logger } from '../utils/logger.js'

export function createStoresRouter(getOrbitDB) {
  const router = express.Router()

  router.get('/', async (_req, res) => {
    const open = listOpenStores()
    const registry = loadStoreList()
    return res.status(200).json({ openStores: open, registry })
  })

  router.post('/bootstrap', authMiddleware, async (_req, res) => {
    try {
      const orbitdb = getOrbitDB()
      if (!orbitdb) {
        return res.status(503).json({ error: 'OrbitDB no está disponible' })
      }
      await bootstrapStores(orbitdb)
      return res.status(200).json({ ok: true, openStores: listOpenStores() })
    } catch (err) {
      logger.error(`❌ Error al bootstraper stores: ${err.message}`)
      return res.status(500).json({ error: err.message })
    }
  })

  router.get('/:name', async (req, res) => {
    try {
      const { name } = req.params
      const store = getStore(name)
      if (!store) return res.status(404).json({ error: 'Store not found or not open' })

      const entries = await store.all()
      return res.status(200).json({ name, entries })
    } catch (err) {
      logger.error(`❌ Error al obtener store: ${err.message}`)
      return res.status(500).json({ error: err.message })
    }
  })

  router.post('/:name/open', authMiddleware, async (req, res) => {
    try {
      const { name } = req.params
      const { type = 'keyvalue', options = {} } = req.body
      const orbitdb = getOrbitDB()
      if (!orbitdb) {
        return res.status(503).json({ error: 'OrbitDB no está disponible' })
      }
      const actor = req.user?.id || req.user?.sub || req.auth?.id || req.auth?.sub || req.auth?.subject
      const store = await openStore(orbitdb, name, type, options, { source: 'api', actor })
      auditLog('STORE_OPEN', `Store abierto: ${name}`, { type })
      return res.status(200).json({
        name,
        type,
        address: store.address.toString(),
        open: true,
        metadata: store.gatewayInfo
      })
    } catch (err) {
      logger.error(`❌ Error al abrir store: ${err.message}`)
      return res.status(500).json({ error: err.message })
    }
  })

  router.post('/:name/put', authMiddleware, async (req, res) => {
    try {
      const { name } = req.params
      const { key, value } = req.body
      const store = getStore(name)
      if (!store) return res.status(404).json({ error: 'Store not found or not open' })

      await store.put(key, value)
      auditLog('STORE_PUT', `Dato agregado en ${name}`, { key })
      return res.status(200).json({ success: true, key, value })
    } catch (err) {
      logger.error(`❌ Error al guardar dato en store: ${err.message}`)
      return res.status(500).json({ error: err.message })
    }
  })

  router.get('/:name/get/:key', async (req, res) => {
    try {
      const { name, key } = req.params
      const store = getStore(name)
      if (!store) return res.status(404).json({ error: 'Store not found or not open' })

      const value = await store.get(key)
      return res.status(200).json({ key, value })
    } catch (err) {
      logger.error(`❌ Error en GET store key: ${err.message}`)
      return res.status(500).json({ error: err.message })
    }
  })

  router.post('/:name/add', authMiddleware, async (req, res) => {
    try {
      const { name } = req.params
      const { entry } = req.body
      const store = getStore(name)
      if (!store) return res.status(404).json({ error: 'Feed not found or not open' })

      const hash = await store.add(entry)
      auditLog('FEED_ADD', `Entrada agregada a feed ${name}`, { hash })
      return res.status(200).json({ success: true, hash })
    } catch (err) {
      logger.error(`❌ Error al agregar entrada a feed: ${err.message}`)
      return res.status(500).json({ error: err.message })
    }
  })

  router.get('/:name/all', async (req, res) => {
    try {
      const { name } = req.params
      const store = getStore(name)
      if (!store) return res.status(404).json({ error: 'Feed not found or not open' })

      const entries = []
      for await (const e of store.iterator({ limit: -1 })) {
        entries.push(e)
      }
      return res.status(200).json({ name, count: entries.length, entries })
    } catch (err) {
      logger.error(`❌ Error al listar feed: ${err.message}`)
      return res.status(500).json({ error: err.message })
    }
  })

  return router
}
