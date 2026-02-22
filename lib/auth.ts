import { NextAuthOptions } from "next-auth"
import CredentialsProvider from "next-auth/providers/credentials"
import { prisma } from "@/lib/prisma"
import { compare } from "bcryptjs"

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
        // Biometric path
        if (credentials?.isBiometric === "true" && credentials?.userId) {
          const user = await prisma.user.findUnique({
            where: { id: credentials.userId }
          })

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

        // Find user by email or phone
        const user = await prisma.user.findUnique({
          where: isEmail
            ? { email: credentials.identifier }
            : { phone: credentials.identifier }
        })

        if (!user) {
          return null
        }

        const isValid = await compare(credentials.password, user.password)
        if (!isValid) {
          return null
        }

        if (!user.isApproved) {
          // Throw a structured code — login page will surface a readable message
          throw new Error("ACCOUNT_PENDING")
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          isApproved: user.isApproved,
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
  trustHost: true,
  useSecureCookies: process.env.NODE_ENV === "production",
}
