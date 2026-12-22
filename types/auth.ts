import type { HhxrRole } from "./hhxr";

export type UserRole = HhxrRole;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  states: string[];
  isApproved: boolean;
}
