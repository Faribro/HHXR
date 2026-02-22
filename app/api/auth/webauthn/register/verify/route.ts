import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { verifyRegistrationResponse } from '@simplewebauthn/server'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

const rpID = process.env.NODE_ENV === 'production' ? 'hhxr-tb-app.vercel.app' : 'localhost'
const expectedOrigin = process.env.NODE_ENV === 'production' ? 'https://hhxr-tb-app.vercel.app' : 'http://localhost:3000'

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const expectedChallenge = request.cookies.get('webauthn-challenge')?.value

    if (!expectedChallenge) {
      return NextResponse.json({ error: 'No challenge found' }, { status: 400 })
    }

    const verification = await verifyRegistrationResponse({
      response: body,
      expectedChallenge,
      expectedOrigin,
      expectedRPID: rpID,
    })

    if (verification.verified && verification.registrationInfo) {
      const { credentialID, credentialPublicKey, counter } = verification.registrationInfo

      await prisma.authenticator.create({
        data: {
          credentialID: Buffer.from(credentialID).toString('base64'),
          userId: session.user.id,
          providerAccountId: session.user.id,
          credentialPublicKey: Buffer.from(credentialPublicKey).toString('base64'),
          counter,
          credentialDeviceType: 'singleDevice',
          credentialBackedUp: false,
          transports: body.response.transports ? JSON.stringify(body.response.transports) : null,
        },
      })

      const response = NextResponse.json({ verified: true })
      response.cookies.delete('webauthn-challenge')
      return response
    }

    return NextResponse.json({ verified: false, error: 'Verification failed' }, { status: 400 })
  } catch (error) {
    console.error('WebAuthn registration verification error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}