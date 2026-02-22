import { prisma } from '@/lib/prisma'

export async function cleanupExpiredOTPs() {
  try {
    const result = await prisma.oTPCode.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: new Date() } },
          { used: true },
          { createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } // 24 hours old
        ]
      }
    })
    
    console.log(`Cleaned up ${result.count} expired OTP codes`)
    return result.count
  } catch (error) {
    console.error('OTP cleanup failed:', error)
    throw error
  }
}

// Auto-cleanup function to be called periodically
export async function scheduleOTPCleanup() {
  setInterval(async () => {
    try {
      await cleanupExpiredOTPs()
    } catch (error) {
      console.error('Scheduled OTP cleanup failed:', error)
    }
  }, 60 * 60 * 1000) // Run every hour
}