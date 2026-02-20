"use client"

import { useEffect } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import { useLocationTracking } from "@/lib/useLocationTracking"
import { Button } from "@/components/ui/button"
import { signOut } from "next-auth/react"

export default function PCDashboard() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { permission, requestPermission } = useLocationTracking()

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/login")
    }
  }, [status, router])

  if (status === "loading") return <div>Loading...</div>

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-[#0284c7] text-white p-4">
        <div className="container mx-auto flex justify-between items-center">
          <div className="font-bold text-xl">ALLIANCE INDIA - PC Dashboard</div>
          <Button variant="secondary" onClick={() => signOut({ callbackUrl: "/login" })}>
            Logout
          </Button>
        </div>
      </header>
      <main className="container mx-auto p-8">
        <div className="bg-white rounded-lg shadow p-6 space-y-4">
          <h1 className="text-2xl font-bold">Welcome, {session?.user?.email}</h1>
          <p className="text-muted-foreground">Role: PC (Project Coordinator)</p>
          
          <div className="mt-6">
            <Button onClick={() => router.push('/dashboard/pc/new-patient')} className="bg-[#0284c7] hover:bg-[#0369a1] mr-3">
              + New Patient Registration
            </Button>
            <Button onClick={() => router.push('/dashboard/pc/wizard')} variant="outline" className="border-[#0284c7] text-[#0284c7]">
              📱 Mobile Wizard
            </Button>
          </div>
          
          {permission !== "granted" && (
            <div className="bg-yellow-50 border border-yellow-200 rounded p-4">
              <p className="font-semibold mb-2">Location Tracking Required</p>
              <p className="text-sm mb-4">Please enable location tracking to continue.</p>
              <Button onClick={requestPermission}>Enable Location</Button>
            </div>
          )}
          
          {permission === "granted" && (
            <div className="bg-green-50 border border-green-200 rounded p-4">
              <p className="font-semibold">Location Tracking Active</p>
              <p className="text-sm">Your location is being synced every 5 minutes.</p>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
