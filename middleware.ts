import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";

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
        if (pathname === "/" || pathname === "/login" || pathname === "/unauthorized") {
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
  matcher: ["/", "/login", "/dashboard/:path*"],
};
