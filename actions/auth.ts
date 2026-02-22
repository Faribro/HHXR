'use server'

import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { signupSchema } from '@/lib/validations/auth'
import { AuthResponse, createAuthError, AUTH_ERRORS } from '@/types/auth'

async function retryOperation<T>(operation: () => Promise<T>, maxRetries = 3): Promise<T> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await operation()
    } catch (error: any) {
      if (attempt === maxRetries || !['P1001', 'P2024'].includes(error.code)) {
        throw error
      }
      await new Promise(resolve => setTimeout(resolve, 500))
    }
  }
  throw new Error('Max retries exceeded')
}

export async function registerUser(data: z.infer<typeof signupSchema>): Promise<AuthResponse> {
  try {
    const validatedData = signupSchema.parse(data)
    
    // Check for existing email with retry
    const existingEmail = await retryOperation(() => 
      prisma.user.findUnique({ where: { email: validatedData.email } })
    )
    
    if (existingEmail) {
      return {
        success: false,
        error: createAuthError('DUPLICATE_EMAIL', AUTH_ERRORS.DUPLICATE_EMAIL, 'email')
      }
    }
    
    // Check for existing phone with retry
    const existingPhone = await retryOperation(() => 
      prisma.user.findUnique({ where: { phone: validatedData.phone } })
    )
    
    if (existingPhone) {
      return {
        success: false,
        error: createAuthError('DUPLICATE_PHONE', AUTH_ERRORS.DUPLICATE_PHONE, 'phone')
      }
    }
    
    const hashedPassword = await bcrypt.hash(validatedData.password, 12)
    
    const user = await retryOperation(() => 
      prisma.user.create({
        data: {
          name: validatedData.name,
          email: validatedData.email,
          phone: validatedData.phone,
          password: hashedPassword,
          role: validatedData.role as 'PC' | 'ME' | 'PM' | 'SPM' | 'SUPER_ADMIN',
          isApproved: false,
        },
      })
    )
    
    return { 
      success: true, 
      data: { 
        message: 'Registration complete. Awaiting SPM approval.',
        userId: user.id 
      }
    }
  } catch (error: any) {
    console.error('[AUTH_ACTION_ERROR]', {
      code: error.code,
      message: error.message,
      timestamp: new Date().toISOString(),
      email: data.email
    })
    
    // Connection errors - user-friendly message
    if (['P1001', 'P2024'].includes(error.code)) {
      return {
        success: false,
        error: createAuthError('CONNECTION_ERROR', 'System optimizing - Please retry in 10 seconds')
      }
    }
    
    if (error instanceof z.ZodError) {
      return {
        success: false,
        error: createAuthError('VALIDATION_ERROR', error.issues?.[0]?.message || AUTH_ERRORS.VALIDATION_ERROR)
      }
    }
    
    return {
      success: false,
      error: createAuthError('SERVER_ERROR', AUTH_ERRORS.SERVER_ERROR)
    }
  }
}