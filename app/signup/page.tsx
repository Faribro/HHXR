"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import * as z from "zod"
import Image from "next/image"
import { motion } from "framer-motion"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Loader2, Shield, MapPin, AlertCircle } from "lucide-react"

const signupSchema = z.object({
  fullName: z.string().min(3, "Full name is required (min 3 characters)"),
  email: z.string().email("Invalid email format"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  confirmPassword: z.string().min(8, "Please confirm your password"),
  role: z.enum(["PC", "ME", "PM", "SPM"]),
  locationConsent: z.boolean().refine((val) => val === true, {
    message: "Location tracking consent is mandatory",
  }),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
})

type SignupFormValues = z.infer<typeof signupSchema>

export default function SignupPage() {
  const router = useRouter()
  const [error, setError] = useState("")
  const [isLoading, setIsLoading] = useState(false)

  const form = useForm<SignupFormValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      fullName: "",
      email: "",
      password: "",
      confirmPassword: "",
      role: "PC" as const,
      locationConsent: false,
    },
  })

  const onSubmit = async (data: SignupFormValues) => {
    setError("")
    setIsLoading(true)

    try {
      const response = await fetch("/api/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: data.email,
          password: data.password,
          role: data.role,
        }),
      })

      if (!response.ok) {
        const result = await response.json().catch(() => ({ error: "Server error" }))
        setError(result.details || result.error || "Registration failed")
        setIsLoading(false)
        return
      }

      router.push("/login")
    } catch (err) {
      setError("Cannot connect to server. Please check your connection.")
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex">
      {/* Left Side - Branding */}
      <motion.div
        initial={{ opacity: 0, x: -50 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.6 }}
        className="hidden lg:flex lg:w-1/2 bg-gradient-to-br from-[#0284c7] via-[#0369a1] to-[#075985] relative overflow-hidden"
      >
        {/* Geometric Pattern Background */}
        <div className="absolute inset-0 opacity-10">
          <div className="absolute inset-0" style={{
            backgroundImage: `repeating-linear-gradient(45deg, transparent, transparent 35px, rgba(255,255,255,.1) 35px, rgba(255,255,255,.1) 70px)`
          }} />
        </div>

        {/* Content */}
        <div className="relative z-10 flex flex-col justify-center items-center w-full px-16 text-white">
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.3, duration: 0.5 }}
            className="mb-8"
          >
            <Image
              src="/logo.png"
              alt="Alliance India"
              width={120}
              height={120}
              priority
              className="drop-shadow-2xl"
            />
          </motion.div>

          <motion.h1
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.5, duration: 0.5 }}
            className="text-4xl font-bold mb-4 text-center"
          >
            Alliance India
          </motion.h1>

          <motion.p
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.7, duration: 0.5 }}
            className="text-xl text-center text-blue-100 max-w-md leading-relaxed"
          >
            Official TB Surveillance & Prison Intervention Engine
          </motion.p>

          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.9, duration: 0.5 }}
            className="mt-12 flex items-center gap-3 text-blue-100"
          >
            <Shield className="h-5 w-5" />
            <span className="text-sm">Secure • Compliant • Real-time</span>
          </motion.div>
        </div>
      </motion.div>

      {/* Right Side - Form */}
      <motion.div
        initial={{ opacity: 0, x: 50 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.6 }}
        className="w-full lg:w-1/2 flex items-center justify-center p-8 bg-white overflow-y-auto"
      >
        <div className="w-full max-w-md py-8">
          {/* Mobile Logo */}
          <div className="lg:hidden flex justify-center mb-8">
            <Image
              src="/logo.png"
              alt="Alliance India"
              width={80}
              height={80}
              priority
            />
          </div>

          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.3, duration: 0.5 }}
          >
            <h2 className="text-3xl font-bold text-slate-900 mb-2">Create Account</h2>
            <p className="text-slate-600 mb-8">Register for secure access</p>

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
                <FormField
                  control={form.control}
                  name="fullName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-slate-700 font-medium">Full Name</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Enter your full name"
                          className="h-11 border-slate-300 focus:border-[#0284c7] focus:ring-2 focus:ring-[#0284c7]/20 transition-all"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-slate-700 font-medium">Official Email</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="user@alliance.in"
                          type="email"
                          className="h-11 border-slate-300 focus:border-[#0284c7] focus:ring-2 focus:ring-[#0284c7]/20 transition-all"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-slate-700 font-medium">Password</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Minimum 8 characters"
                          type="password"
                          className="h-11 border-slate-300 focus:border-[#0284c7] focus:ring-2 focus:ring-[#0284c7]/20 transition-all"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="confirmPassword"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-slate-700 font-medium">Re-enter Password</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Confirm your password"
                          type="password"
                          className="h-11 border-slate-300 focus:border-[#0284c7] focus:ring-2 focus:ring-[#0284c7]/20 transition-all"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="role"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-slate-700 font-medium">Role Selection</FormLabel>
                      <FormControl>
                        <ToggleGroup
                          type="single"
                          value={field.value}
                          onValueChange={field.onChange}
                          className="grid grid-cols-4 gap-2"
                        >
                          <ToggleGroupItem
                            value="PC"
                            className="border-2 border-slate-300 data-[state=on]:border-[#0284c7] data-[state=on]:bg-[#0284c7] transition-all"
                          >
                            PC
                          </ToggleGroupItem>
                          <ToggleGroupItem
                            value="ME"
                            className="border-2 border-slate-300 data-[state=on]:border-[#0284c7] data-[state=on]:bg-[#0284c7] transition-all"
                          >
                            M&E
                          </ToggleGroupItem>
                          <ToggleGroupItem
                            value="PM"
                            className="border-2 border-slate-300 data-[state=on]:border-[#0284c7] data-[state=on]:bg-[#0284c7] transition-all"
                          >
                            PM
                          </ToggleGroupItem>
                          <ToggleGroupItem
                            value="SPM"
                            className="border-2 border-slate-300 data-[state=on]:border-[#0284c7] data-[state=on]:bg-[#0284c7] transition-all"
                          >
                            SPM
                          </ToggleGroupItem>
                        </ToggleGroup>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="locationConsent"
                  render={({ field }) => (
                    <FormItem className="rounded-lg border-2 border-[#0284c7] bg-blue-50 p-4">
                      <div className="flex items-start space-x-3">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            className="mt-1"
                          />
                        </FormControl>
                        <div className="space-y-1">
                          <FormLabel className="text-sm font-semibold text-slate-900 flex items-center cursor-pointer">
                            <MapPin className="h-4 w-4 mr-2 text-[#0284c7]" />
                            Always-On Location Tracking Consent
                          </FormLabel>
                          <p className="text-xs text-slate-700">
                            I consent to continuous GPS tracking during field operations for safety and compliance monitoring.
                          </p>
                        </div>
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {error && (
                  <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm flex items-center"
                  >
                    <AlertCircle className="h-4 w-4 mr-2 flex-shrink-0" />
                    {error}
                  </motion.div>
                )}

                <Button
                  type="submit"
                  className="w-full h-12 bg-[#0284c7] hover:bg-[#0369a1] text-white font-semibold transition-all shadow-lg hover:shadow-xl"
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Creating Account...
                    </>
                  ) : (
                    "Register Account"
                  )}
                </Button>

                <div className="text-center pt-4">
                  <button
                    type="button"
                    onClick={() => router.push("/login")}
                    className="text-[#0284c7] hover:text-[#0369a1] font-medium transition-colors"
                  >
                    ← Already registered? Login here
                  </button>
                </div>
              </form>
            </Form>
          </motion.div>
        </div>
      </motion.div>
    </div>
  )
}
