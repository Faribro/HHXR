"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";

export async function getPendingScreenings() {
    try {
        const screenings = await prisma.screening.findMany({
            where: {
                status: "PENDING_VERIFICATION"
            },
            include: {
                patient: true,
                screenedBy: true
            },
            orderBy: {
                createdAt: "desc"
            }
        });
        return { success: true, data: screenings };
    } catch (error) {
        console.error("Error fetching pending verification records:", error);
        return { success: false, error: "Failed to fetch records." };
    }
}

export async function verifyScreening(screeningId: string, status: 'VERIFIED' | 'FLAGGED', notes?: string) {
    try {
        await prisma.screening.update({
            where: { id: screeningId },
            data: {
                status,
                ...(notes && { notes })
            }
        });
        revalidatePath("/dashboard/monitoring");
        return { success: true, message: `Screening successfully marked as ${status}.` };
    } catch (error) {
        console.error("Error verifying screening:", error);
        return { success: false, error: "Failed to update validation status." };
    }
}
