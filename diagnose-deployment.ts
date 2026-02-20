#!/usr/bin/env bun

/**
 * HHXR Deployment Diagnostic Tool
 * Checks all deployment prerequisites
 */

import { existsSync, readFileSync } from "fs"
import { join } from "path"

console.log("🔍 HHXR Deployment Diagnostic\n")
console.log("=" .repeat(60))

// Check 1: Vercel Configuration
console.log("\n1️⃣  Vercel Configuration")
const vercelDir = join(process.cwd(), ".vercel")
const vercelProjectFile = join(vercelDir, "project.json")

if (existsSync(vercelProjectFile)) {
  const config = JSON.parse(readFileSync(vercelProjectFile, "utf-8"))
  console.log("   ✅ Vercel linked")
  console.log(`   Org ID: ${config.orgId}`)
  console.log(`   Project ID: ${config.projectId}`)
} else {
  console.log("   ❌ Vercel not linked")
  console.log("   Run: bun x vercel link")
}

// Check 2: Environment Files
console.log("\n2️⃣  Environment Configuration")
const envFile = join(process.cwd(), ".env")
if (existsSync(envFile)) {
  const env = readFileSync(envFile, "utf-8")
  console.log("   ✅ .env exists")
  console.log(`   DATABASE_URL: ${env.includes("20.244.11.190") ? "✅" : "❌"} Azure IP`)
  console.log(`   NEXTAUTH_SECRET: ${env.includes("NEXTAUTH_SECRET") ? "✅" : "❌"}`)
} else {
  console.log("   ❌ .env missing")
}

// Check 3: Prisma Setup
console.log("\n3️⃣  Prisma Configuration")
const prismaSchema = join(process.cwd(), "prisma", "schema.prisma")
const prismaClient = join(process.cwd(), "node_modules", "@prisma", "client")

if (existsSync(prismaSchema)) {
  console.log("   ✅ schema.prisma exists")
} else {
  console.log("   ❌ schema.prisma missing")
}

if (existsSync(prismaClient)) {
  console.log("   ✅ Prisma Client generated")
} else {
  console.log("   ❌ Prisma Client not generated")
  console.log("   Run: bunx prisma generate")
}

// Check 4: SSH Key
console.log("\n4️⃣  Azure VM SSH Key")
const sshKey = "C:\\Users\\farid\\.ssh\\prisionvm_key.pem"
if (existsSync(sshKey)) {
  console.log("   ✅ SSH key exists")
  console.log(`   Path: ${sshKey}`)
} else {
  console.log("   ❌ SSH key not found")
}

// Check 5: GitHub Workflow
console.log("\n5️⃣  GitHub Actions Workflow")
const workflow = join(process.cwd(), ".github", "workflows", "deploy.yml")
if (existsSync(workflow)) {
  const content = readFileSync(workflow, "utf-8")
  console.log("   ✅ deploy.yml exists")
  console.log(`   Uses Bun: ${content.includes("bun x vercel") ? "✅" : "❌"}`)
  console.log(`   SSH Action: ${content.includes("appleboy/ssh-action") ? "✅" : "❌"}`)
  console.log(`   Azure IP: ${content.includes("20.244.11.190") ? "✅" : "❌"}`)
} else {
  console.log("   ❌ deploy.yml missing")
}

// Check 6: vercel.json
console.log("\n6️⃣  Vercel Build Configuration")
const vercelJson = join(process.cwd(), "vercel.json")
if (existsSync(vercelJson)) {
  console.log("   ✅ vercel.json exists")
} else {
  console.log("   ❌ vercel.json missing (build may fail)")
}

// Summary
console.log("\n" + "=".repeat(60))
console.log("\n📝 Next Steps:")
console.log("   1. Run: bun x vercel link")
console.log("   2. Run: cat .vercel/project.json")
console.log("   3. Add VERCEL_ORG_ID and VERCEL_PROJECT_ID to GitHub Secrets")
console.log("   4. Add AZURE_VM_SSH_KEY to GitHub Secrets")
console.log("   5. Run: bun x vercel --prod")
console.log("   6. Push to GitHub: git push origin main")
console.log("\n🔗 GitHub Secrets: https://github.com/YOUR_USERNAME/TB_APP/settings/secrets/actions")
