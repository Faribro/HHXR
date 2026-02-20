# HHXR Deployment Fix Commands
# Run these commands in order to fix your Vercel deployment

# ============================================================
# STEP 1: Link Vercel Project (Get ORG_ID and PROJECT_ID)
# ============================================================
bun x vercel link

# Follow prompts:
# - Set up and deploy? Yes
# - Which scope? Select your account/team
# - Link to existing project? Yes (or No to create new)
# - Project name: hhxr (or your project name)

# ============================================================
# STEP 2: Get Your Vercel IDs
# ============================================================
# After linking, run:
cat .vercel/project.json

# Copy the "orgId" and "projectId" values
# Add them to GitHub Secrets as:
# - VERCEL_ORG_ID
# - VERCEL_PROJECT_ID

# ============================================================
# STEP 3: Set Environment Variables in Vercel
# ============================================================
bun x vercel env add DATABASE_URL production
# Paste: postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?schema=public&sslmode=require

bun x vercel env add NEXTAUTH_SECRET production
# Paste: 6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v

bun x vercel env add NEXTAUTH_URL production
# Paste: https://YOUR_VERCEL_URL.vercel.app

# ============================================================
# STEP 4: Test Local Build
# ============================================================
bun install
bunx prisma generate
bun run build

# ============================================================
# STEP 5: Manual Deploy to Vercel
# ============================================================
bun x vercel --prod

# ============================================================
# STEP 6: Test Azure VM SSH Connection
# ============================================================
ssh -i C:\Users\farid\.ssh\prisionvm_key.pem azureuser@20.244.11.190 "echo 'SSH Connection Successful'"

# ============================================================
# STEP 7: Verify GitHub Secrets
# ============================================================
bun validate-secrets.ts

# ============================================================
# STEP 8: Push to GitHub to Trigger CI/CD
# ============================================================
git add .
git commit -m "fix: deployment pipeline configuration"
git push origin main

# ============================================================
# TROUBLESHOOTING
# ============================================================

# If Vercel build fails with Prisma error:
# - Ensure vercel.json exists in root
# - Check Vercel dashboard → Settings → Environment Variables

# If SSH fails:
# - Verify .pem key permissions: icacls C:\Users\farid\.ssh\prisionvm_key.pem
# - Test connection manually first

# If GitHub Actions fails:
# - Check Actions tab for detailed logs
# - Verify all secrets are set correctly
# - Ensure AZURE_VM_SSH_KEY includes full key with BEGIN/END lines
