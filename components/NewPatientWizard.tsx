"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { ChevronLeft, ChevronRight, Check, RotateCcw } from "lucide-react"

const patientSchema = z.object({
  // Identity
  inmateName: z.string().min(3),
  fatherName: z.string().optional(),
  age: z.number().min(0).max(120).optional(),
  sex: z.enum(["MALE", "FEMALE", "TG"]),
  contactNumber: z.string().regex(/^\d{10}$/).optional().or(z.literal("")),
  
  // Facility
  state: z.string().min(2),
  district: z.string().min(2),
  facilityName: z.string().min(2),
  facilityType: z.enum(["Prison", "Other Closed Setting", "JH-CCI", "DDRC"]),
  
  // Clinical
  screeningDate: z.string().optional(),
  chestXray: z.enum(["SUSPECTED_TB", "ABNORMAL", "NORMAL"]).optional(),
  symptoms: z.string().optional(),
  tbDiagnosed: z.boolean().default(false),
  
  // Admin
  staffName: z.string().min(3),
  remarks: z.string().optional(),
})

type PatientFormValues = z.infer<typeof patientSchema>

const STEPS = [
  { id: 1, title: "Identity", fields: ["inmateName", "fatherName", "age", "sex", "contactNumber"] },
  { id: 2, title: "Facility", fields: ["state", "district", "facilityName", "facilityType"] },
  { id: 3, title: "Clinical", fields: ["screeningDate", "chestXray", "symptoms", "tbDiagnosed"] },
  { id: 4, title: "Admin", fields: ["staffName", "remarks"] },
]

