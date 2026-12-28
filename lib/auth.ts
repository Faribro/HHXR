import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import type { HhxrRole } from "@/types/hhxr";

interface ConfiguredUser {
  id?: string;
  email: string;
  name: string;
  role: HhxrRole;
  states: string[];
  passwordHash?: string;
  password?: string;
  isApproved?: boolean;
}

const VALID_ROLES = new Set<HhxrRole>(["PM", "SPM", "ME"]);

function loadConfiguredUsers(): ConfiguredUser[] {
  const raw = process.env.HHXR_USERS_JSON;
  if (raw && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as ConfiguredUser[];
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (u) => u && u.email && VALID_ROLES.has(u.role)
        );
      }
    } catch {
      console.error("[HHXR_AUTH] Failed to parse HHXR_USERS_JSON");
    }
  }

  // Zero-DB dev fallback (disabled when HHXR_ALLOW_ENV_USERS=false)
  if (process.env.HHXR_ALLOW_ENV_USERS === "false") {
    return [];
  }

  return [
    {
      id: "pm-national",
      email: "pm@allianceindia.org",
      name: "National Program Manager (PM)",
      role: "PM",
      states: ["*"],
      password: process.env.HHXR_DEMO_PASSWORD || "Alliance@2026",
      isApproved: true,
    },
    {
      id: "spm-mp",
      email: "spm.mp@allianceindia.org",
      name: "SPM Madhya Pradesh",
      role: "SPM",
      states: ["MP"],
      password: process.env.HHXR_DEMO_PASSWORD || "Alliance@2026",
      isApproved: true,
    },
    {
      id: "me-mp",
      email: "me.mp@allianceindia.org",
      name: "M&E Officer Madhya Pradesh",
      role: "ME",
      states: ["MP"],
      password: process.env.HHXR_DEMO_PASSWORD || "Alliance@2026",
      isApproved: true,
    },
  ];
}

export function canAccessState(
  role: HhxrRole | undefined,
  states: string[] | undefined,
  targetStateCode: string
): boolean {
  if (!role) return false;
  if (role === "PM") return true;
  if (!states || states.length === 0) return false;
  const upper = targetStateCode.toUpperCase();
  return states.some((s) => s === "*" || s.toUpperCase() === upper);
}

export function canWriteFollowUp(role: HhxrRole | undefined): boolean {
  return role === "SPM" || role === "ME";
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "Alliance India Credentials",
      credentials: {
        identifier: { label: "Email", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email = String(credentials?.identifier || "").trim().toLowerCase();
        const password = String(credentials?.password || "");
        if (!email || !password) return null;

        const users = loadConfiguredUsers();
        const found = users.find((u) => u.email.toLowerCase() === email);
        if (!found) return null;

        let valid = false;
        if (found.passwordHash) {
          valid = await compare(password, found.passwordHash);
        } else if (found.password) {
          valid = password === found.password;
        }
        if (!valid) return null;

        if (found.isApproved === false) {
          throw new Error("ACCOUNT_PENDING");
        }

        return {
          id: found.id || found.email,
          email: found.email,
          name: found.name,
          role: found.role,
          states: Array.isArray(found.states) ? found.states : ["*"],
          isApproved: true,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.states = user.states;
        token.isApproved = user.isApproved;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        const userExt = session.user as typeof session.user & {
          canWriteSheets?: boolean;
          accessTier?: string;
          sheetAAccess?: string;
          sheetBAccess?: string;
          allowedSheetIds?: string[];
          aclFingerprint?: string;
        };
        const tokExt = token as typeof token & {
          canWriteSheets?: boolean;
          accessTier?: string;
          sheetAAccess?: string;
          sheetBAccess?: string;
          allowedSheetIds?: string[];
          aclFingerprint?: string;
        };
        session.user.id = String(token.id || "");
        session.user.role = (token.role || "PM") as HhxrRole;
        session.user.states = Array.isArray(token.states) ? token.states : ["*"];
        session.user.isApproved = Boolean(token.isApproved);
        if (typeof tokExt.canWriteSheets === "boolean") {
          userExt.canWriteSheets = tokExt.canWriteSheets;
        }
        if (typeof tokExt.accessTier === "string") {
          userExt.accessTier = tokExt.accessTier;
        }
        if (typeof tokExt.sheetAAccess === "string") {
          userExt.sheetAAccess = tokExt.sheetAAccess;
        }
        if (typeof tokExt.sheetBAccess === "string") {
          userExt.sheetBAccess = tokExt.sheetBAccess;
        }
        if (Array.isArray(tokExt.allowedSheetIds)) {
          userExt.allowedSheetIds = tokExt.allowedSheetIds;
        }
        if (typeof tokExt.aclFingerprint === "string") {
          userExt.aclFingerprint = tokExt.aclFingerprint;
        }
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
  },
  secret:
    process.env.NEXTAUTH_SECRET ||
    process.env.AUTH_SECRET ||
    (process.env.NODE_ENV === "production"
      ? undefined
      : "dev-only-hhxr-secret-change-in-production"),
};
