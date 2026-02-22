"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";

export async function getPendingUsers() {
    try {
        const users = await prisma.user.findMany({
            where: {
                isApproved: false,
                role: "PC",
            },
            select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                role: true,
                createdAt: true,
            },
            orderBy: {
                createdAt: "desc",
            },
        });
        return { success: true, data: users };
    } catch (error) {
        console.error("Error fetching pending users:", error);
        return { success: false, error: "Failed to fetch pending users" };
    }
}

export async function approveUser(userId: string) {
    try {
        await prisma.user.update({
            where: { id: userId },
            data: { isApproved: true },
        });
        revalidatePath("/dashboard/manager");
        return { success: true };
    } catch (error) {
        console.error("Error approving user:", error);
        return { success: false, error: "Failed to approve user" };
    }
}

export async function generateCSCReport() {
    try {
        const verifiedScreenings = await prisma.screening.findMany({
            where: {
                status: "VERIFIED"
            },
            include: {
                patient: true,
                screenedBy: true
            }
        });

        const reportData = verifiedScreenings.map(s => ({
            "Annexure 1 Client ID": s.patient.inmateId + "-A1",
            "Annexure 2 Client ID": s.patient.inmateId + "-A2",
            "Patient Name": s.patient.name,
            "Age": s.patient.age,
            "Gender": s.patient.gender,
            "Facility": s.patient.facilityLocation,
            "Symptoms": s.symptoms.join(", "),
            "X-Ray Result": s.xrayResult,
            "Sputum Result": s.sputumResult,
            "Screened By": s.screenedBy.name,
            "Screening Date": s.createdAt.toISOString()
        }));

        return { success: true, data: reportData };
    } catch (error) {
        console.error("Error generating CSC report:", error);
        return { success: false, error: "Failed to generate export data." };
    }
}
