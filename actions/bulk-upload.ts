"use server";

import { prisma } from "@/lib/prisma";
import { logAuditAction } from "./audit";

export async function parseAndUploadBulkTBData(csvData: any[], uploaderId: string) {
    if (!csvData || csvData.length === 0) {
        return { success: false, error: "Empty payload detected." };
    }

    let successCount = 0;
    let failCount = 0;

    // Note: For extreme bulk scale (10,000+), consider prisma.createMany instead of individual upserts.
    // Using an iterative map here allows us to handle complex relations (Patient + Screening simultaneously).

    for (const row of csvData) {
        try {
            await prisma.$transaction(async (tx) => {
                // Basic mapping. Assumes CSV has specific headers.
                // e.g., INMATE_ID, NAME, AGE, GENDER, FACILITY, XRAY, SPUTUM

                const inmateId = String(row.INMATE_ID || row.inmateId);
                if (!inmateId || inmateId === "undefined") throw new Error("Missing Inmate ID");

                const patient = await tx.patient.upsert({
                    where: { uniqueId: inmateId },
                    update: {
                        facilityName: row.FACILITY || row.facilityLocation || "UNKNOWN"
                    },
                    create: {
                        uniqueId: inmateId,
                        staffName: "Bulk Upload",
                        inmateName: row.NAME || row.name || "Unknown Patient",
                        age: Number(row.AGE || row.age) || null,
                        sex: row.GENDER || row.gender || "Unknown",
                        facilityName: row.FACILITY || row.facilityLocation || "UNKNOWN",
                        facilityType: "Prison",
                        state: "Unknown",
                        district: "Unknown",
                        inmateType: "Unknown",
                        hivStatus: "UNKNOWN",
                        createdBy: uploaderId
                    }
                });

                // Normalize test results
                const parseResult = (val: string): "PENDING" | "NORMAL" | "ABNORMAL" => {
                    if (!val) return "PENDING";
                    const upper = val.toUpperCase();
                    if (upper.includes("ABNORMAL") || upper.includes("POS")) return "ABNORMAL";
                    if (upper.includes("NORMAL") || upper.includes("NEG")) return "NORMAL";
                    return "PENDING";
                }

                await tx.screening.create({
                    data: {
                        patientId: patient.id,
                        screenedById: uploaderId,
                        symptoms: (row.SYMPTOMS || row.symptoms) ? String(row.SYMPTOMS || row.symptoms).split(",") : [],
                        xrayResult: parseResult(String(row.XRAY || row.xrayResult)),
                        sputumResult: parseResult(String(row.SPUTUM || row.sputumResult)),
                        status: "VERIFIED" // Assume bulk legacy data is already verified by an external doc
                    }
                });
            });
            successCount++;
        } catch (err) {
            console.error("Bulk Upload Row Failed:", err);
            failCount++;
        }
    }

    await logAuditAction(uploaderId, "BULK_UPLOAD", "Patient/Screening", undefined, { successCount, failCount });

    return {
        success: true,
        message: `Data ingestion complete. Processed: ${successCount}. Failures: ${failCount}.`
    };
}
