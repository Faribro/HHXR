@echo off
echo ========================================
echo HHXR - TB Industrial Engine V18 Setup
echo ========================================
echo.

echo [1/6] Installing dependencies with Bun...
call bun install
if %errorlevel% neq 0 (
    echo ERROR: Dependency installation failed
    exit /b 1
)
echo.

echo [2/6] Generating Prisma Client...
call bunx prisma generate
if %errorlevel% neq 0 (
    echo ERROR: Prisma generation failed
    exit /b 1
)
echo.

echo [3/6] Initializing Git repository...
git init
git add .
git commit -m "feat: Initialize HHXR V18 with Next.js 14, Bun, Prisma, NextAuth, and CI/CD"
echo.

echo [4/6] Adding remote repository...
git remote add origin https://github.com/Faribro/HHXR.git
echo.

echo [5/6] Creating main branch...
git branch -M main
echo.

echo [6/6] Pushing to GitHub...
git push -u origin main
echo.

echo ========================================
echo Setup Complete!
echo ========================================
echo.
echo Next steps:
echo 1. Update DATABASE_URL in .env with your Azure PostgreSQL credentials
echo 2. Run: bunx prisma migrate dev --name init
echo 3. Add GitHub Secrets for CI/CD deployment
echo 4. Run: bun dev
echo.
