import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const data = await req.json()

    const patient = await prisma.user.create({
      data: {
        name: data.inmateName,
        email: `patient_${Date.now()}@temp.local`,
        phone: `temp${Date.now()}`,
        password: "temp",
        role: "PC",
      },
    })

    return NextResponse.json({ success: true, id: patient.id })
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
