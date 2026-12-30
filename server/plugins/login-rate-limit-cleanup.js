import { purgeOldLoginRateLimits } from '../utils/login-rate-limit.js'

const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000

export default defineNitroPlugin((nitroApp) => {
  let cleanupInProgress = false
  let timer

  const runCleanup = async () => {
    if (cleanupInProgress) return
    cleanupInProgress = true

    try {
      const deletedCount = await purgeOldLoginRateLimits()
      if (deletedCount > 0) {
        console.info(`Purged ${deletedCount} expired login rate-limit record(s).`)
      }
    } catch (error) {
      console.error('Login rate-limit cleanup failed:', error)
    } finally {
      cleanupInProgress = false
    }
  }

  void runCleanup()
  timer = setInterval(() => void runCleanup(), CLEANUP_INTERVAL_MS)
  timer.unref?.()

  nitroApp.hooks.hook('close', () => clearInterval(timer))
})
