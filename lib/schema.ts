import { z } from 'zod'

// ─────────────────────────────────────────────────────────────────────────────
// CANONICAL USER SCHEMA  (shared between frontend & backend)
// Required fields: name · email · phone (10-digit) · password · confirmPassword · role
// Roles: PC | ME | PM | SPM  (Technician excluded — handled by external app)
// ─────────────────────────────────────────────────────────────────────────────

export const UserRole = z.enum(['PC', 'ME', 'PM', 'SPM'])
export type UserRole = z.infer<typeof UserRole>

export const coreSignupSchema = z.object({
    name: z.string().min(2, 'Name must be at least 2 characters'),
    email: z.string().email('Invalid email address'),
    phone: z.string().regex(/^[0-9]{10}$/, 'Phone must be exactly 10 digits'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirmPassword: z.string().min(8, 'Please confirm your password'),
    role: UserRole,
}).refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ['confirmPassword'],
})

export type CoreSignupData = z.infer<typeof coreSignupSchema>

// ─────────────────────────────────────────────────────────────────────────────
// LOGIN SCHEMA  (identifier = email OR 10-digit phone — no role field)
// ─────────────────────────────────────────────────────────────────────────────

export const loginSchema = z.object({
    identifier: z.string().min(1, 'Email or phone number is required'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
})

export type LoginData = z.infer<typeof loginSchema>
