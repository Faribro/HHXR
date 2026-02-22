import { PrismaClient } from '@prisma/client'
import { withAccelerate } from '@prisma/extension-accelerate'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

function createPrismaClient() {
  const client = new PrismaClient()
  
  // Use Accelerate for production (prisma:// URLs)
  if (process.env.DATABASE_URL?.startsWith('prisma://')) {
    return client.$extends(withAccelerate())
  }
  
  // Standard client for local development
  return client
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
