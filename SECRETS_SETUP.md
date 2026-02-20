# ADD GITHUB SECRETS - STEP BY STEP

Open: https://github.com/Faribro/HHXR/settings/secrets/actions

Click "New repository secret" for each below:

---

## 1. VERCEL_ORG_ID
```
team_f84pNT3oAzRkqnWyzH2fcAq7
```

## 2. VERCEL_PROJECT_ID
```
prj_W7Z8ibGf7r0Xp7eK83gn0vtxbubd
```

## 3. DATABASE_URL
```
postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?schema=public&sslmode=require
```

## 4. NEXTAUTH_URL
```
https://hhxr-tb-app.vercel.app
```

## 5. NEXTAUTH_SECRET
```
6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v
```

## 6. AZURE_VM_HOST
```
20.244.11.190
```

## 7. AZURE_VM_USER
```
azureuser
```

## 8. VERCEL_TOKEN
Get from: https://vercel.com/account/tokens
- Click "Create Token"
- Copy the token value

## 9. AZURE_VM_SSH_KEY
Paste entire content of your .pem file

## 10. AZURE_VM_SSH_PASSPHRASE
Your SSH key passphrase (or leave empty)

## 11. PRISMA_SCHEMA
Run in terminal:
```
type prisma\schema.prisma
```
Copy the output

---

## After adding all secrets:

```bash
git add .
git commit -m "test: CI/CD pipeline"
git push origin main
```

Monitor: https://github.com/Faribro/HHXR/actions
