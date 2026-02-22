'use server'

import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { signupSchema } from '@/lib/validations/auth'
import { AuthResponse, createAuthError, AUTH_ERRORS } from '@/types/auth'

export async function registerUser(data: z.infer<typeof signupSchema>): Promise<AuthResponse> {
  try {
    const validatedData = signupSchema.parse(data)
    
    // Check for existing email
    const existingEmail = await prisma.user.findUnique({
      where: { email: validatedData.email }
    })
    
    if (existingEmail) {
      return {
        success: false,
        error: createAuthError('DUPLICATE_EMAIL', AUTH_ERRORS.DUPLICATE_EMAIL, 'email')
      }
    }
    
    // Check for existing phone
    const existingPhone = await prisma.user.findUnique({
      where: { phone: validatedData.phone }
    })
    
    if (existingPhone) {
      return {
        success: false,
        error: createAuthError('DUPLICATE_PHONE', AUTH_ERRORS.DUPLICATE_PHONE, 'phone')
      }
    }
    
    const hashedPassword = await bcrypt.hash(validatedData.password, 12)
    
    const user = await prisma.user.create({
      data: {
        name: validatedData.name,
        email: validatedData.email,
        phone: validatedData.phone,
        password: hashedPassword,
        role: validatedData.role as 'PC' | 'ME' | 'PM' | 'SPM' | 'SUPER_ADMIN',
        isApproved: false,
        image: validatedData.image,
        faceDescriptor: validatedData.faceDescriptor,
      },
    })
    
    return { 
      success: true, 
      data: { 
        message: 'Registration complete. Awaiting SPM approval.',
        userId: user.id 
      }
    }
  } catch (error: any) {
    console.error('Registration error:', error)
    
    if (error instanceof z.ZodError) {
      return {
        success: false,
        error: createAuthError('VALIDATION_ERROR', error.errors[0]?.message || AUTH_ERRORS.VALIDATION_ERROR)
      }
    }
    
    return {
      success: false,
      error: createAuthError('SERVER_ERROR', AUTH_ERRORS.SERVER_ERROR)
    }
  }
}