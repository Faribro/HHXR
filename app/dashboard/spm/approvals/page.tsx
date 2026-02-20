import { redirect } from "next/navigation"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { ApprovalCard } from "./approval-card"

export default async function ApprovalsPage() {
  const session = await getServerSession(authOptions)
  
  if (!session || session.user.role !== "SPM") {
    redirect("/unauthorized")
  }

  const pendingUsers = await prisma.user.findMany({
    where: { isApproved: false },
    orderBy: { createdAt: "desc" },
  })

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50">
      <header className="bg-[#0284c7] text-white p-6 shadow-lg">
        <div className="container mx-auto">
          <h1 className="text-3xl font-bold">User Approval Queue</h1>
          <p className="text-blue-100 mt-1">State Program Manager Dashboard</p>
        </div>
      </header>

      <main className="container mx-auto p-8">
        {pendingUsers.length === 0 ? (
          <div className="bg-white rounded-lg shadow-md p-12 text-center">
            <p className="text-slate-600 text-lg">No pending approvals</p>
          </div>
        ) : (
          <div className="grid gap-4">
            {pendingUsers.map((user) => (
              <ApprovalCard key={user.id} user={user} />
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
