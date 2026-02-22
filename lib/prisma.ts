import { PrismaClient } from '@prisma/client'
import { withAccelerate } from '@prisma/extension-accelerate'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

function createPrismaClient() {
  // Development warning for missing DATABASE_URL
  if (process.env.NODE_ENV === 'development' && !process.env.DATABASE_URL) {
    console.warn('⚠️  [PRISMA] DATABASE_URL not configured - check .env file')
  }
  
  const client = new PrismaClient()
  
  // Use Accelerate for production (prisma:// URLs)
  if (process.env.DATABASE_URL?.startsWith('prisma://')) {
    console.log('🚀 [PRISMA] Using Accelerate connection pooling')
    return client.$extends(withAccelerate())
  }
  
  // Standard client for local development
  if (process.env.NODE_ENV === 'development') {
    console.log('🔧 [PRISMA] Using direct PostgreSQL connection')
  }
  return client
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
