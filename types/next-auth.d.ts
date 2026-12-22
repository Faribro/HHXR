import type { DefaultSession } from "next-auth";
import type { HhxrRole } from "./hhxr";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: HhxrRole;
      states: string[];
      isApproved: boolean;
    } & DefaultSession["user"];
  }

  interface User {
    id: string;
    role: HhxrRole;
    states: string[];
    isApproved: boolean;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    role?: HhxrRole;
    states?: string[];
    isApproved?: boolean;
  }
}
