"use client"

import { useEffect, useRef } from "react"
import { useSession } from "next-auth/react"

const SYNC_INTERVAL = 5 * 60 * 1000 // 5 minutes

export function useBackgroundLocation() {
  const { data: session, status } = useSession()
  const watchIdRef = useRef<number | null>(null)
  const lastSyncRef = useRef<number>(0)

  useEffect(() => {
    if (status !== "authenticated" || !session?.user) {
      return
    }

    if (!navigator.geolocation) {
      console.error("Geolocation not supported")
      return
    }

    const syncLocation = async (latitude: number, longitude: number) => {
      try {
        const response = await fetch("/api/location/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ latitude, longitude })
        })

        if (!response.ok) {
          console.error("Location sync failed:", await response.text())
        }
      } catch (error) {
        console.error("Location sync error:", error)
      }
    }

    const handlePosition = (position: GeolocationPosition) => {
      const now = Date.now()
      
      if (now - lastSyncRef.current >= SYNC_INTERVAL) {
        const { latitude, longitude } = position.coords
        syncLocation(latitude, longitude)
        lastSyncRef.current = now
      }
    }

    const handleError = (error: GeolocationPositionError) => {
      console.error("Geolocation error:", error.message)
    }

    watchIdRef.current = navigator.geolocation.watchPosition(
      handlePosition,
      handleError,
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      }
    )

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current)
      }
    }
  }, [session, status])
}
