"use server";

import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export async function getOperationalMetrics() {
    const session = await getServerSession(authOptions);
    if (!session?.user || !['PM', 'SPM', 'SUPER_ADMIN'].includes(session.user.role)) {
        return { success: false, error: "Unauthorized: PM access required" };
    }

    try {
        const [totalScreenings, highRiskInmates, activeFacilities, trajectory] = await Promise.all([
            prisma.screening.count(),
            prisma.screening.count({
                where: {
                    OR: [
                        { xrayResult: "ABNORMAL" },
                        { sputumResult: "ABNORMAL" }
                    ]
                }
            }),
            prisma.patient.groupBy({
                by: ['facilityLocation'],
                _count: true
            }),
            prisma.screening.groupBy({
                by: ['createdAt'],
                _count: true,
                orderBy: { createdAt: 'desc' },
                take: 7
            })
        ]);

        const trajectoryData = trajectory.map(t => ({
            date: t.createdAt.toISOString().split('T')[0],
            count: t._count
        }));

        return {
            success: true,
            data: {
                totalScreenings,
                highRiskInmates,
                activeFacilities: activeFacilities.length,
                trajectory: trajectoryData
            }
        };
    } catch (error) {
        console.error("Error fetching operational metrics:", error);
        return { success: false, error: "Failed to fetch metrics." };
    }
}