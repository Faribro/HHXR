$repo = "Faribro/HHXR"
$ghPath = "bin\gh.exe"

Write-Host "Adding remaining GitHub secrets..." -ForegroundColor Cyan

# 1. VERCEL_TOKEN
Write-Host "`n[1/3] Adding VERCEL_TOKEN..." -ForegroundColor Yellow
& $ghPath secret set VERCEL_TOKEN -b"vcp_0OGeMybCsqrKIJaf0uXllcuDgEsE8dD7poVFoIAj13qqAUxaF72Qq5sn" -R $repo

# 2. AZURE_VM_SSH_KEY
Write-Host "[2/3] Adding AZURE_VM_SSH_KEY..." -ForegroundColor Yellow
Get-Content "C:\Users\farid\.ssh\prisionvm_key.pem" -Raw | & $ghPath secret set AZURE_VM_SSH_KEY -R $repo

# 3. AZURE_VM_SSH_PASSPHRASE
Write-Host "[3/3] Adding AZURE_VM_SSH_PASSPHRASE..." -ForegroundColor Yellow
& $ghPath secret set AZURE_VM_SSH_PASSPHRASE -b"Alliance1221" -R $repo

# Verification
Write-Host "`n✅ All secrets added! Verifying..." -ForegroundColor Green
& $ghPath secret list -R $repo

Write-Host "`n🚀 Ready to deploy! Run:" -ForegroundColor Cyan
Write-Host "git add ." -ForegroundColor White
Write-Host "git commit -m 'ci: complete CI/CD setup'" -ForegroundColor White
Write-Host "git push origin main" -ForegroundColor White
