# EXACT COMMANDS TO RUN IN YOUR TERMINAL

## Run these commands in order:

### 1. Link Vercel Project
```bash
bun x vercel link
```
Follow prompts → Select team → Link to existing or create new project

### 2. View Vercel IDs (copy these for GitHub secrets)
```bash
type .vercel\project.json
```

### 3. Copy Prisma Schema to Clipboard
```bash
type prisma\schema.prisma | clip
```

### 4. Test Local Build (Optional)
```bash
bun run build
```

### 5. Deploy to GitHub
```bash
git add .
git commit -m "fix: deployment pipeline and dependencies"
git push origin main
```

---

## GitHub Secrets to Add

Go to: https://github.com/YOUR_USERNAME/YOUR_REPO/settings/secrets/actions

Click "New repository secret" for each:

1. **DATABASE_URL**
   ```
   postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?schema=public&sslmode=require
   ```

2. **NEXTAUTH_URL**
   ```
   https://your-app.vercel.app
   ```
   (Replace with your actual Vercel URL after first deployment)

3. **NEXTAUTH_SECRET**
   ```
   6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v
   ```

4. **VERCEL_TOKEN**
   - Get from: https://vercel.com/account/tokens
   - Click "Create Token"
   - Copy the token value

5. **VERCEL_ORG_ID**
   - From `.vercel\project.json` (the `orgId` value)

6. **VERCEL_PROJECT_ID**
   - From `.vercel\project.json` (the `projectId` value)

7. **AZURE_VM_HOST**
   ```
   20.244.11.190
   ```

8. **AZURE_VM_USER**
   ```
   azureuser
   ```

9. **AZURE_VM_SSH_KEY**
   - Content of your `.pem` file (entire file including BEGIN/END lines)
   - Format:
   ```
   -----BEGIN RSA PRIVATE KEY-----
   MIIEpAIBAAKCAQEA...
   ...
   -----END RSA PRIVATE KEY-----
   ```

10. **AZURE_VM_SSH_PASSPHRASE**
    - Your SSH key passphrase (if the key is encrypted)
    - Leave empty if no passphrase

11. **PRISMA_SCHEMA**
    - Content of `prisma\schema.prisma` (already copied to clipboard in step 3)

---

## Vercel Environment Variables

Go to: https://vercel.com/dashboard → Your Project → Settings → Environment Variables

Add these 3 variables for ALL environments (Production, Preview, Development):

1. **DATABASE_URL**
   ```
   postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?schema=public&sslmode=require
   ```

2. **NEXTAUTH_URL**
   ```
   https://your-app.vercel.app
   ```

3. **NEXTAUTH_SECRET**
   ```
   6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v
   ```

---

## After Setup

Monitor deployment:
- GitHub Actions: https://github.com/YOUR_USERNAME/YOUR_REPO/actions
- Vercel Dashboard: https://vercel.com/dashboard

Your app will be live at: https://your-project.vercel.app
