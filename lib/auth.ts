import { NextAuthOptions } from "next-auth"
import CredentialsProvider from "next-auth/providers/credentials"
import { prisma } from "@/lib/prisma"
import { compare } from "bcryptjs"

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

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        identifier: { label: "Email or Phone", type: "text" },
        password: { label: "Password", type: "password" },
        userId: { label: "User ID", type: "text" },
        isBiometric: { label: "Biometric", type: "text" }
      },
      async authorize(credentials) {
        try {
          // Biometric path
          if (credentials?.isBiometric === "true" && credentials?.userId) {
            const user = await retryOperation(() => 
              prisma.user.findUnique({ where: { id: credentials.userId } })
            )

            if (!user) return null
            if (!user.isApproved) throw new Error("ACCOUNT_PENDING")

            return {
              id: user.id,
              email: user.email,
              name: user.name,
              role: user.role,
              isApproved: user.isApproved,
            }
          }

          // Standard password path
          if (!credentials?.identifier || !credentials?.password) {
            return null
          }

          // Determine if identifier is email or phone
          const isEmail = credentials.identifier.includes('@')
          const isPhone = /^[0-9]{10}$/.test(credentials.identifier)

          if (!isEmail && !isPhone) {
            return null
          }

          // Find user by email or phone with retry
          const user = await retryOperation(() => 
            prisma.user.findUnique({
              where: isEmail
                ? { email: credentials.identifier }
                : { phone: credentials.identifier }
            })
          )

          if (!user) {
            return null
          }

          const isValid = await compare(credentials.password, user.password)
          if (!isValid) {
            return null
          }

          if (!user.isApproved) {
            throw new Error("ACCOUNT_PENDING")
          }

          return {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            isApproved: user.isApproved,
          }
        } catch (error: any) {
          console.error("[AUTH_ERROR]", {
            code: error.code,
            message: error.message,
            timestamp: new Date().toISOString(),
            identifier: credentials?.identifier
          })
          
          // Connection errors - user-friendly message
          if (['P1001', 'P2024'].includes(error.code)) {
            throw new Error("SYSTEM_OPTIMIZING")
          }
          
          throw error
        }
      }
    })
  ],
  callbacks: {
    // NOTE: signIn callback removed — authorize() is the single approval gate.
    // Having both caused a silent redirect loop for unapproved accounts.
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id
        token.role = user.role
        token.isApproved = user.isApproved
      }
      return token
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string
        session.user.role = token.role as string
        session.user.isApproved = token.isApproved as boolean
      }
      return session
    },
  },
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
  },
  secret: process.env.NEXTAUTH_SECRET,
}
