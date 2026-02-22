import { NextRequest, NextResponse } from 'next/server'
import { verifyAuthenticationResponse } from '@simplewebauthn/server'
import { signIn } from 'next-auth/react'
import { prisma } from '@/lib/prisma'

const rpID = process.env.NODE_ENV === 'production' ? 'hhxr-tb-app.vercel.app' : 'localhost'
const expectedOrigin = process.env.NODE_ENV === 'production' ? 'https://hhxr-tb-app.vercel.app' : 'http://localhost:3000'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const expectedChallenge = request.cookies.get('webauthn-challenge')?.value

    if (!expectedChallenge) {
      return NextResponse.json({ error: 'No challenge found' }, { status: 400 })
    }

    const credentialID = Buffer.from(body.id, 'base64url').toString('base64')
    
    const authenticator = await prisma.authenticator.findUnique({
      where: { credentialID },
      include: { user: true }
    })

    if (!authenticator) {
      return NextResponse.json({ error: 'Authenticator not found' }, { status: 404 })
    }

    const verification = await verifyAuthenticationResponse({
      response: body,
      expectedChallenge,
      expectedOrigin,
      expectedRPID: rpID,
      authenticator: {
        credentialID: Buffer.from(authenticator.credentialID, 'base64'),
        credentialPublicKey: Buffer.from(authenticator.credentialPublicKey, 'base64'),
        counter: authenticator.counter,
        transports: authenticator.transports ? JSON.parse(authenticator.transports) : undefined,
      },
    })

    if (verification.verified) {
      await prisma.authenticator.update({
        where: { credentialID },
        data: { 
          counter: verification.authenticationInfo.newCounter,
          updatedAt: new Date()
        }
      })

      const response = NextResponse.json({ 
        verified: true, 
        user: {
          id: authenticator.user.id,
          email: authenticator.user.email,
          name: authenticator.user.name,
          role: authenticator.user.role
        }
      })
      response.cookies.delete('webauthn-challenge')
      return response
    }

    return NextResponse.json({ verified: false, error: 'Verification failed' }, { status: 400 })
  } catch (error) {
    console.error('WebAuthn authentication verification error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}