import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";
import { sanitizeRelativeRedirectPath } from "./lib/auth/redirects";

const API_SECURITY_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

export default withAuth(
  function middleware(req) {
    const { pathname } = req.nextUrl;
    const token = req.nextauth.token;

    // Redirect legacy removed PC routes cleanly to login
    if (pathname.startsWith("/dashboard/pc")) {
      return NextResponse.redirect(new URL("/login", req.url));
    }

    // Redirect authenticated users from root or login to their role landing
    if ((pathname === "/" || pathname === "/login") && token?.role) {
      if (token.role === "PM") {
        return NextResponse.redirect(new URL("/dashboard/pm", req.url));
      }
      const firstState = Array.isArray(token.states) && token.states[0] && token.states[0] !== "*"
        ? token.states[0].toUpperCase()
        : "MP";
      return NextResponse.redirect(new URL(`/dashboard/${firstState}`, req.url));
    }

    // Defense-in-depth PM-only guard for /vision pages
    if (pathname === "/vision" || pathname.startsWith("/vision/")) {
      if (!token?.role) {
        const loginUrl = new URL("/login", req.url);
        const safeNext = sanitizeRelativeRedirectPath(pathname + req.nextUrl.search, "/vision");
        loginUrl.searchParams.set("next", safeNext);
        return NextResponse.redirect(loginUrl);
      }
      if (token.role !== "PM") {
        const firstState = Array.isArray(token.states) && token.states[0] && token.states[0] !== "*"
          ? token.states[0].toUpperCase()
          : "MP";
        return NextResponse.redirect(new URL(`/dashboard/${firstState}`, req.url));
      }
      return NextResponse.next();
    }

    // Defense-in-depth PM-only guard for /api/vision/* routes
    if (pathname.startsWith("/api/vision/")) {
      if (!token?.role) {
        return NextResponse.json(
          { error: "Authentication required. Please sign in as Program Manager (PM)." },
          { status: 401, headers: API_SECURITY_HEADERS }
        );
      }
      if (token.role !== "PM") {
        return NextResponse.json(
          { error: "Forbidden. Medical Files archive is strictly restricted to Program Manager (PM)." },
          { status: 403, headers: API_SECURITY_HEADERS }
        );
      }
      return NextResponse.next();
    }

    // Enforce state scoping for SPM/ME users on /dashboard/<STATE>
    if (pathname.startsWith("/dashboard/") && token?.role && token.role !== "PM") {
      const seg = pathname.split("/")[2]?.toUpperCase();
      if (seg === "PM") {
        const firstState = Array.isArray(token.states) && token.states[0] && token.states[0] !== "*"
          ? token.states[0].toUpperCase()
          : "MP";
        return NextResponse.redirect(new URL(`/dashboard/${firstState}`, req.url));
      }
      const allowed = Array.isArray(token.states)
        ? token.states.map((s) => String(s).toUpperCase())
        : [];
      if (seg && seg !== "SPM" && seg !== "ME" && allowed.length > 0 && !allowed.includes("*") && !allowed.includes(seg)) {
        return NextResponse.redirect(new URL("/unauthorized", req.url));
      }
    }

    return NextResponse.next();
  },
  {
    secret:
      process.env.NEXTAUTH_SECRET ||
      process.env.AUTH_SECRET ||
      (process.env.NODE_ENV === "production"
        ? undefined
        : "dev-only-hhxr-secret-change-in-production"),
    callbacks: {
      authorized: ({ req, token }) => {
        const { pathname } = req.nextUrl;
        if (
          pathname === "/" ||
          pathname === "/login" ||
          pathname === "/unauthorized" ||
          pathname.startsWith("/api/vision/") ||
          pathname === "/vision" ||
          pathname.startsWith("/vision/")
        ) {
          return true;
        }
        if (pathname.startsWith("/dashboard/")) {
          // Allow seamless navigation inside the dashboard shell when signed in
          return !!token?.role;
        }
        return true;
      },
    },
  }
);

export const config = {
  matcher: [
    "/",
    "/login",
    "/dashboard/:path*",
    "/vision",
    "/vision/:path*",
    "/api/vision/:path*",
  ],
};
