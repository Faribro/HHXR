import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { generatePatientId } from "@/lib/idGenerator"

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const data = await req.json()

    const uniqueId = await generatePatientId(
      data.state,
      data.district,
      data.facilityName
    )

    const patient = await prisma.patient.create({
      data: {
        uniqueId,
        staffName: data.staffName,
        submittedOn: new Date(),
        state: data.state,
        district: data.district,
        facilityName: data.facilityName,
        facilityType: data.facilityType,
        screeningDate: data.screeningDate ? new Date(data.screeningDate) : null,
        inmateName: data.inmateName,
        inmateType: data.inmateType,
        fatherHusbandName: data.fatherHusbandName || null,
        dateOfBirth: data.dateOfBirth ? new Date(data.dateOfBirth) : null,
        age: data.age || null,
        sex: data.sex,
        contactNumber: data.contactNumber || null,
        address: data.address || null,
        chestXrayResult: data.chestXrayResult || null,
        symptoms: data.symptoms?.join(", ") || null,
        pastTBHistory: data.pastTBHistory || false,
        referralDate: data.referralDate ? new Date(data.referralDate) : null,
        referredFacility: data.referredFacility || null,
        tbDiagnosed: data.tbDiagnosed || false,
        diagnosisDate: data.diagnosisDate ? new Date(data.diagnosisDate) : null,
        tbType: data.tbType || null,
        attStartDate: data.attStartDate ? new Date(data.attStartDate) : null,
        treatmentCompletionDate: data.treatmentCompletionDate ? new Date(data.treatmentCompletionDate) : null,
        hivStatus: data.hivStatus || "UNKNOWN",
        artStatus: data.artStatus || null,
        artNumber: data.artNumber || null,
        nikshayAbhaId: data.nikshayAbhaId || null,
        registrationDate: data.registrationDate ? new Date(data.registrationDate) : null,
        remarks: data.remarks || null,
        createdBy: session.user.id,
      },
    })

    return NextResponse.json({
      success: true,
      uniqueId: patient.uniqueId,
      id: patient.id,
    })
  } catch (error: any) {
    console.error("Patient registration error:", error)
    return NextResponse.json(
      { error: "Failed to register patient", details: error.message },
      { status: 500 }
    )
  }
}
