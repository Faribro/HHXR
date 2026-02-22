import { NextRequest, NextResponse } from 'next/server'
import { generateAuthenticationOptions } from '@simplewebauthn/server'
import { prisma } from '@/lib/prisma'

const rpID = process.env.NODE_ENV === 'production' ? 'hhxr-tb-app.vercel.app' : 'localhost'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { email } = body

    let allowCredentials = undefined

    if (email) {
      const user = await prisma.user.findUnique({
        where: { email },
        include: { authenticators: true }
      })

      if (user && user.authenticators.length > 0) {
        allowCredentials = user.authenticators.map(auth => ({
          id: auth.credentialID,
          type: 'public-key' as const,
          transports: auth.transports ? JSON.parse(auth.transports) : undefined,
        }))
      }
    }

    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials,
      userVerification: 'preferred',
    })

    const response = NextResponse.json(options)
    response.cookies.set('webauthn-challenge', options.challenge, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 300,
    })

    return response
  } catch (error) {
    console.error('WebAuthn authentication options error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}