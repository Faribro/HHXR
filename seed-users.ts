import { PrismaClient } from '@prisma/client'
import { hash } from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  const password = await hash('Alliance@123', 10)

  const users = [
    { email: 'pc@alliance.in', role: 'PC', password },
    { email: 'me@alliance.in', role: 'ME', password },
    { email: 'pm@alliance.in', role: 'PM', password },
    { email: 'spm@alliance.in', role: 'SPM', password },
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
