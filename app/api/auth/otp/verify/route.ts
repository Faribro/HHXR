import { NextRequest, NextResponse } from 'next/server'
import { signIn } from 'next-auth/react'

export async function POST(request: NextRequest) {
  try {
    const { otp } = await request.json()
    const otpData = request.cookies.get('otp-data')?.value

    if (!otpData) {
      return NextResponse.json({ error: 'OTP session expired' }, { status: 400 })
    }

    const { otp: storedOtp, phone, userId } = JSON.parse(otpData)

    if (otp !== storedOtp) {
      return NextResponse.json({ error: 'Invalid OTP' }, { status: 400 })
    }

    const response = NextResponse.json({ 
      success: true, 
      message: 'OTP verified successfully',
      userId 
    })

    response.cookies.delete('otp-data')
    
    return response

  } catch (error) {
    console.error('OTP verification error:', error)
    return NextResponse.json({ error: 'Failed to verify OTP' }, { status: 500 })
  }
}