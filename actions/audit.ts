"use server";

import { prisma } from "@/lib/prisma";

/**
 * Silently logs system mutations for medical compliance and security auditing.
 */
export async function logAuditAction(
    userId: string,
    action: string,
    entity: string,
    entityId?: string,
    details?: any
) {
    try {
        await prisma.auditLog.create({
            data: {
                userId,
                action,
                entity,
                entityId,
                details: details ? details : null,
            }
        });
    } catch (error) {
        // We do not throw to prevent blocking the main user flow.
        // In a production environment, this should trigger a Datadog/Sentry alert.
        console.error("[CRITICAL AUDIT FAILURE]", error);
    }
}

export async function getSystemAuditLogs(limit = 100) {
    try {
        const logs = await (prisma.auditLog as any).findMany({
            take: limit,
            orderBy: { createdAt: 'desc' },
            include: { user: { select: { name: true, role: true } } }
        });
        return { success: true, data: logs };
    } catch {
        return { success: false, error: "Failed to fetch audit logs." };
    }
}
