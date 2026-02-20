import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"

export async function GET() {
  try {
    const userCount = await prisma.user.count()
    const locationCount = await prisma.locationLog.count()
    
    return NextResponse.json({
      success: true,
      connection: "Azure PostgreSQL Connected",
      data: {
        users: userCount,
        locationLogs: locationCount,
        timestamp: new Date().toISOString()
      }
    })
  } catch (error) {
    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : "Database connection failed"
    }, { status: 500 })
  }
}
