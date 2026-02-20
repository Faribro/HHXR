import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions)
    
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { latitude, longitude } = await req.json()

    if (!latitude || !longitude) {
      return NextResponse.json({ error: "Missing coordinates" }, { status: 400 })
    }

    const locationLog = await prisma.locationLog.create({
      data: {
        userId: session.user.id,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
      }
    })

    return NextResponse.json({
      success: true,
      data: locationLog
    })
  } catch (error) {
    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : "Failed to sync location"
    }, { status: 500 })
  }
}
