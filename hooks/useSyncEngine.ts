"use client";

import { useState, useEffect, useCallback } from "react";
import { getPendingScreenings, removeScreening } from "@/lib/db/indexedDB";
import { registerPatient } from "@/actions/intake";

export function useSyncEngine(userId?: string) {
    const [isOnline, setIsOnline] = useState(true);
    const [pendingCount, setPendingCount] = useState(0);
    const [isSyncing, setIsSyncing] = useState(false);

    const updatePendingCount = useCallback(async () => {
        try {
            const pending = await getPendingScreenings();
            setPendingCount(pending.length);
        } catch (e) {
            console.error("Failed to read pending count", e);
        }
    }, []);

    const triggerSync = useCallback(async () => {
        if (!isOnline || !userId || isSyncing) return;
        setIsSyncing(true);

        try {
            const pendingRecords = await getPendingScreenings();
            const syncedIds = new Set<number>();

            for (const record of pendingRecords) {
                const { id, offlineCapturedAt, ...payload } = record;

                if (syncedIds.has(id)) continue;

                try {
                    const res = await registerPatient(payload, userId);
                    if (res.success) {
                        await removeScreening(id);
                        syncedIds.add(id);
                    } else if (res.error?.includes("Duplicate")) {
                        console.warn(`Duplicate detected for record ${id}, removing from queue`);
                        await removeScreening(id);
                        syncedIds.add(id);
                    }
                } catch (postError) {
                    console.error(`Failed to sync record ${id}, holding in queue.`, postError);
                    if (!navigator.onLine) break;
                }
            }
        } finally {
            await updatePendingCount();
            setIsSyncing(false);
        }
    }, [isOnline, userId, isSyncing, updatePendingCount]);

    useEffect(() => {
        setIsOnline(typeof window !== "undefined" ? navigator.onLine : true);
        updatePendingCount();

        const handleOnline = () => {
            setIsOnline(true);
            triggerSync();
        };

        const handleOffline = () => setIsOnline(false);

        window.addEventListener("online", handleOnline);
        window.addEventListener("offline", handleOffline);

        return () => {
            window.removeEventListener("online", handleOnline);
            window.removeEventListener("offline", handleOffline);
        };
    }, [triggerSync, updatePendingCount]);

    return { isOnline, pendingCount, isSyncing, updatePendingCount, triggerSync };
}