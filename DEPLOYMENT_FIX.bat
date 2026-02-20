@echo off
REM HHXR Deployment Fix Script
REM Run this script to fix all deployment issues

echo ========================================
echo HHXR TB Industrial Engine V18
echo Deployment Fix Script
echo ========================================
echo.

echo [1/6] Cleaning dependencies...
rmdir /s /q node_modules 2>nul
del bun.lock 2>nul

echo [2/6] Installing dependencies with correct versions...
bun install

echo [3/6] Generating Prisma Client...
bunx prisma generate

echo [4/6] Linking Vercel project...
echo.
echo IMPORTANT: Follow the prompts to link your Vercel project
echo - Select your Vercel scope (team/personal)
echo - Link to existing project or create new one
echo - This will generate .vercel/project.json with ORG_ID and PROJECT_ID
echo.
pause
bun x vercel link

echo.
echo [5/6] Extracting Vercel IDs...
if exist .vercel\project.json (
    echo.
    echo ✅ Vercel project linked successfully!
    echo.
    echo Copy these values to GitHub Secrets:
    echo.
    type .vercel\project.json
    echo.
) else (
    echo ❌ Vercel link failed. Run manually: bun x vercel link
)

echo [6/6] Running secret validation...
bun run validate-secrets.ts

echo.
echo ========================================
echo Next Steps:
echo ========================================
echo 1. Copy VERCEL_ORG_ID and VERCEL_PROJECT_ID from above
echo 2. Add all secrets to GitHub: https://github.com/YOUR_USERNAME/YOUR_REPO/settings/secrets/actions
echo 3. Get VERCEL_TOKEN from: https://vercel.com/account/tokens
echo 4. Add PRISMA_SCHEMA secret (copy content of prisma\schema.prisma)
echo 5. Push to GitHub to trigger deployment
echo.
echo For Azure VM SSH:
echo - AZURE_VM_HOST: 20.244.11.190
echo - AZURE_VM_USER: azureuser
echo - AZURE_VM_SSH_KEY: Content of your .pem file
echo ========================================
echo.
pause
