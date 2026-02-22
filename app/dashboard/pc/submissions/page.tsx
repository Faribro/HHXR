import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { ClipboardX } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import SubmissionsFilter from '@/components/SubmissionsFilter'

function getStatusBadge(patient: any) {
  if (patient.tbDiagnosed && patient.attStartDate) {
    return <Badge className="bg-green-100 text-green-800">On ATT</Badge>
  }
  if (patient.tbDiagnosed) {
    return <Badge className="bg-orange-100 text-orange-800">TB Diagnosed</Badge>
  }
  if (patient.chestXrayResult) {
    return <Badge className="bg-blue-100 text-blue-800">Screened</Badge>
  }
  return <Badge className="bg-gray-100 text-gray-800">Initial</Badge>
}

export default async function SubmissionsPage({ 
  searchParams 
}: { 
  searchParams: Promise<{ q?: string, status?: string }> 
}) {
  const session = await getServerSession(authOptions)
  
  if (!session?.user?.id) {
    redirect('/login')
  }

  const params = await searchParams
  const whereClause: any = {
    createdBy: session.user.id
  }

  // Search filter
  if (params.q) {
    whereClause.OR = [
      { inmateName: { contains: params.q, mode: 'insensitive' } },
      { uniqueId: { contains: params.q, mode: 'insensitive' } }
    ]
  }

  // Status filter
  if (params.status) {
    switch (params.status) {
      case 'Screened':
        whereClause.chestXrayResult = { not: null }
        whereClause.tbDiagnosed = false
        break
      case 'TB Diagnosed':
        whereClause.tbDiagnosed = true
        whereClause.attStartDate = null
        break
      case 'On ATT':
        whereClause.tbDiagnosed = true
        whereClause.attStartDate = { not: null }
        break
    }
  }

  const patients = await prisma.patient.findMany({
    where: whereClause,
    orderBy: {
      createdAt: 'desc'
    }
  })

  if (patients.length === 0) {
    return (
      <div className="p-6">
        <h1 className="text-2xl font-bold text-gray-900 mb-6">My Submissions</h1>
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <ClipboardX className="h-16 w-16 text-gray-400 mb-4" />
          <h3 className="text-lg font-medium text-gray-900 mb-2">No submissions yet</h3>
          <p className="text-gray-600">Start your first intake from the Home tab.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">My Submissions</h1>
      <SubmissionsFilter />
      <div className="space-y-4">
        {patients.map((patient) => (
          <Card key={patient.id} className="border border-gray-200">
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between">
                <CardTitle className="text-lg font-semibold text-gray-900">
                  {patient.inmateName}
                </CardTitle>
                {getStatusBadge(patient)}
              </div>
              <p className="font-mono text-sm text-blue-600 font-medium">
                {patient.uniqueId}
              </p>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Facility:</span>
                  <span className="font-medium text-gray-900">{patient.facilityName}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Screening Date:</span>
                  <span className="font-medium text-gray-900">
                    {patient.screeningDate 
                      ? new Date(patient.screeningDate).toLocaleDateString()
                      : 'Not set'
                    }
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Submitted:</span>
                  <span className="font-medium text-gray-900">
                    {new Date(patient.createdAt).toLocaleDateString()}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}