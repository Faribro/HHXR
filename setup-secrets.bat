@echo off
echo ========================================
echo GitHub Secrets Setup
echo ========================================
echo.
echo Go to: https://github.com/Faribro/HHXR/settings/secrets/actions
echo.
echo Click "New repository secret" for each:
echo.
echo ----------------------------------------
echo 1. VERCEL_ORG_ID
echo ----------------------------------------
echo team_f84pNT3oAzRkqnWyzH2fcAq7 | clip
echo ✓ Copied to clipboard! Paste in GitHub
pause
echo.
echo ----------------------------------------
echo 2. VERCEL_PROJECT_ID
echo ----------------------------------------
echo prj_W7Z8ibGf7r0Xp7eK83gn0vtxbubd | clip
echo ✓ Copied to clipboard! Paste in GitHub
pause
echo.
echo ----------------------------------------
echo 3. DATABASE_URL
echo ----------------------------------------
echo postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?schema=public^&sslmode=require | clip
echo ✓ Copied to clipboard! Paste in GitHub
pause
echo.
echo ----------------------------------------
echo 4. NEXTAUTH_URL
echo ----------------------------------------
echo https://hhxr-tb-app.vercel.app | clip
echo ✓ Copied to clipboard! Paste in GitHub
pause
echo.
echo ----------------------------------------
echo 5. NEXTAUTH_SECRET
echo ----------------------------------------
echo 6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v | clip
echo ✓ Copied to clipboard! Paste in GitHub
pause
echo.
echo ----------------------------------------
echo 6. AZURE_VM_HOST
echo ----------------------------------------
echo 20.244.11.190 | clip
echo ✓ Copied to clipboard! Paste in GitHub
pause
echo.
echo ----------------------------------------
echo 7. AZURE_VM_USER
echo ----------------------------------------
echo azureuser | clip
echo ✓ Copied to clipboard! Paste in GitHub
pause
echo.
echo ----------------------------------------
echo 8. VERCEL_TOKEN
echo ----------------------------------------
echo Get from: https://vercel.com/account/tokens
start https://vercel.com/account/tokens
echo Create token, copy it, then paste in GitHub
pause
echo.
echo ----------------------------------------
echo 9. AZURE_VM_SSH_KEY
echo ----------------------------------------
echo Paste your .pem file path and press Enter:
set /p PEMFILE=
if exist "%PEMFILE%" (
    type "%PEMFILE%" | clip
    echo ✓ Copied to clipboard! Paste in GitHub
) else (
    echo File not found. Copy .pem content manually
)
pause
echo.
echo ----------------------------------------
echo 10. AZURE_VM_SSH_PASSPHRASE
echo ----------------------------------------
echo Enter passphrase or leave empty if none
pause
echo.
echo ----------------------------------------
echo 11. PRISMA_SCHEMA
echo ----------------------------------------
type prisma\schema.prisma | clip
echo ✓ Copied to clipboard! Paste in GitHub
pause
echo.
echo ========================================
echo ✅ All secrets ready!
echo ========================================
echo.
echo Now test CI/CD:
echo   git add .
echo   git commit -m "test: CI/CD pipeline"
echo   git push origin main
echo.
pause
