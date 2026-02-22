import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { phone } = body

    if (!phone || !/^[0-9]{10}$/.test(phone)) {
      return NextResponse.json({ error: 'Valid 10-digit phone number required' }, { status: 400 })
    }

    const user = await prisma.user.findUnique({
      where: { phone }
    })

    if (!user) {
      return NextResponse.json({ error: 'No account found with this phone number' }, { status: 404 })
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString()
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000) // 5 minutes
    
    // Store OTP in database
    await prisma.oTPCode.create({
      data: {
        identifier: phone,
        code: otp,
        userId: user.id,
        expiresAt
      }
    })

    console.log(`OTP for ${phone}: ${otp}`)

    return NextResponse.json({ 
      success: true, 
      message: 'OTP sent successfully',
      ...(process.env.NODE_ENV === 'development' && { otp })
    })

  } catch (error) {
    console.error('OTP generation error:', error)
    return NextResponse.json({ 
      error: 'Failed to generate OTP',
      details: error instanceof Error ? error.message : 'Unknown error'
    }, { status: 500 })
  }
}