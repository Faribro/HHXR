import { z } from 'zod'

// Re-export canonical source-of-truth schema from lib/schema.ts
export { coreSignupSchema, UserRole } from '@/lib/schema'
export type { CoreSignupData, LoginData } from '@/lib/schema'

// ─────────────────────────────────────────────────────────────────────────────
// FULL SIGNUP SCHEMA (wizard-extended)
// Adds locationConsent + optional biometric fields on top of core fields.
// The 4-step signup wizard imports this.
// ─────────────────────────────────────────────────────────────────────────────
export const signupSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Invalid email address'),
  phone: z.string().regex(/^[0-9]{10}$/, 'Phone must be exactly 10 digits'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  confirmPassword: z.string().min(8, 'Please confirm your password'),
  role: z.enum(['PC', 'ME', 'PM', 'SPM']),
  locationConsent: z.boolean().refine((val) => val === true, 'Location tracking consent is required'),
  image: z.string().optional(),
  faceDescriptor: z.any().optional(),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords don't match",
  path: ['confirmPassword'],
})