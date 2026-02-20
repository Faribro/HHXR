"use client"

import { useTransition } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { CheckCircle, Loader2 } from "lucide-react"
import { approveUser } from "./actions"

interface User {
  id: string
  name: string
  email: string
  role: string
  createdAt: Date
}

export function ApprovalCard({ user }: { user: User }) {
  const [isPending, startTransition] = useTransition()

  const handleApprove = () => {
    startTransition(async () => {
      await approveUser(user.id)
    })
  }

  return (
    <Card className="border-l-4 border-l-[#0284c7] shadow-md hover:shadow-lg transition-shadow">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center justify-between">
          <div>
            <span className="text-xl font-semibold text-slate-900">{user.name}</span>
            <span className="ml-3 px-3 py-1 bg-blue-100 text-[#0284c7] text-sm font-medium rounded-full">
              {user.role}
            </span>
          </div>
          <Button
            onClick={handleApprove}
            disabled={isPending}
            className="bg-[#0284c7] hover:bg-[#0369a1]"
          >
            {isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Approving...
              </>
            ) : (
              <>
                <CheckCircle className="mr-2 h-4 w-4" />
                Approve
              </>
            )}
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-slate-500 font-medium">Email</p>
            <p className="text-slate-900">{user.email}</p>
          </div>
          <div>
            <p className="text-slate-500 font-medium">Signup Date</p>
            <p className="text-slate-900">
              {new Date(user.createdAt).toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
