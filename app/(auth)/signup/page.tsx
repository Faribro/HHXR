'use client'

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import Image from 'next/image'
import { motion, AnimatePresence } from 'framer-motion'
import { registerUser } from '@/actions/auth'
import { signupSchema } from '@/lib/validations/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { MapPin, Shield, CheckCircle, Brain, ArrowRight, ArrowLeft, User, Smartphone } from 'lucide-react'
import NeuralFaceCapture from '@/components/NeuralFaceCapture'

type SignupFormData = z.infer<typeof signupSchema>

const roles = [
  { id: 'PC', name: 'Prison Coordinator', desc: 'Field data collection and patient intake' },
  { id: 'ME', name: 'Monitoring & Evaluation', desc: 'Data analysis and program monitoring' },
  { id: 'PM', name: 'Project Manager', desc: 'Project oversight and coordination' },
  { id: 'SPM', name: 'State Program Manager', desc: 'State-level program management' },
]

export default function SignupPage() {
  const [currentStep, setCurrentStep] = useState(1)
  const [isLoading, setIsLoading] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [showNeuralCapture, setShowNeuralCapture] = useState(false)
  const [capturedImage, setCapturedImage] = useState<string | null>(null)
  const [neuralDescriptor, setNeuralDescriptor] = useState<number[] | null>(null)
  const [phoneVerified, setPhoneVerified] = useState(false)
  const [otpSent, setOtpSent] = useState(false)
  const [otp, setOtp] = useState('')

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
    setValue,
    watch,
  } = useForm<SignupFormData>({
    resolver: zodResolver(signupSchema),
  })

  const selectedRole = watch('role')
  const locationConsent = watch('locationConsent')

  const onSubmit = async (data: SignupFormData) => {
    setIsLoading(true)
    setMessage(null)

    const submitData = {
      ...data,
      image: capturedImage || undefined,
      faceDescriptor: neuralDescriptor || undefined
    }

    const result = await registerUser(submitData)

    if (result.success) {
      setMessage({ type: 'success', text: result.message })
      reset()
      setCapturedImage(null)
      setNeuralDescriptor(null)
      setShowNeuralCapture(false)
    } else {
      setMessage({ type: 'error', text: result.message })
    }

    setIsLoading(false)
  }

  const handleNeuralCapture = (descriptor: number[], imageData: string) => {
    setNeuralDescriptor(descriptor)
    setCapturedImage(imageData)
    setShowNeuralCapture(false)
  }

  const sendOTP = async () => {
    const phoneNumber = watch('phone')
    if (!phoneNumber || phoneNumber.length !== 10) {
      setMessage({ type: 'error', text: 'Please enter a valid 10-digit phone number' })
      return
    }

    setIsLoading(true)
    try {
      const response = await fetch('/api/auth/otp/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phoneNumber })
      })
      
      const result = await response.json()
      
      if (result.success) {
        setOtpSent(true)
        setMessage({ type: 'success', text: `OTP sent to ${phoneNumber}${process.env.NODE_ENV === 'development' ? ` (Code: ${result.otp})` : ''}` })
      } else {
        setMessage({ type: 'error', text: result.error || 'Failed to send OTP' })
      }
    } catch (error) {
      setMessage({ type: 'error', text: 'Failed to send OTP' })
    } finally {
      setIsLoading(false)
    }
  }

  const verifyOTP = async () => {
    if (!otp || otp.length !== 6) {
      setMessage({ type: 'error', text: 'Please enter a valid 6-digit OTP' })
      return
    }

    setIsLoading(true)
    try {
      const response = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otp })
      })
      
      const result = await response.json()
      
      if (result.success) {
        setPhoneVerified(true)
        setMessage({ type: 'success', text: 'Phone number verified successfully!' })
      } else {
        setMessage({ type: 'error', text: result.error || 'Invalid OTP' })
      }
    } catch (error) {
      setMessage({ type: 'error', text: 'Failed to verify OTP' })
    } finally {
      setIsLoading(false)
    }
  }

  const nextStep = () => {
    if (currentStep < 4) setCurrentStep(currentStep + 1)
  }

  const prevStep = () => {
    if (currentStep > 1) setCurrentStep(currentStep - 1)
  }

  return (
    <>
      <AnimatePresence>
        {showNeuralCapture && (
          <NeuralFaceCapture 
            onCapture={handleNeuralCapture}
            onClose={() => setShowNeuralCapture(false)}
          />
        )}
      </AnimatePresence>

      <div className="min-h-screen bg-white text-gray-900">
        {/* Header */}
        <div className="relative z-10 p-4 md:p-6 bg-white border-b">
          <div className="max-w-6xl mx-auto flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Image src="/logo.png" alt="Alliance" width={40} height={40} className="drop-shadow-lg" />
              <div>
                <h1 className="text-lg md:text-xl font-bold text-gray-900">Alliance India</h1>
                <p className="text-xs text-gray-600 font-mono">Prison Intervention System</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4].map((step) => (
                <div
                  key={step}
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                    step === currentStep
                      ? 'bg-gray-900 text-white shadow-lg'
                      : step < currentStep
                      ? 'bg-green-600 text-white'
                      : 'bg-gray-200 text-gray-500'
                  }`}
                >
                  {step < currentStep ? '✓' : step}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="px-4 md:px-6 pb-32">
          <div className="max-w-4xl mx-auto">
            <div className="min-h-[calc(100vh-200px)] overflow-y-auto">
              <AnimatePresence mode="wait">
                {currentStep === 1 && (
                  <motion.div
                    key="step1"
                    initial={{ opacity: 0, x: 50 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -50 }}
                    className="space-y-6"
                  >
                    <div className="text-center mb-8">
                      <User className="h-12 w-12 text-gray-700 mx-auto mb-4" />
                      <h2 className="text-2xl md:text-3xl font-bold mb-2 text-gray-900">Account Information</h2>
                      <p className="text-gray-600">Enter your personal details</p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                      <div>
                        <Label className="text-gray-700 font-medium">Full Name *</Label>
                        <Input
                          {...register('name')}
                          placeholder="Enter your full name"
                          className="mt-1 h-12 bg-white border-gray-300 text-gray-900 placeholder:text-gray-500 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/20"
                        />
                        {errors.name && <p className="text-sm text-red-600 mt-1">{errors.name.message}</p>}
                      </div>

                      <div>
                        <Label className="text-gray-700 font-medium">Official Email *</Label>
                        <Input
                          type="email"
                          {...register('email')}
                          placeholder="user@alliance.in"
                          className="mt-1 h-12 bg-white border-gray-300 text-gray-900 placeholder:text-gray-500 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/20"
                        />
                        {errors.email && <p className="text-sm text-red-600 mt-1">{errors.email.message}</p>}
                      </div>

                      <div>
                        <Label className="text-gray-700 font-medium">Phone Number *</Label>
                        <div className="flex gap-2">
                          <Input
                            {...register('phone')}
                            placeholder="9876543210"
                            inputMode="numeric"
                            className="mt-1 h-12 bg-white border-gray-300 text-gray-900 placeholder:text-gray-500 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/20 font-mono flex-1"
                          />
                          {!phoneVerified && (
                            <Button
                              type="button"
                              onClick={sendOTP}
                              disabled={isLoading || !watch('phone') || watch('phone').length !== 10}
                              className="mt-1 h-12 bg-gray-900 hover:bg-gray-800 text-white px-4"
                            >
                              {otpSent ? 'Resend' : 'Send OTP'}
                            </Button>
                          )}
                          {phoneVerified && (
                            <div className="mt-1 h-12 flex items-center px-3 bg-green-50 border border-green-500 rounded text-green-700">
                              ✓ Verified
                            </div>
                          )}
                        </div>
                        {errors.phone && <p className="text-sm text-red-600 mt-1">{errors.phone.message}</p>}
                        
                        {otpSent && !phoneVerified && (
                          <div className="mt-4 space-y-2">
                            <Label className="text-gray-700 font-medium">Enter OTP *</Label>
                            <div className="flex gap-2">
                              <Input
                                value={otp}
                                onChange={(e) => setOtp(e.target.value)}
                                placeholder="123456"
                                inputMode="numeric"
                                maxLength={6}
                                className="h-12 bg-white border-gray-300 text-gray-900 placeholder:text-gray-500 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/20 font-mono flex-1"
                              />
                              <Button
                                type="button"
                                onClick={verifyOTP}
                                disabled={isLoading || otp.length !== 6}
                                className="h-12 bg-green-600 hover:bg-green-700 text-white px-4"
                              >
                                Verify
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>

                      <div>
                        <Label className="text-gray-700 font-medium">Password *</Label>
                        <Input
                          type="password"
                          {...register('password')}
                          placeholder="Minimum 8 characters"
                          className="mt-1 h-12 bg-white border-gray-300 text-gray-900 placeholder:text-gray-500 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/20"
                        />
                        {errors.password && <p className="text-sm text-red-600 mt-1">{errors.password.message}</p>}
                      </div>

                      <div className="md:col-span-2">
                        <Label className="text-gray-700 font-medium">Re-enter Password *</Label>
                        <Input
                          type="password"
                          {...register('confirmPassword')}
                          placeholder="Confirm your password"
                          className="mt-1 h-12 bg-white border-gray-300 text-gray-900 placeholder:text-gray-500 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/20"
                        />
                        {errors.confirmPassword && <p className="text-sm text-red-600 mt-1">{errors.confirmPassword.message}</p>}
                      </div>
                    </div>
                  </motion.div>
                )}

                {currentStep === 2 && (
                  <motion.div
                    key="step2"
                    initial={{ opacity: 0, x: 50 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -50 }}
                    className="space-y-6"
                  >
                    <div className="text-center mb-8">
                      <Shield className="h-12 w-12 text-blue-400 mx-auto mb-4" />
                      <h2 className="text-2xl font-bold mb-2">Role Selection</h2>
                      <p className="text-slate-400">Choose your operational role</p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {roles.map((role) => (
                        <motion.div
                          key={role.id}
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                          onClick={() => setValue('role', role.id as any)}
                          className={`p-4 md:p-6 rounded-lg cursor-pointer transition-all border-2 ${
                            selectedRole === role.id
                              ? 'border-blue-500 bg-blue-500/10'
                              : 'border-slate-700 bg-slate-900/30 hover:border-slate-600'
                          }`}
                          style={{
                            boxShadow: selectedRole === role.id ? '0 0 15px #0284c7' : 'none'
                          }}
                        >
                          <div className="flex items-center justify-between">
                            <div>
                              <h3 className="font-semibold text-white mb-1">{role.name}</h3>
                              <p className="text-sm text-slate-400">{role.desc}</p>
                            </div>
                            <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${
                              selectedRole === role.id ? 'border-blue-500 bg-blue-500' : 'border-slate-600'
                            }`}>
                              {selectedRole === role.id && <div className="w-2 h-2 bg-white rounded-full"></div>}
                            </div>
                          </div>
                        </motion.div>
                      ))}
                    </div>
                    {errors.role && <p className="text-sm text-red-400 mt-2">{errors.role.message}</p>}

                    <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4 mt-6">
                      <div className="flex items-start gap-3">
                        <MapPin className="h-5 w-5 text-blue-400 mt-1" />
                        <div className="flex-1">
                          <h4 className="font-semibold text-blue-300 mb-2">Location Protocol</h4>
                          <p className="text-sm text-blue-200 mb-3">Continuous tracking for field operations</p>
                          <div className="flex items-center gap-2">
                            <Checkbox
                              id="locationConsent"
                              checked={locationConsent}
                              onCheckedChange={(checked) => setValue('locationConsent', checked as boolean)}
                              className="border-blue-400 data-[state=checked]:bg-blue-600"
                            />
                            <Label htmlFor="locationConsent" className="text-sm text-blue-200 cursor-pointer">
                              I authorize location tracking *
                            </Label>
                          </div>
                          {errors.locationConsent && <p className="text-sm text-red-400 mt-2">{errors.locationConsent.message}</p>}
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}

                {currentStep === 3 && (
                  <motion.div
                    key="step3"
                    initial={{ opacity: 0, x: 50 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -50 }}
                    className="space-y-6"
                  >
                    <div className="text-center mb-8">
                      <Brain className="h-12 w-12 text-purple-400 mx-auto mb-4" />
                      <h2 className="text-2xl font-bold mb-2">Neural Biometric</h2>
                      <p className="text-slate-400">Secure your account with biometric data</p>
                    </div>

                    {neuralDescriptor ? (
                      <div className="text-center space-y-4">
                        <div className="w-32 h-32 mx-auto rounded-full overflow-hidden border-4 border-green-500">
                          <img src={capturedImage || ''} alt="Profile" className="w-full h-full object-cover" />
                        </div>
                        <div className="bg-green-500/10 border border-green-500/30 rounded-lg p-4">
                          <h4 className="font-semibold text-green-400 mb-2">Neural Pattern Captured</h4>
                          <p className="text-sm text-green-300 font-mono">Hash: {neuralDescriptor.slice(0, 8).map(n => n.toFixed(2)).join('')}...</p>
                        </div>
                      </div>
                    ) : (
                      <div className="text-center">
                        <Button
                          type="button"
                          onClick={() => setShowNeuralCapture(true)}
                          className="w-full h-16 bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-700 hover:to-blue-700 text-white font-semibold"
                        >
                          <Brain className="h-6 w-6 mr-3" />
                          <div>
                            <div className="font-semibold">Activate Neural Scanner</div>
                            <div className="text-sm opacity-90">Biometric enrollment</div>
                          </div>
                        </Button>
                      </div>
                    )}
                  </motion.div>
                )}

                {currentStep === 4 && (
                  <motion.div
                    key="step4"
                    initial={{ opacity: 0, x: 50 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -50 }}
                    className="space-y-6"
                  >
                    <div className="text-center mb-8">
                      <CheckCircle className="h-12 w-12 text-green-400 mx-auto mb-4" />
                      <h2 className="text-2xl font-bold mb-2">Complete Registration</h2>
                      <p className="text-slate-400">Review and submit your application</p>
                    </div>

                    {message && (
                      <div className={`p-4 rounded-lg border ${
                        message.type === 'success'
                          ? 'bg-green-500/10 border-green-500/30 text-green-400'
                          : 'bg-red-500/10 border-red-500/30 text-red-400'
                      }`}>
                        <div className="flex items-center gap-2">
                          <CheckCircle className="h-4 w-4" />
                          {message.text}
                        </div>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Sticky Bottom Action Bar */}
        <div className="fixed bottom-0 left-0 right-0 bg-gradient-to-t from-[#050812] to-transparent p-4 md:p-6">
          <div className="max-w-4xl mx-auto flex items-center justify-between">
            <Button
              type="button"
              onClick={prevStep}
              disabled={currentStep === 1}
              variant="ghost"
              className="text-slate-400 hover:text-white disabled:opacity-30"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back
            </Button>

            {currentStep < 4 ? (
              <Button
                type="button"
                onClick={nextStep}
                className="bg-blue-600 hover:bg-blue-700 text-white px-6 md:px-8"
              >
                Next
                <ArrowRight className="h-4 w-4 ml-2" />
              </Button>
            ) : (
              <Button
                type="submit"
                onClick={handleSubmit(onSubmit)}
                disabled={isLoading}
                className="bg-blue-600 hover:bg-blue-700 text-white px-6 md:px-8"
              >
                {isLoading ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                    Creating...
                  </>
                ) : (
                  <>
                    <Shield className="h-4 w-4 mr-2" />
                    Register
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </>
  )
}