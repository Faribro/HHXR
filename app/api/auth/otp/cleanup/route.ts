import { NextResponse } from 'next/server'
import { cleanupExpiredOTPs } from '@/lib/otpCleanup'

export async function POST() {
  try {
    const cleanedCount = await cleanupExpiredOTPs()
    
    return NextResponse.json({
      success: true,
      message: `Cleaned up ${cleanedCount} expired OTP codes`,
      count: cleanedCount
    })
  } catch (error) {
    console.error('OTP cleanup API error:', error)
    
    return NextResponse.json({
      success: false,
      error: 'Failed to cleanup expired OTPs'
    }, { status: 500 })
  }
}

export async function GET() {
  return NextResponse.json({
    service: 'OTP Cleanup',
    status: 'active',
    timestamp: new Date().toISOString()
  })
}