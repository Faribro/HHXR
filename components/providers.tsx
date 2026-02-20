"use client"

import { SessionProvider } from "next-auth/react"
import { useBackgroundLocation } from "@/lib/useBackgroundLocation"

function LocationTracker() {
  useBackgroundLocation()
  return null
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <LocationTracker />
      {children}
    </SessionProvider>
  )
}
