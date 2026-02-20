# Add GitHub Secrets via API
# Run: powershell -ExecutionPolicy Bypass -File add-secrets.ps1

$repo = "Faribro/HHXR"

Write-Host "GitHub Secrets Setup" -ForegroundColor Cyan
Write-Host "=====================`n"

# Check if gh CLI is available
if (Get-Command gh -ErrorAction SilentlyContinue) {
    Write-Host "Using GitHub CLI...`n" -ForegroundColor Green
    
    # Add secrets
    gh secret set VERCEL_ORG_ID -b"team_f84pNT3oAzRkqnWyzH2fcAq7" -R $repo
    gh secret set VERCEL_PROJECT_ID -b"prj_W7Z8ibGf7r0Xp7eK83gn0vtxbubd" -R $repo
    gh secret set DATABASE_URL -b"postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?schema=public&sslmode=require" -R $repo
    gh secret set NEXTAUTH_URL -b"https://hhxr-tb-app.vercel.app" -R $repo
    gh secret set NEXTAUTH_SECRET -b"6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v" -R $repo
    gh secret set AZURE_VM_HOST -b"20.244.11.190" -R $repo
    gh secret set AZURE_VM_USER -b"azureuser" -R $repo
    
    Write-Host "`n✅ Basic secrets added!`n" -ForegroundColor Green
    
    Write-Host "MANUAL STEPS:" -ForegroundColor Yellow
    Write-Host "1. VERCEL_TOKEN - Get from https://vercel.com/account/tokens"
    Write-Host "   Run: gh secret set VERCEL_TOKEN -R $repo`n"
    
    Write-Host "2. AZURE_VM_SSH_KEY - Your .pem file content"
    Write-Host "   Run: Get-Content your-key.pem | gh secret set AZURE_VM_SSH_KEY -R $repo`n"
    
    Write-Host "3. AZURE_VM_SSH_PASSPHRASE (if key is encrypted)"
    Write-Host "   Run: gh secret set AZURE_VM_SSH_PASSPHRASE -R $repo`n"
    
    Write-Host "4. PRISMA_SCHEMA"
    Write-Host "   Run: Get-Content prisma\schema.prisma -Raw | gh secret set PRISMA_SCHEMA -R $repo`n"
    
} else {
    Write-Host "GitHub CLI not found. Install from: https://cli.github.com/`n" -ForegroundColor Red
    Write-Host "OR add secrets manually at:" -ForegroundColor Yellow
    Write-Host "https://github.com/$repo/settings/secrets/actions`n"
    
    Write-Host "Secrets to add:" -ForegroundColor Cyan
    Write-Host "VERCEL_ORG_ID = team_f84pNT3oAzRkqnWyzH2fcAq7"
    Write-Host "VERCEL_PROJECT_ID = prj_W7Z8ibGf7r0Xp7eK83gn0vtxbubd"
    Write-Host "DATABASE_URL = postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?schema=public&sslmode=require"
    Write-Host "NEXTAUTH_URL = https://hhxr-tb-app.vercel.app"
    Write-Host "NEXTAUTH_SECRET = 6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v"
    Write-Host "AZURE_VM_HOST = 20.244.11.190"
    Write-Host "AZURE_VM_USER = azureuser"
    Write-Host "VERCEL_TOKEN = (get from https://vercel.com/account/tokens)"
    Write-Host "AZURE_VM_SSH_KEY = (content of .pem file)"
    Write-Host "AZURE_VM_SSH_PASSPHRASE = (if encrypted)"
    Write-Host "PRISMA_SCHEMA = (content of prisma\schema.prisma)"
}
