import NextAuth from "next-auth";
import type { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";

export const dynamic = "force-dynamic";

const handler = NextAuth(authOptions);

function applyNoStoreHeaders(res: Response): Response {
  try {
    res.headers.set("Cache-Control", "private, no-store");
    res.headers.set("X-Content-Type-Options", "nosniff");
    return res;
  } catch {
    const headers = new Headers(res.headers);
    headers.set("Cache-Control", "private, no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  }
}

export async function GET(req: NextRequest, ctx: unknown) {
  const res = await (handler as unknown as (r: NextRequest, c: unknown) => Promise<Response>)(req, ctx);
  return applyNoStoreHeaders(res);
}

export async function POST(req: NextRequest, ctx: unknown) {
  const res = await (handler as unknown as (r: NextRequest, c: unknown) => Promise<Response>)(req, ctx);
  return applyNoStoreHeaders(res);
}
