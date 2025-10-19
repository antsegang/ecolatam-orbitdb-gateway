import fs from 'fs'
import path from 'path'
import { logger } from '../utils/logger.js'

const AUDIT_DIR = './logs/audit'
const AUDIT_FILE = path.join(AUDIT_DIR, 'audit.log')

/**
 * Registra una acción o evento de auditoría.
 * @param {string} action - Nombre de la acción (p.ej. 'STORE_PUT', 'STORE_DELETE')
 * @param {string} description - Descripción detallada del evento
 * @param {object} [metadata] - Información adicional opcional (usuario, IP, CID, etc.)
 */
export function auditLog(action, description, metadata = {}) {
  try {
    fs.mkdirSync(AUDIT_DIR, { recursive: true })

    const entry = {
      timestamp: new Date().toISOString(),
      action,
      description,
      metadata
    }

    const line = JSON.stringify(entry) + '\n'
    fs.appendFileSync(AUDIT_FILE, line)

    // También enviamos al logger principal
    logger.info(`🪶 AUDIT → ${action}: ${description}`)
  } catch (err) {
    logger.error(`❌ Error al registrar auditoría: ${err.message}`)
  }
}

/**
 * Lee las últimas N entradas del log de auditoría.
 */
export function getAuditEntries(limit = 50) {
  try {
    if (!fs.existsSync(AUDIT_FILE)) return []
    const lines = fs.readFileSync(AUDIT_FILE, 'utf-8').trim().split('\n')
    const entries = lines.map((l) => JSON.parse(l))
    return entries.slice(-limit)
  } catch (err) {
    logger.error(`❌ Error al leer el log de auditoría: ${err.message}`)
    return []
  }
}
