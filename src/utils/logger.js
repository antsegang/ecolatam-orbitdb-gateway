import winston from 'winston'
import path from 'path'
import dotenv from 'dotenv'

dotenv.config()

// Directorio y nivel de logs desde .env
const logLevel = process.env.LOG_LEVEL || 'info'
const logFile = process.env.LOG_FILE || './logs/gateway.log'

// Formato personalizado de logs
const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.printf(({ timestamp, level, message }) => {
    return `[${timestamp}] ${level.toUpperCase()}: ${message}`
  })
)

// Creamos logger con dos salidas: consola + archivo
export const logger = winston.createLogger({
  level: logLevel,
  format: logFormat,
  transports: [
    new winston.transports.Console({
      handleExceptions: true,
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    }),
    new winston.transports.File({
      filename: path.resolve(logFile),
      handleExceptions: true,
      maxsize: 10 * 1024 * 1024, // 10 MB
      maxFiles: 5
    })
  ],
  exitOnError: false
})

// Helper rápido para registrar errores no atrapados
process.on('unhandledRejection', (reason) => {
  logger.error(`Unhandled Rejection: ${reason}`)
})

process.on('uncaughtException', (error) => {
  logger.error(`Uncaught Exception: ${error}`)
})
