import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions, canAccessState, canWriteFollowUp } from "@/lib/auth";
import { updateFollowUpRow } from "@/lib/sheetsEngine";

const followUpSchema = z.object({
  stateCode: z.string().min(2).max(4),
  inmateId: z.string().min(1).max(120),
  spmSheetRowIndex: z.number().int().min(0),
  spmTabName: z.string().optional(),
  referralStatus: z.string().optional(),
  referralFacility: z.string().optional(),
  referralDate: z.string().optional(),
  testMethod: z.string().optional(),
  testResult: z.string().optional(),
  tbDiagnosed: z.string().optional(),
  tbType: z.string().optional(),
  diagnosisDate: z.string().optional(),
  hivStatus: z.string().optional(),
  labNumber: z.string().optional(),
  tbTreatmentStatus: z.string().optional(),
  tbTreatmentDate: z.string().optional(),
  treatmentCompletionDate: z.string().optional(),
  registrationDate: z.string().optional(),
  tbTreatmentFacility: z.string().optional(),
  tbRegimen: z.string().optional(),
  weightBand: z.string().optional(),
  dotsProvider: z.string().optional(),
  nikshayId: z.string().optional(),
  artStatus: z.string().optional(),
  artNumber: z.string().optional(),
  artDate: z.string().optional(),
  artFacility: z.string().optional(),
  artRegimen: z.string().optional(),
  remarks: z.string().optional(),
  clinicalNotes: z.string().optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    if (!canWriteFollowUp(session.user.role)) {
      return NextResponse.json(
        { error: "Only SPM and M&E officers can write back follow-up updates." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const parsed = followUpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid follow-up payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (!canAccessState(session.user.role, session.user.states, parsed.data.stateCode)) {
      return NextResponse.json(
        { error: `Access denied for state '${parsed.data.stateCode}'.` },
        { status: 403 }
      );
    }

    const result = await updateFollowUpRow(
      parsed.data,
      session.user.email || session.user.name || "spm-user"
    );

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to write back to Google Sheets" },
      { status: 500 }
    );
  }
}
