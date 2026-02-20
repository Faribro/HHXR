import { PrismaClient } from '@prisma/client'
import { hash } from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  const hashedPassword = await hash('Alliance@123', 10)

  const users = [
    { name: 'PC User', email: 'pc@alliance.in', role: 'PC', isApproved: true },
    { name: 'ME User', email: 'me@alliance.in', role: 'ME', isApproved: true },
    { name: 'PM User', email: 'pm@alliance.in', role: 'PM', isApproved: true },
    { name: 'SPM User', email: 'spm@alliance.in', role: 'SPM', isApproved: true },
  ]

  for (const userData of users) {
    await prisma.user.upsert({
      where: { email: userData.email },
      update: { isApproved: true },
      create: { ...userData, hashedPassword },
    })
    console.log(`✅ ${userData.email} (${userData.role})`)
  }

  console.log('\n🎉 Users ready! Password: Alliance@123')
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
