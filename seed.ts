import { PrismaClient, Role } from '@prisma/client'
import { hash } from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  const password = await hash('Alliance@123', 10)

  const users = [
    { name: 'PC User', email: 'pc@alliance.in', phone: '9876543210', role: 'PC' as Role, isApproved: true },
    { name: 'ME User', email: 'me@alliance.in', phone: '9876543211', role: 'ME' as Role, isApproved: true },
    { name: 'PM User', email: 'pm@alliance.in', phone: '9876543212', role: 'PM' as Role, isApproved: true },
    { name: 'SPM User', email: 'spm@alliance.in', phone: '9876543213', role: 'SPM' as Role, isApproved: true },
  ]

  for (const userData of users) {
    await prisma.user.upsert({
      where: { email: userData.email },
      update: { isApproved: true },
      create: { ...userData, password },
    })
    console.log(`✅ ${userData.email} (${userData.role})`)
  }

  console.log('\n🎉 Users ready! Password: Alliance@123')
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
