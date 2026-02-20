import Link from "next/link"
import { Button } from "@/components/ui/button"
import { ShieldAlert } from "lucide-react"

export default function UnauthorizedPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 to-blue-50">
      <div className="text-center">
        <ShieldAlert className="h-24 w-24 text-red-500 mx-auto mb-6" />
        <h1 className="text-4xl font-bold text-slate-900 mb-2">Access Denied</h1>
        <p className="text-slate-600 mb-8">You do not have permission to access this page.</p>
        <Link href="/dashboard/pc">
          <Button className="bg-[#0284c7] hover:bg-[#0369a1]">
            Return to Dashboard
          </Button>
        </Link>
      </div>
    </div>
  )
}
