import { PrismaClient, Role } from '@prisma/client'
import { hash } from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  const password = await hash('Alliance@123', 10)

  const users = [
    { name: 'PC User', email: 'pc@alliance.in', phone: '9876543210', role: 'PC' as Role, password, isApproved: true },
    { name: 'ME User', email: 'me@alliance.in', phone: '9876543211', role: 'ME' as Role, password, isApproved: true },
    { name: 'PM User', email: 'pm@alliance.in', phone: '9876543212', role: 'PM' as Role, password, isApproved: true },
    { name: 'SPM User', email: 'spm@alliance.in', phone: '9876543213', role: 'SPM' as Role, password, isApproved: true },
  ]

  for (const user of users) {
    await prisma.user.upsert({
      where: { email: user.email },
      update: {},
      create: user,
    })
    console.log(`✅ Created/Updated: ${user.email} (${user.role})`)
  }

  console.log('\n🎉 Test users ready!')
  console.log('📧 Email: pc@alliance.in | me@alliance.in | pm@alliance.in | spm@alliance.in')
  console.log('🔑 Password: Alliance@123')
}

main()
  .catch((e) => {
    console.error('❌ Error:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
