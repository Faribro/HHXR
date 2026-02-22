import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

export async function POST(request: NextRequest) {
  try {
    const { otp, phone } = await request.json()

    if (!otp || !phone) {
      return NextResponse.json({ error: 'OTP and phone required' }, { status: 400 })
    }

    const otpRecord = await prisma.oTPCode.findFirst({
      where: {
        identifier: phone,
        code: otp,
        used: false,
        expiresAt: { gt: new Date() }
      },
      include: { user: true }
    })

    if (!otpRecord) {
      return NextResponse.json({ error: 'Invalid or expired OTP' }, { status: 400 })
    }

    // Mark OTP as used
    await prisma.oTPCode.update({
      where: { id: otpRecord.id },
      data: { used: true }
    })

    return NextResponse.json({ 
      success: true, 
      message: 'OTP verified successfully',
      userId: otpRecord.userId
    })

  } catch (error) {
    console.error('OTP verification error:', error)
    return NextResponse.json({ error: 'Failed to verify OTP' }, { status: 500 })
  }
}