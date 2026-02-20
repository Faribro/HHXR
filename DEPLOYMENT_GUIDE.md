# HHXR Deployment Fix - Quick Reference

## Issues Fixed

1. ✅ **tailwind-merge version** - Updated to ^2.7.0
2. ✅ **Prisma shadow database** - Removed (Azure user lacks CREATE DATABASE permission)
3. ✅ **CI/CD pipeline** - Corrected with proper secret handling
4. ✅ **Vercel build** - Added skip flags for database checks

---

## Terminal Commands (Run in Order)

### Step 1: Fix Dependencies
```bash
bun install
```

### Step 2: Generate Prisma Client
```bash
bunx prisma generate
```

### Step 3: Run Migrations Locally (Optional Test)
```bash
bunx prisma migrate dev --name init
```

### Step 4: Link Vercel Project
```bash
bun x vercel link
```
**Follow prompts:**
- Select your Vercel account/team
- Link to existing project or create new
- This creates `.vercel/project.json` with ORG_ID and PROJECT_ID

### Step 5: Get Vercel IDs
```bash
type .vercel\project.json
```
Copy `orgId` and `projectId` values.

### Step 6: Validate Secrets
```bash
bun run validate-secrets.ts
```

---

## GitHub Secrets Required

Add these at: `https://github.com/YOUR_USERNAME/YOUR_REPO/settings/secrets/actions`

| Secret Name | Value | Where to Get |
|-------------|-------|--------------|
| `DATABASE_URL` | `postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?schema=public&sslmode=require` | Your .env file |
| `NEXTAUTH_URL` | `https://your-app.vercel.app` | Your Vercel deployment URL |
| `NEXTAUTH_SECRET` | `6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v` | Your .env file |
| `VERCEL_TOKEN` | Get from Vercel | https://vercel.com/account/tokens |
| `VERCEL_ORG_ID` | From `.vercel/project.json` | Run `bun x vercel link` |
| `VERCEL_PROJECT_ID` | From `.vercel/project.json` | Run `bun x vercel link` |
| `AZURE_VM_HOST` | `20.244.11.190` | Your Azure VM IP |
| `AZURE_VM_USER` | `azureuser` | Your Azure VM username |
| `AZURE_VM_SSH_KEY` | Content of `.pem` file | Your SSH private key (entire file) |
| `AZURE_VM_SSH_PASSPHRASE` | Your passphrase | If SSH key is encrypted |
| `PRISMA_SCHEMA` | Content of `prisma/schema.prisma` | Copy entire schema file |

---

## SSH Key Format for GitHub Secret

Your `AZURE_VM_SSH_KEY` should look like:
```
-----BEGIN RSA PRIVATE KEY-----
MIIEpAIBAAKCAQEA...
(multiple lines)
...
-----END RSA PRIVATE KEY-----
```

Copy the **entire content** including BEGIN/END lines.

---

## Vercel Environment Variables

Add these in Vercel Dashboard → Settings → Environment Variables:

- `DATABASE_URL`
- `NEXTAUTH_URL` (use production URL)
- `NEXTAUTH_SECRET`

---

## Testing Deployment

1. **Commit and push:**
```bash
git add .
git commit -m "fix: deployment pipeline and dependencies"
git push origin main
```

2. **Monitor GitHub Actions:**
   - Go to: `https://github.com/YOUR_USERNAME/YOUR_REPO/actions`
   - Watch the "Deploy HHXR" workflow

3. **Check Vercel:**
   - Go to: https://vercel.com/dashboard
   - Verify deployment status

---

## Troubleshooting

### If `bun install` fails:
```bash
rmdir /s /q node_modules
del bun.lock
bun install
```

### If Prisma migration fails:
- Ensure Azure PostgreSQL allows connections from your IP
- Verify credentials in DATABASE_URL
- Check if database `prison_db` exists

### If Vercel deployment fails:
- Verify all environment variables are set in Vercel dashboard
- Check build logs in Vercel
- Ensure VERCEL_TOKEN has correct permissions

### If SSH to Azure VM fails:
- Verify SSH key format (no extra spaces/newlines)
- Test SSH manually: `ssh -i your-key.pem azureuser@20.244.11.190`
- Check Azure VM firewall allows SSH (port 22)

---

## Quick Deploy Script

Run this for automated fix:
```bash
DEPLOYMENT_FIX.bat
```
