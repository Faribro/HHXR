import { z } from "zod";

export const UserRoleEnum = z.enum(["PC", "ME", "PM", "SPM", "SUPER_ADMIN"]);
export const TestResultEnum = z.enum(["PENDING", "NORMAL", "ABNORMAL"]);

export const signupSchema = z.object({
    name: z.string().min(2, "Name must be at least 2 characters."),
    email: z.string().email("Invalid email address."),
    phone: z.string().regex(/^[0-9]{10}$/, "Phone number must be exactly 10 digits."),
    password: z.string().min(8, "Password must be at least 8 characters."),
    confirmPassword: z.string(),
    role: UserRoleEnum,
}).refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
});

export type SignupInput = z.infer<typeof signupSchema>;

export const patientIntakeSchema = z.object({
    inmateId: z.string().min(3, "Inmate ID requires at least 3 characters."),
    name: z.string().min(2, "Name must be at least 2 characters."),
    age: z.coerce.number().min(1, "Valid age is required."),
    gender: z.string().min(1, "Gender is required."),
    facilityLocation: z.string().min(2, "Facility location is required."),
    biometricHash: z.string().optional().nullable(),
    symptoms: z.array(z.string()).default([]),
});

export type PatientIntakeSchema = z.infer<typeof patientIntakeSchema>;
