@echo off
REM Helper script to copy Prisma schema to clipboard for GitHub secret

echo Copying Prisma schema to clipboard...
echo.

type prisma\schema.prisma | clip

echo ✅ Prisma schema copied to clipboard!
echo.
echo Now:
echo 1. Go to GitHub → Settings → Secrets → Actions
echo 2. Click "New repository secret"
echo 3. Name: PRISMA_SCHEMA
echo 4. Value: Paste (Ctrl+V)
echo 5. Click "Add secret"
echo.
pause
