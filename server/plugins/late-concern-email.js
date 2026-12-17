import { checkLateConcernEmails } from '../utils/late-concern-email-check.js'

const CHECK_INTERVAL_MS = 60 * 1000

export default defineNitroPlugin((nitroApp) => {
  let checkInProgress = false
  let timer

  const runCheck = async () => {
    if (checkInProgress) return
    checkInProgress = true

    try {
      const sentCount = await checkLateConcernEmails()
      if (sentCount > 0) {
        console.info(`Sent ${sentCount} late-concern email notification(s).`)
      }
    } catch (error) {
      console.error('Late-concern email check failed:', error)
    } finally {
      checkInProgress = false
    }
  }

  // Check on startup, then every minute; concerns cross the 30-minute threshold
  // with at most approximately one minute of scheduler delay.
  void runCheck()
  timer = setInterval(() => void runCheck(), CHECK_INTERVAL_MS)
  timer.unref?.()

  nitroApp.hooks.hook('close', () => {
    clearInterval(timer)
  })
})
