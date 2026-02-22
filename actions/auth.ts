'use server'

import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { signupSchema } from '@/lib/validations/auth'

export async function registerUser(data: z.infer<typeof signupSchema>) {
  try {
    const validatedData = signupSchema.parse(data)
    
    const hashedPassword = await bcrypt.hash(validatedData.password, 12)
    
    await prisma.user.create({
      data: {
        name: validatedData.name,
        email: validatedData.email,
        phone: validatedData.phone,
        password: hashedPassword,
        role: validatedData.role as 'PC' | 'ME' | 'PM' | 'SPM',
        isApproved: false,
        image: validatedData.image,
        faceDescriptor: validatedData.faceDescriptor,
      },
    })
    
    return { success: true, message: 'Registration complete. Awaiting SPM approval.' }
  } catch (error: any) {
    if (error.code === 'P2002') {
      const field = error.meta?.target?.[0]
      if (field === 'email') {
        return { success: false, message: 'Email is already registered' }
      }
      if (field === 'phone') {
        return { success: false, message: 'Phone number is already registered' }
      }
    }
    return { success: false, message: 'Registration failed. Please try again.' }
  }
}