export default function NewPatientWizard() {
  const router = useRouter()
  const [currentStep, setCurrentStep] = useState(1)
  const [hasDraft, setHasDraft] = useState(false)

  const form = useForm<PatientFormValues>({
    resolver: zodResolver(patientSchema) as any,
    defaultValues: {
      sex: "MALE",
      facilityType: "Prison",
      tbDiagnosed: false,
    },
  })

  useEffect(() => {
    const draft = localStorage.getItem("hhxr_draft")
    if (draft) {
      setHasDraft(true)
    }
  }, [])

  useEffect(() => {
    const subscription = form.watch((value) => {
      localStorage.setItem("hhxr_draft", JSON.stringify(value))
    })
    return () => subscription.unsubscribe()
  }, [form])

  const restoreDraft = () => {
    const draft = localStorage.getItem("hhxr_draft")
    if (draft) {
      form.reset(JSON.parse(draft))
      setHasDraft(false)
    }
  }

  const handleNext = async () => {
    const fields = STEPS[currentStep - 1].fields as any[]
    const isValid = await form.trigger(fields)
    if (isValid) {
      setCurrentStep((prev) => Math.min(prev + 1, STEPS.length))
    }
  }

  const handleBack = () => {
    setCurrentStep((prev) => Math.max(prev - 1, 1))
  }

  const onSubmit = async (data: PatientFormValues) => {
    try {
      const response = await fetch("/api/patients/wizard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      })

      if (response.ok) {
        localStorage.removeItem("hhxr_draft")
        router.push("/dashboard/pc?success=Patient registered")
      }
    } catch (error) {
      console.error(error)
    }
  }

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-slate-50 to-blue-50 pb-24">
      {/* Header */}
      <div className="bg-[#0284c7] text-white p-4 sticky top-0 z-40 shadow-md">
        <h1 className="text-xl font-bold">New Patient Entry</h1>
        <div className="flex gap-2 mt-3">
          {STEPS.map((step) => (
            <div
              key={step.id}
              className={`flex-1 h-1 rounded-full transition-colors ${
                step.id <= currentStep ? "bg-white" : "bg-blue-300"
              }`}
            />
          ))}
        </div>
        <p className="text-sm text-blue-100 mt-2">
          Step {currentStep} of {STEPS.length}: {STEPS[currentStep - 1].title}
        </p>
      </div>

      {/* Draft Restore */}
      {hasDraft && currentStep === 1 && (
        <div className="p-4">
          <Button
            onClick={restoreDraft}
            variant="outline"
            className="w-full border-[#0284c7] text-[#0284c7]"
          >
            <RotateCcw className="mr-2 h-4 w-4" />
            Restore Draft
          </Button>
        </div>
      )}

      {/* Form Content */}
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="p-4 space-y-4">
          {/* Step 1: Identity */}
          {currentStep === 1 && (
            <>
              <FormField
                control={form.control}
                name="inmateName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Inmate Name *</FormLabel>
                    <FormControl>
                      <Input className="h-12" placeholder="Full name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="fatherName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Father/Husband Name</FormLabel>
                    <FormControl>
                      <Input className="h-12" placeholder="Optional" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="age"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Age</FormLabel>
                    <FormControl>
                      <Input
                        className="h-12"
                        type="number"
                        inputMode="numeric"
                        placeholder="Age"
                        {...field}
                        onChange={(e) => field.onChange(e.target.value ? parseInt(e.target.value) : undefined)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="sex"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Sex *</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger className="h-12">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="MALE">Male</SelectItem>
                        <SelectItem value="FEMALE">Female</SelectItem>
                        <SelectItem value="TG">Transgender</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="contactNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contact Number</FormLabel>
                    <FormControl>
                      <Input
                        className="h-12"
                        type="tel"
                        inputMode="numeric"
                        placeholder="10 digits"
                        maxLength={10}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </>
          )}

          {/* Step 2: Facility */}
          {currentStep === 2 && (
            <>
              <FormField
                control={form.control}
                name="state"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>State *</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger className="h-12">
                          <SelectValue placeholder="Select state" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="Maharashtra">Maharashtra</SelectItem>
                        <SelectItem value="Gujarat">Gujarat</SelectItem>
                        <SelectItem value="Madhya Pradesh">Madhya Pradesh</SelectItem>
                        <SelectItem value="Goa">Goa</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="district"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>District *</FormLabel>
                    <FormControl>
                      <Input className="h-12" placeholder="District name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="facilityName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Facility Name *</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger className="h-12">
                          <SelectValue placeholder="Select facility" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="Central Jail">Central Jail</SelectItem>
                        <SelectItem value="District Jail">District Jail</SelectItem>
                        <SelectItem value="Sub Jail">Sub Jail</SelectItem>
                        <SelectItem value="Women Jail">Women Jail</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="facilityType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Facility Type *</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger className="h-12">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="Prison">Prison</SelectItem>
                        <SelectItem value="Other Closed Setting">Other Closed Setting</SelectItem>
                        <SelectItem value="JH-CCI">JH-CCI</SelectItem>
                        <SelectItem value="DDRC">DDRC</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </>
          )}

          {/* Step 3: Clinical */}
          {currentStep === 3 && (
            <>
              <FormField
                control={form.control}
                name="screeningDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Screening Date</FormLabel>
                    <FormControl>
                      <Input className="h-12" type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="chestXray"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Chest X-ray Result</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger className="h-12">
                          <SelectValue placeholder="Select result" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="SUSPECTED_TB">Suspected TB</SelectItem>
                        <SelectItem value="ABNORMAL">Abnormal</SelectItem>
                        <SelectItem value="NORMAL">Normal</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="symptoms"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Symptoms</FormLabel>
                    <FormControl>
                      <Input className="h-12" placeholder="Describe symptoms" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </>
          )}

          {/* Step 4: Admin */}
          {currentStep === 4 && (
            <>
              <FormField
                control={form.control}
                name="staffName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Staff Name *</FormLabel>
                    <FormControl>
                      <Input className="h-12" placeholder="Your name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="remarks"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Remarks</FormLabel>
                    <FormControl>
                      <Input className="h-12" placeholder="Additional notes" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </>
          )}
        </form>
      </Form>

      {/* Sticky Bottom Navigation */}
      <div className="fixed bottom-0 w-full p-4 bg-white border-t z-50 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]">
        <div className="flex gap-3">
          {currentStep > 1 && (
            <Button
              type="button"
              variant="outline"
              onClick={handleBack}
              className="flex-1 h-12"
            >
              <ChevronLeft className="mr-2 h-5 w-5" />
              Back
            </Button>
          )}

          {currentStep < STEPS.length ? (
            <Button
              type="button"
              onClick={handleNext}
              className="flex-1 h-12 bg-[#0284c7] hover:bg-[#0369a1]"
            >
              Next
              <ChevronRight className="ml-2 h-5 w-5" />
            </Button>
          ) : (
            <Button
              type="submit"
              onClick={form.handleSubmit(onSubmit)}
              className="flex-1 h-12 bg-[#0284c7] hover:bg-[#0369a1]"
            >
              <Check className="mr-2 h-5 w-5" />
              Submit
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
