"use client"

import { useState } from "react"
import { signIn } from "next-auth/react"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import * as z from "zod"
import Image from "next/image"
import { motion } from "framer-motion"
import { startAuthentication } from '@simplewebauthn/browser'
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Loader2, Shield, MapPin, Fingerprint, Smartphone } from "lucide-react"

const loginSchema = z.object({
  email: z.string().email("Invalid email format"),
  password: z.string().min(8, "Password must be at least 8 characters"),
})

const otpSchema = z.object({
  phone: z.string().regex(/^[0-9]{10}$/, "Phone must be exactly 10 digits"),
})

type LoginFormValues = z.infer<typeof loginSchema>
type OTPFormValues = z.infer<typeof otpSchema>

export default function LoginPage() {
  const router = useRouter()
  const [error, setError] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [isOTPMode, setIsOTPMode] = useState(false)

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  })

  const otpForm = useForm<OTPFormValues>({
    resolver: zodResolver(otpSchema),
    defaultValues: {
      phone: "",
    },
  })

  const handleBiometricLogin = async () => {
    setError("")
    setIsLoading(true)
    
    try {
      // Get authentication options from server
      const optionsResponse = await fetch('/api/auth/webauthn/login/options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      })
      
      if (!optionsResponse.ok) {
        throw new Error('Failed to get authentication options')
      }
      
      const options = await optionsResponse.json()
      
      // Start WebAuthn authentication
      const authResponse = await startAuthentication(options)
      
      // Verify authentication with server
      const verifyResponse = await fetch('/api/auth/webauthn/login/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(authResponse)
      })
      
      const verifyResult = await verifyResponse.json()
      
      if (verifyResult.verified && verifyResult.user) {
        // Create NextAuth session
        const result = await signIn('credentials', {
          email: verifyResult.user.email,
          password: 'webauthn-bypass',
          redirect: false,
        })
        
        if (!result?.error) {
          const roleMap: Record<string, string> = {
            PC: "/dashboard/pc",
            ME: "/dashboard/me",
            PM: "/dashboard/pm",
            SPM: "/dashboard/spm",
          }
          
          router.push(roleMap[verifyResult.user.role] || "/dashboard")
        } else {
          setError('Session creation failed')
        }
      } else {
        setError('Biometric authentication failed')
      }
    } catch (err: any) {
      console.error('Biometric login error:', err)
      if (err.name === 'NotAllowedError') {
        setError('Biometric authentication was cancelled')
      } else if (err.name === 'NotSupportedError') {
        setError('Biometric authentication not supported on this device')
      } else {
        setError('Biometric authentication failed. Please try password login.')
      }
    } finally {
      setIsLoading(false)
    }
  }

  const handleOTPRequest = async (data: OTPFormValues) => {
    setError("")
    setIsLoading(true)
    
    try {
      const response = await fetch('/api/auth/otp/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: data.phone })
      })
      
      const result = await response.json()
      
      if (result.success) {
        setError(`OTP sent! ${process.env.NODE_ENV === 'development' ? `Code: ${result.otp}` : ''}`)
        // You could show an OTP input field here
      } else {
        setError(result.error || 'Failed to send OTP')
      }
    } catch (err) {
      setError('Failed to send OTP')
    } finally {
      setIsLoading(false)
    }
  }

  const onSubmit = async (data: LoginFormValues) => {
    setError("")
    setIsLoading(true)

    const result = await signIn("credentials", {
      email: data.email,
      password: data.password,
      redirect: false,
    })

    if (result?.error) {
      setError("Invalid credentials")
      setIsLoading(false)
      return
    }

    const response = await fetch("/api/auth/session")
    const session = await response.json()

    const roleMap: Record<string, string> = {
      PC: "/dashboard/pc",
      ME: "/dashboard/me",
      PM: "/dashboard/pm",
      SPM: "/dashboard/spm",
    }

    router.push(roleMap[session.user.role] || "/dashboard")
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
        className="w-full lg:w-1/2 flex items-center justify-center p-8 bg-white"
      >
        <div className="w-full max-w-md">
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
            <h2 className="text-3xl font-bold text-slate-900 mb-2">Welcome Back</h2>
            <p className="text-slate-600 mb-8">Sign in to access your dashboard</p>

            {!isOTPMode ? (
              <>
                {/* Biometric Login Button */}
                  <Button
                    type="button"
                    onClick={handleBiometricLogin}
                    disabled={isLoading}
                    className="w-full h-20 mb-6 bg-gradient-to-r from-[#0284c7] to-[#0369a1] hover:from-[#0369a1] hover:to-[#075985] text-white font-semibold transition-all shadow-lg hover:shadow-xl border-0 animate-pulse"
                  >
                    <Fingerprint className="mr-4 h-8 w-8" />
                    <div className="text-left">
                      <div className="text-lg font-bold">Biometric Access</div>
                      <div className="text-sm opacity-90">Face ID / Touch ID / Windows Hello</div>
                    </div>
                  </Button>

                <div className="relative mb-6">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t border-slate-300" />
                  </div>
                  <div className="relative flex justify-center text-xs uppercase">
                    <span className="bg-white px-2 text-slate-500">Or continue with password</span>
                  </div>
                </div>

                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                    <FormField
                      control={form.control}
                      name="email"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-slate-700 font-medium">Email or Phone</FormLabel>
                          <FormControl>
                            <Input
                              placeholder="user@alliance.in or 9876543210"
                              className="h-12 border-slate-300 focus:border-[#0284c7] focus:ring-2 focus:ring-[#0284c7]/20 transition-all"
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
                              placeholder="••••••••"
                              type="password"
                              className="h-12 border-slate-300 focus:border-[#0284c7] focus:ring-2 focus:ring-[#0284c7]/20 transition-all"
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <Button
                      type="submit"
                      className="w-full h-12 bg-[#0284c7] hover:bg-[#0369a1] text-white font-semibold transition-all shadow-lg hover:shadow-xl"
                      disabled={isLoading}
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Verifying...
                        </>
                      ) : (
                        "Sign In"
                      )}
                    </Button>

                    <div className="text-center">
                      <button
                        type="button"
                        onClick={() => setIsOTPMode(true)}
                        className="text-[#0284c7] hover:text-[#0369a1] font-medium transition-colors text-sm"
                      >
                        Lost Device or Forgot Password? Send OTP
                      </button>
                    </div>
                  </form>
                </Form>
              </>
            ) : (
              <>
                {/* OTP Mode */}
                <div className="mb-6">
                  <button
                    onClick={() => setIsOTPMode(false)}
                    className="text-[#0284c7] hover:text-[#0369a1] font-medium transition-colors text-sm mb-4"
                  >
                    ← Back to Login
                  </button>
                  <h3 className="text-xl font-semibold text-slate-900 mb-2">Request OTP</h3>
                  <p className="text-slate-600 text-sm">Enter your registered phone number to receive a one-time password</p>
                </div>

                <Form {...otpForm}>
                  <form onSubmit={otpForm.handleSubmit(handleOTPRequest)} className="space-y-6">
                    <FormField
                      control={otpForm.control}
                      name="phone"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-slate-700 font-medium">Phone Number</FormLabel>
                          <FormControl>
                            <Input
                              placeholder="9876543210"
                              inputMode="numeric"
                              className="h-12 border-slate-300 focus:border-[#0284c7] focus:ring-2 focus:ring-[#0284c7]/20 transition-all"
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <Button
                      type="submit"
                      className="w-full h-12 bg-[#0284c7] hover:bg-[#0369a1] text-white font-semibold transition-all shadow-lg hover:shadow-xl"
                      disabled={isLoading}
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Sending OTP...
                        </>
                      ) : (
                        <>
                          <Smartphone className="mr-2 h-4 w-4" />
                          Send OTP
                        </>
                      )}
                    </Button>
                  </form>
                </Form>
              </>
            )}
            {/* Tracking Notice */}
            <div className="flex items-start gap-3 p-4 bg-blue-50 border border-blue-200 rounded-lg mt-6">
              <MapPin className="h-5 w-5 text-[#0284c7] mt-0.5 flex-shrink-0" />
              <p className="text-sm text-slate-700">
                <span className="font-semibold">Automatic GPS Tracking:</span> Location monitoring activates upon login for official field duties.
              </p>
            </div>

            {error && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm mt-4"
              >
                {error}
              </motion.div>
            )}

            <div className="text-center pt-6">
              <button
                type="button"
                onClick={() => router.push("/signup")}
                className="text-[#0284c7] hover:text-[#0369a1] font-medium transition-colors"
              >
                New User? Register Here →
              </button>
            </div>
          </motion.div>
        </div>
      </motion.div>
    </div>
  )
}
