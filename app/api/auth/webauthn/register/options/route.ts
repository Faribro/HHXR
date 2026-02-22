import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { generateRegistrationOptions } from '@simplewebauthn/server'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

const rpName = 'Alliance India TB Engine'
const rpID = process.env.NODE_ENV === 'production' ? 'hhxr-tb-app.vercel.app' : 'localhost'

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      include: { authenticators: true }
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const userAuthenticators = user.authenticators.map(auth => ({
      credentialID: auth.credentialID,
      credentialPublicKey: Buffer.from(auth.credentialPublicKey, 'base64'),
      counter: auth.counter,
      transports: auth.transports ? JSON.parse(auth.transports) : undefined,
    }))

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userID: user.id,
      userName: user.email,
      userDisplayName: user.name,
      attestationType: 'none',
      excludeCredentials: userAuthenticators.map(auth => ({
        id: auth.credentialID,
        type: 'public-key',
        transports: auth.transports,
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'preferred',
        authenticatorAttachment: 'platform',
      },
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
    console.error('WebAuthn registration options error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}