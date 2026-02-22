import { openDB } from "idb";
import type { PatientFormValues } from "@/lib/patientValidation";

const DB_NAME = "HHXREngineSync";
const STORE_NAME = "pending_screenings";
const DB_VERSION = 1;

export async function initDB() {
    return await openDB(DB_NAME, DB_VERSION, {
        upgrade(db) {
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: "id", autoIncrement: true });
            }
        },
    });
}

export async function saveLocally(screeningData: PatientFormValues) {
    const db = await initDB();
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    await store.add({ ...screeningData, offlineCapturedAt: Date.now() });
    await tx.done;
}

export async function getPendingScreenings() {
    const db = await initDB();
    return await db.getAll(STORE_NAME);
}

export async function removeScreening(id: number) {
    const db = await initDB();
    const tx = db.transaction(STORE_NAME, "readwrite");
    await tx.objectStore(STORE_NAME).delete(id);
    await tx.done;
}