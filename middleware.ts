import { withAuth } from "next-auth/middleware"
import { NextResponse } from "next/server"

const roleRoutes = {
  PC: "/dashboard/pc",
  SPM: "/dashboard/manager", 
  PM: "/dashboard/project-manager",
  ME: "/dashboard/monitoring",
  SUPER_ADMIN: "/dashboard/super-admin"
}

export default withAuth(
  function middleware(req) {
    const { pathname } = req.nextUrl
    const token = req.nextauth.token
    
    // Redirect authenticated users from root/login to their dashboard
    if ((pathname === "/" || pathname === "/login") && token?.role) {
      const redirectUrl = roleRoutes[token.role as keyof typeof roleRoutes]
      return NextResponse.redirect(new URL(redirectUrl, req.url))
    }
    
    // Protect dashboard routes
    if (pathname.startsWith("/dashboard/")) {
      if (!token?.role) {
        return NextResponse.redirect(new URL("/login", req.url))
      }
      
      const userRoute = roleRoutes[token.role as keyof typeof roleRoutes]
      
      // Allow access to user's own dashboard
      if (pathname.startsWith(userRoute)) {
        return NextResponse.next()
      }
      
      // Block access to other dashboards
      if (Object.values(roleRoutes).some(route => pathname.startsWith(route))) {
        return NextResponse.redirect(new URL(userRoute, req.url))
      }
    }
    
    return NextResponse.next()
  },
  {
    callbacks: {
      authorized: ({ token, req }) => {
        const { pathname } = req.nextUrl
        
        // Allow public routes
        if (pathname === "/login" || pathname === "/signup") {
          return true
        }
        
        // Require authentication for dashboard
        if (pathname.startsWith("/dashboard/")) {
          return !!token?.isApproved
        }
        
        return true
      },
    },
  }
)

export const config = {
  matcher: [
    "/",
    "/login",
    "/dashboard/:path*"
  ]
}