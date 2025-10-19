import jwt from 'jsonwebtoken'
import dotenv from 'dotenv'
import { logger } from '../utils/logger.js'

dotenv.config()

const INTERNAL_API_KEY = process.env.INTERNAL_API_KEY
const JWT_SECRET = process.env.JWT_SECRET
const JWT_TTL = parseInt(process.env.JWT_TTL_SECONDS || '86400', 10)

/**
 * Middleware de autenticación híbrido.
 * Permite acceso mediante API Key o JWT válido.
 */
export function authMiddleware(req, res, next) {
  try {
    const authHeader = req.headers['authorization']
    const apiKeyHeader = req.headers['x-api-key']

    // 1️⃣ Validar API Key (modo interno)
    if (INTERNAL_API_KEY && apiKeyHeader === INTERNAL_API_KEY) {
      logger.debug('🔑 Acceso autorizado mediante API Key interna')
      return next()
    }

    // 2️⃣ Validar JWT (modo público)
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1]
      const decoded = jwt.verify(token, JWT_SECRET)
      req.user = decoded
      logger.debug(`🧠 Usuario autenticado: ${decoded.sub || decoded.id}`)
      return next()
    }

    return res.status(401).json({ error: 'Unauthorized' })
  } catch (err) {
    logger.warn(`⚠️  Fallo de autenticación: ${err.message}`)
    return res.status(403).json({ error: 'Forbidden' })
  }
}

/**
 * Genera un nuevo JWT para un usuario o servicio.
 * @param {object} payload - Información del usuario o entidad
 */
export function generateToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_TTL })
}
