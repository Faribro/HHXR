"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { useSession } from "next-auth/react"
import { motion } from "framer-motion"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { Loader2, UserPlus, ClipboardList, Microscope, Activity, WifiOff, CloudOff } from "lucide-react"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { 
  patientFormSchema, 
  type PatientFormValues,
  SYMPTOMS_OPTIONS,
  FACILITY_TYPES,
  REFERRED_FACILITIES
} from "@/lib/patientValidation"
import { useSyncEngine } from "@/hooks/useSyncEngine"
import { saveLocally } from "@/lib/db/indexedDB"

export default function NewPatientPage() {
  const router = useRouter()
  const { data: session } = useSession()
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState("")
  const [activeTab, setActiveTab] = useState("identity")
  const { isOnline, pendingCount } = useSyncEngine(session?.user?.id)

  const form = useForm<PatientFormValues>({
    resolver: zodResolver(patientFormSchema) as any,
    defaultValues: {
      staffName: session?.user?.email?.split('@')[0] || "",
      inmateType: "OTHER",
      sex: "MALE",
      pastTBHistory: false,
      tbDiagnosed: false,
      hivStatus: "UNKNOWN",
      symptoms: [],
    },
  })

  const onSubmit = async (data: PatientFormValues) => {
    setError("")
    setIsLoading(true)

    try {
      if (!isOnline) {
        await saveLocally(data)
        router.push(`/dashboard/pc?offline=Saved locally, will sync when online`)
        return
      }

      const response = await fetch("/api/patients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      })

      if (!response.ok) {
        const result = await response.json()
        setError(result.error || "Failed to register patient")
        setIsLoading(false)
        return
      }

      const result = await response.json()
      router.push(`/dashboard/pc?success=Patient ${result.uniqueId} registered`)
    } catch (err) {
      setError("Network error. Please try again.")
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50 p-4 md:p-8">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-4xl mx-auto"
      >
        <Card className="shadow-xl border-t-4 border-t-[#0284c7]">
          <CardHeader className="bg-gradient-to-r from-[#0284c7] to-[#0369a1] text-white">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-2xl flex items-center gap-2">
                  <UserPlus className="h-6 w-6" />
                  New Patient Registration
                </CardTitle>
                <CardDescription className="text-blue-100">
                  Complete all 34 fields for TB surveillance tracking
                </CardDescription>
              </div>
              {!isOnline && (
                <div className="flex items-center gap-2 bg-amber-500 text-white px-3 py-1.5 rounded-lg text-sm font-bold">
                  <CloudOff className="h-4 w-4" />
                  Offline Mode
                </div>
              )}
              {pendingCount > 0 && (
                <div className="flex items-center gap-2 bg-white text-slate-900 px-3 py-1.5 rounded-lg text-sm font-bold">
                  {pendingCount} Pending Sync
                </div>
              )}
            </div>
          </CardHeader>

          <CardContent className="pt-6">
            {error && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-md text-sm">
                {error}
              </div>
            )}

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)}>
                <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
                  <TabsList className="grid w-full grid-cols-3 mb-6">
                    <TabsTrigger value="identity" className="flex items-center gap-2">
                      <ClipboardList className="h-4 w-4" />
                      <span className="hidden sm:inline">Identity</span>
                    </TabsTrigger>
                    <TabsTrigger value="clinical" className="flex items-center gap-2">
                      <Activity className="h-4 w-4" />
                      <span className="hidden sm:inline">Clinical</span>
                    </TabsTrigger>
                    <TabsTrigger value="sample" className="flex items-center gap-2">
                      <Microscope className="h-4 w-4" />
                      <span className="hidden sm:inline">Sample/HIV</span>
                    </TabsTrigger>
                  </TabsList>

                  {/* IDENTITY SECTION */}
                  <TabsContent value="identity" className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="staffName"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Staff Name *</FormLabel>
                            <FormControl>
                              <Input placeholder="Enter staff name" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="state"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>State *</FormLabel>
                            <Select onValueChange={field.onChange} defaultValue={field.value}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select state" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="Maharashtra">Maharashtra</SelectItem>
                                <SelectItem value="Gujarat">Gujarat</SelectItem>
                                <SelectItem value="Madhya Pradesh">Madhya Pradesh</SelectItem>
                                <SelectItem value="Goa">Goa</SelectItem>
                                <SelectItem value="Chandigarh">Chandigarh</SelectItem>
                                <SelectItem value="Mumbai">Mumbai</SelectItem>
                                <SelectItem value="Uttarakhand">Uttarakhand</SelectItem>
                                <SelectItem value="Jammu and Kashmir">Jammu and Kashmir</SelectItem>
                                <SelectItem value="Ladakh">Ladakh</SelectItem>
                                <SelectItem value="Manipur">Manipur</SelectItem>
                                <SelectItem value="Mizoram">Mizoram</SelectItem>
                                <SelectItem value="DD & DNH">DD & DNH</SelectItem>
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
                              <Input placeholder="Enter district" {...field} />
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
                                <SelectTrigger>
                                  <SelectValue placeholder="Select facility" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="Central Jail">Central Jail</SelectItem>
                                <SelectItem value="District Jail">District Jail</SelectItem>
                                <SelectItem value="Sub Jail">Sub Jail</SelectItem>
                                <SelectItem value="Special Jail">Special Jail</SelectItem>
                                <SelectItem value="Open Jail">Open Jail</SelectItem>
                                <SelectItem value="Borstal Jail">Borstal Jail</SelectItem>
                                <SelectItem value="Women Jail">Women Jail</SelectItem>
                                <SelectItem value="Other Jail">Other Jail</SelectItem>
                                <SelectItem value="Shakti Sadan">Shakti Sadan</SelectItem>
                                <SelectItem value="Swadhar Greh">Swadhar Greh</SelectItem>
                                <SelectItem value="Ujjawala Home">Ujjawala Home</SelectItem>
                                <SelectItem value="Nari Niketan">Nari Niketan</SelectItem>
                                <SelectItem value="One Stope Center">One Stope Center</SelectItem>
                                <SelectItem value="Other State Run Home">Other State Run Home</SelectItem>
                                <SelectItem value="Juvenile Homes & CCI">Juvenile Homes & CCI</SelectItem>
                                <SelectItem value="DDRC/DDAC/Pvt. DAC">DDRC/DDAC/Pvt. DAC</SelectItem>
                                <SelectItem value="Others">Others</SelectItem>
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
                                <SelectTrigger>
                                  <SelectValue placeholder="Select type" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {FACILITY_TYPES.map((type) => (
                                  <SelectItem key={type} value={type}>{type}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="screeningDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Screening Date (CH X-ray)</FormLabel>
                            <FormControl>
                              <Input 
                                type="date" 
                                value={field.value ? new Date(field.value).toISOString().split('T')[0] : ''}
                                onChange={(e) => field.onChange(e.target.value ? new Date(e.target.value) : undefined)}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="border-t pt-4 mt-4">
                      <h3 className="font-semibold text-lg mb-4">Patient Details</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <FormField
                          control={form.control}
                          name="inmateName"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Inmate Name *</FormLabel>
                              <FormControl>
                                <Input placeholder="Enter inmate name" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="inmateType"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Inmate Type *</FormLabel>
                              <Select onValueChange={field.onChange} defaultValue={field.value}>
                                <FormControl>
                                  <SelectTrigger>
                                    <SelectValue />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  <SelectItem value="UNDER_TRIAL">Under Trial</SelectItem>
                                  <SelectItem value="CONVICTED">Convicted</SelectItem>
                                  <SelectItem value="OTHER">Other</SelectItem>
                                </SelectContent>
                              </Select>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="fatherHusbandName"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Father/Husband Name</FormLabel>
                              <FormControl>
                                <Input placeholder="Enter name" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="dateOfBirth"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Date of Birth</FormLabel>
                              <FormControl>
                                <Input 
                                  type="date" 
                                  value={field.value ? new Date(field.value).toISOString().split('T')[0] : ''}
                                  onChange={(e) => field.onChange(e.target.value ? new Date(e.target.value) : undefined)}
                                />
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
                                  type="number" 
                                  placeholder="Enter age"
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
                                  <SelectTrigger>
                                    <SelectValue />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  <SelectItem value="MALE">Male</SelectItem>
                                  <SelectItem value="FEMALE">Female</SelectItem>
                                  <SelectItem value="TG">TG</SelectItem>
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
                                <Input placeholder="10-digit number" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="address"
                          render={({ field }) => (
                            <FormItem className="md:col-span-2">
                              <FormLabel>Address</FormLabel>
                              <FormControl>
                                <Input placeholder="Full address" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <Button type="button" onClick={() => setActiveTab("clinical")}>
                        Next: Clinical →
                      </Button>
                    </div>
                  </TabsContent>

                  {/* CLINICAL SECTION */}
                  <TabsContent value="clinical" className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="chestXrayResult"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Chest X-ray Result</FormLabel>
                            <Select onValueChange={field.onChange} defaultValue={field.value}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select result" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="SUSPECTED_TB">Suspected TB CASE</SelectItem>
                                <SelectItem value="ABNORMAL">ABNORMAL</SelectItem>
                                <SelectItem value="NORMAL">NORMAL</SelectItem>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="pastTBHistory"
                        render={({ field }) => (
                          <FormItem className="flex flex-row items-center space-x-3 space-y-0 rounded-md border p-4">
                            <FormControl>
                              <Checkbox
                                checked={field.value}
                                onCheckedChange={field.onChange}
                              />
                            </FormControl>
                            <div className="space-y-1 leading-none">
                              <FormLabel>Past TB History</FormLabel>
                            </div>
                          </FormItem>
                        )}
                      />
                    </div>

                    <FormField
                      control={form.control}
                      name="symptoms"
                      render={() => (
                        <FormItem>
                          <FormLabel>Symptoms (Select all that apply)</FormLabel>
                          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-2">
                            {SYMPTOMS_OPTIONS.map((symptom) => (
                              <FormField
                                key={symptom}
                                control={form.control}
                                name="symptoms"
                                render={({ field }) => (
                                  <FormItem className="flex flex-row items-start space-x-2 space-y-0">
                                    <FormControl>
                                      <Checkbox
                                        checked={field.value?.includes(symptom)}
                                        onCheckedChange={(checked) => {
                                          return checked
                                            ? field.onChange([...(field.value || []), symptom])
                                            : field.onChange(field.value?.filter((val) => val !== symptom))
                                        }}
                                      />
                                    </FormControl>
                                    <FormLabel className="text-sm font-normal cursor-pointer">
                                      {symptom}
                                    </FormLabel>
                                  </FormItem>
                                )}
                              />
                            ))}
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="referralDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Referral Date</FormLabel>
                            <FormControl>
                              <Input 
                                type="date" 
                                value={field.value ? new Date(field.value).toISOString().split('T')[0] : ''}
                                onChange={(e) => field.onChange(e.target.value ? new Date(e.target.value) : undefined)}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="referredFacility"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Referred Facility</FormLabel>
                            <Select onValueChange={field.onChange} defaultValue={field.value}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select facility" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {REFERRED_FACILITIES.map((facility) => (
                                  <SelectItem key={facility} value={facility}>{facility}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="tbDiagnosed"
                        render={({ field }) => (
                          <FormItem className="flex flex-row items-center space-x-3 space-y-0 rounded-md border p-4">
                            <FormControl>
                              <Checkbox
                                checked={field.value}
                                onCheckedChange={field.onChange}
                              />
                            </FormControl>
                            <div className="space-y-1 leading-none">
                              <FormLabel>TB Diagnosed</FormLabel>
                            </div>
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="diagnosisDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Diagnosis Date</FormLabel>
                            <FormControl>
                              <Input 
                                type="date" 
                                value={field.value ? new Date(field.value).toISOString().split('T')[0] : ''}
                                onChange={(e) => field.onChange(e.target.value ? new Date(e.target.value) : undefined)}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="tbType"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>TB Type</FormLabel>
                            <Select onValueChange={field.onChange} defaultValue={field.value}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select type" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="PULMONARY">Pulmonary</SelectItem>
                                <SelectItem value="EXTRAPULMONARY">Extrapulmonary</SelectItem>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="attStartDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>ATT Start Date</FormLabel>
                            <FormControl>
                              <Input 
                                type="date" 
                                value={field.value ? new Date(field.value).toISOString().split('T')[0] : ''}
                                onChange={(e) => field.onChange(e.target.value ? new Date(e.target.value) : undefined)}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="treatmentCompletionDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Treatment Completion Date</FormLabel>
                            <FormControl>
                              <Input 
                                type="date" 
                                value={field.value ? new Date(field.value).toISOString().split('T')[0] : ''}
                                onChange={(e) => field.onChange(e.target.value ? new Date(e.target.value) : undefined)}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="flex justify-between">
                      <Button type="button" variant="outline" onClick={() => setActiveTab("identity")}>
                        ← Back
                      </Button>
                      <Button type="button" onClick={() => setActiveTab("sample")}>
                        Next: Sample/HIV →
                      </Button>
                    </div>
                  </TabsContent>

                  {/* SAMPLE/HIV SECTION */}
                  <TabsContent value="sample" className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="hivStatus"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>HIV Status *</FormLabel>
                            <Select onValueChange={field.onChange} defaultValue={field.value}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="POSITIVE">Positive</SelectItem>
                                <SelectItem value="NEGATIVE">Negative</SelectItem>
                                <SelectItem value="UNKNOWN">Unknown</SelectItem>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="artStatus"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>ART Status</FormLabel>
                            <Select onValueChange={field.onChange} defaultValue={field.value}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select status" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="PRE_ART">Pre ART</SelectItem>
                                <SelectItem value="ON_ART">On ART</SelectItem>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="artNumber"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>ART Number</FormLabel>
                            <FormControl>
                              <Input placeholder="Enter ART number" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="nikshayAbhaId"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>NIKSHAY/ABHA ID</FormLabel>
                            <FormControl>
                              <Input placeholder="Enter ID" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="registrationDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Registration Date</FormLabel>
                            <FormControl>
                              <Input 
                                type="date" 
                                value={field.value ? new Date(field.value).toISOString().split('T')[0] : ''}
                                onChange={(e) => field.onChange(e.target.value ? new Date(e.target.value) : undefined)}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="remarks"
                        render={({ field }) => (
                          <FormItem className="md:col-span-2">
                            <FormLabel>Remarks</FormLabel>
                            <FormControl>
                              <Input placeholder="Additional notes" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="flex justify-between pt-4">
                      <Button type="button" variant="outline" onClick={() => setActiveTab("clinical")}>
                        ← Back
                      </Button>
                      <Button type="submit" disabled={isLoading} className="bg-[#0284c7] hover:bg-[#0369a1]">
                        {isLoading ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Registering...
                          </>
                        ) : (
                          "Register Patient"
                        )}
                      </Button>
                    </div>
                  </TabsContent>
                </Tabs>
              </form>
            </Form>
          </CardContent>
        </Card>
      </motion.div>
    </div>
  )
}
