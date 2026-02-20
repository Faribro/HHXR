"use client"

import { useEffect, useState } from "react"

export function useLocationTracking() {
  const [permission, setPermission] = useState<PermissionState | null>(null)

  useEffect(() => {
    const requestPermission = async () => {
      if (!navigator.geolocation) return

      try {
        const result = await navigator.permissions.query({ name: "geolocation" })
        setPermission(result.state)

        result.addEventListener("change", () => {
          setPermission(result.state)
        })
      } catch (error) {
        console.error("Permission query failed:", error)
      }
    }

    requestPermission()
  }, [])

  useEffect(() => {
    if (permission !== "granted") return

    const syncLocation = () => {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          await fetch("/api/location", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
            }),
          })
        },
        (error) => console.error("Location error:", error)
      )
    }

    syncLocation()
    const interval = setInterval(syncLocation, 5 * 60 * 1000)

    return () => clearInterval(interval)
  }, [permission])

  const requestPermission = () => {
    navigator.geolocation.getCurrentPosition(
      () => setPermission("granted"),
      () => setPermission("denied")
    )
  }

  return { permission, requestPermission }
}
