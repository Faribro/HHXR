"use server"

import { revalidatePath } from "next/cache"
import { prisma } from "@/lib/prisma"

export async function approveUser(id: string) {
  await prisma.user.update({
    where: { id },
    data: { isApproved: true },
  })
  
  revalidatePath("/dashboard/spm/approvals")
}
