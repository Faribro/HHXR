# PRODUCTION CUTOVER GUIDE
# hhxr-tb.duckdns.org deployment

## 1. VERCEL ENVIRONMENT VARIABLES

### Required Variables:
DATABASE_URL="prisma://accelerate.prisma-data.net/?api_key=YOUR_ACCELERATE_API_KEY"
DIRECT_DATABASE_URL="postgresql://azureuser:Alliance1221@20.244.11.190:5432/prison_db?schema=public&sslmode=require"
NEXTAUTH_URL="https://hhxr-tb.duckdns.org"
NEXTAUTH_SECRET="6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v"

## 2. DOMAIN CONFIGURATION

### Vercel Dashboard > Domains:
- Add custom domain: hhxr-tb.duckdns.org
- Configure DNS: CNAME hhxr-tb.duckdns.org -> cname.vercel-dns.com

## 3. DEPLOYMENT COMMANDS

### Deploy with custom domain:
bunx vercel --prod --alias hhxr-tb.duckdns.org

### Verify deployment:
curl -I https://hhxr-tb.duckdns.org/api/test-db