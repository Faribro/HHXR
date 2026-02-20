@echo off
REM Add GitHub Secrets for CI/CD

echo Installing GitHub CLI if needed...
where gh >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo ERROR: GitHub CLI not installed
    echo Install from: https://cli.github.com/
    pause
    exit /b 1
)

echo.
echo Adding GitHub Secrets...
echo.

REM Vercel secrets
gh secret set VERCEL_ORG_ID -b"team_f84pNT3oAzRkqnWyzH2fcAq7"
gh secret set VERCEL_PROJECT_ID -b"prj_W7Z8ibGf7r0Xp7eK83gn0vtxbubd"

REM Database
gh secret set DATABASE_URL -b"postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?schema=public&sslmode=require"

REM Auth
gh secret set NEXTAUTH_URL -b"https://hhxr-tb-app.vercel.app"
gh secret set NEXTAUTH_SECRET -b"6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v"

REM Azure VM
gh secret set AZURE_VM_HOST -b"20.244.11.190"
gh secret set AZURE_VM_USER -b"azureuser"

echo.
echo ========================================
echo MANUAL STEPS REQUIRED:
echo ========================================
echo.
echo 1. VERCEL_TOKEN:
echo    Get from: https://vercel.com/account/tokens
echo    Run: gh secret set VERCEL_TOKEN
echo    Paste token when prompted
echo.
echo 2. AZURE_VM_SSH_KEY:
echo    Run: gh secret set AZURE_VM_SSH_KEY ^< your-key.pem
echo.
echo 3. AZURE_VM_SSH_PASSPHRASE:
echo    Run: gh secret set AZURE_VM_SSH_PASSPHRASE
echo    Enter passphrase when prompted
echo.
echo 4. PRISMA_SCHEMA:
echo    Run: type prisma\schema.prisma ^| gh secret set PRISMA_SCHEMA
echo.
pause
