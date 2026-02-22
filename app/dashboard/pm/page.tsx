"use client"

import { useEffect, useState } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import { useLocationTracking } from "@/lib/useLocationTracking"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { signOut } from "next-auth/react"
import { getOperationalMetrics } from "@/actions/pm"
import { Loader2, TrendingUp, Users, Building2, Activity } from "lucide-react"

export default function PMDashboard() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { permission, requestPermission } = useLocationTracking()
  const [metrics, setMetrics] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/login")
    }
  }, [status, router])

  useEffect(() => {
    async function fetchMetrics() {
      const res = await getOperationalMetrics()
      if (res.success) {
        setMetrics(res.data)
      }
      setLoading(false)
    }
    fetchMetrics()
  }, [])

  if (status === "loading") return <div>Loading...</div>

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-primary text-white p-4">
        <div className="container mx-auto flex justify-between items-center">
          <div className="font-bold text-xl">ALLIANCE INDIA - PM Dashboard</div>
          <Button variant="secondary" onClick={() => signOut({ callbackUrl: "/login" })}>
            Logout
          </Button>
        </div>
      </header>
      <main className="container mx-auto p-8">
        <div className="bg-white rounded-lg shadow p-6 space-y-4 mb-6">
          <h1 className="text-2xl font-bold">Welcome, {session?.user?.email}</h1>
          <p className="text-muted-foreground">Role: PM (Project Manager)</p>
        </div>

        {loading ? (
          <div className="flex items-center justify-center p-12">
            <Loader2 className="animate-spin h-8 w-8" />
          </div>
        ) : metrics ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <Activity className="h-4 w-4" />
                  Total Screenings
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">{metrics.totalScreenings}</div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-red-500" />
                  High Risk Inmates
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-red-600">{metrics.highRiskInmates}</div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <Building2 className="h-4 w-4" />
                  Active Facilities
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">{metrics.activeFacilities}</div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <Users className="h-4 w-4" />
                  7-Day Trajectory
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">{metrics.trajectory?.length || 0}</div>
                <p className="text-xs text-muted-foreground mt-1">data points</p>
              </CardContent>
            </Card>
          </div>
        ) : null}
          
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
      </main>
    </div>
  )
}
