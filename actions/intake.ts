"use server";

import { prisma } from "@/lib/prisma";
import { patientFormSchema } from "@/lib/patientValidation";
import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import type { PatientFormValues } from "@/lib/patientValidation";

export type ActionResponse<T = any> = {
    success: boolean;
    message?: string;
    data?: T;
    error?: string;
};

export async function registerPatient(
    data: PatientFormValues,
    pcUserId: string
): Promise<ActionResponse> {
    const session = await getServerSession(authOptions);
    if (!session?.user || session.user.role !== "PC" || session.user.id !== pcUserId) {
        return { success: false, error: "Unauthorized: PC access required" };
    }

    try {
        const validatedData = patientFormSchema.parse(data);

        const patient = await prisma.patient.create({
            data: {
                uniqueId: `AI-${validatedData.state.substring(0, 2).toUpperCase()}-${validatedData.district.substring(0, 2).toUpperCase()}-${Date.now()}`,
                staffName: validatedData.staffName,
                submittedOn: new Date(),
                state: validatedData.state,
                district: validatedData.district,
                facilityName: validatedData.facilityName,
                facilityType: validatedData.facilityType,
                screeningDate: validatedData.screeningDate || null,
                inmateName: validatedData.inmateName,
                inmateType: validatedData.inmateType,
                fatherHusbandName: validatedData.fatherHusbandName || null,
                dateOfBirth: validatedData.dateOfBirth || null,
                age: validatedData.age ?? null,
                sex: validatedData.sex,
                contactNumber: validatedData.contactNumber || null,
                address: validatedData.address || null,
                chestXrayResult: validatedData.chestXrayResult || null,
                symptoms: validatedData.symptoms?.join(", ") || null,
                pastTBHistory: validatedData.pastTBHistory,
                referralDate: validatedData.referralDate || null,
                referredFacility: validatedData.referredFacility || null,
                tbDiagnosed: validatedData.tbDiagnosed,
                diagnosisDate: validatedData.diagnosisDate || null,
                tbType: validatedData.tbType || null,
                attStartDate: validatedData.attStartDate || null,
                treatmentCompletionDate: validatedData.treatmentCompletionDate || null,
                hivStatus: validatedData.hivStatus,
                artStatus: validatedData.artStatus || null,
                artNumber: validatedData.artNumber || null,
                nikshayAbhaId: validatedData.nikshayAbhaId || null,
                registrationDate: validatedData.registrationDate || null,
                remarks: validatedData.remarks || null,
                createdBy: pcUserId,
            },
        });

        revalidatePath("/dashboard/pc");

        return {
            success: true,
            message: "Patient registered successfully.",
            data: {
                patientId: patient.id,
                uniqueId: patient.uniqueId
            }
        };

    } catch (error: any) {
        console.error("[INTAKE_ERROR]", error);

        if (error.code === 'P2002') {
            return { success: false, error: "Duplicate record detected. This patient may already exist." };
        }

        return {
            success: false,
            error: error?.message || "Internal server error during patient intake."
        };
    }
}