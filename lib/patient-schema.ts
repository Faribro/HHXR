import { z } from "zod";

export const patientSchema = z.object({
    firstName: z.string().min(2),
    lastName: z.string().min(2),
    inmateId: z.string().min(4),
    dateOfBirth: z.string(),
    highRisk: z.boolean().default(false),
});

export type PatientSchema = z.infer<typeof patientSchema>;
