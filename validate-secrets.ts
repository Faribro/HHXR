#!/usr/bin/env bun

/**
 * Secret Validation Checklist for GitHub Actions
 * Run: bun run validate-secrets.ts
 */

const requiredSecrets = [
  'DATABASE_URL',
  'NEXTAUTH_URL',
  'NEXTAUTH_SECRET',
  'VERCEL_TOKEN',
  'VERCEL_ORG_ID',
  'VERCEL_PROJECT_ID',
  'AZURE_VM_HOST',
  'AZURE_VM_USER',
  'AZURE_VM_SSH_KEY',
  'AZURE_VM_SSH_PASSPHRASE',
  'PRISMA_SCHEMA'
];

console.log('🔐 GitHub Secrets Validation Checklist\n');
console.log('Required secrets for .github/workflows/deploy.yml:\n');

requiredSecrets.forEach((secret, index) => {
  console.log(`${index + 1}. ${secret}`);
  
  switch(secret) {
    case 'DATABASE_URL':
      console.log('   Format: postgresql://USER:PASSWORD@HOST:5432/DB?schema=public&sslmode=require\n');
      break;
    case 'NEXTAUTH_URL':
      console.log('   Production: https://your-app.vercel.app\n');
      break;
    case 'VERCEL_TOKEN':
      console.log('   Get from: https://vercel.com/account/tokens\n');
      break;
    case 'VERCEL_ORG_ID':
      console.log('   Run: bun x vercel link (see below)\n');
      break;
    case 'VERCEL_PROJECT_ID':
      console.log('   Run: bun x vercel link (see below)\n');
      break;
    case 'AZURE_VM_HOST':
      console.log('   Value: 20.244.11.190\n');
      break;
    case 'AZURE_VM_USER':
      console.log('   Value: azureuser\n');
      break;
    case 'AZURE_VM_SSH_KEY':
      console.log('   Content of your .pem file (entire private key)\n');
      break;
    case 'AZURE_VM_SSH_PASSPHRASE':
      console.log('   Passphrase for SSH key (if encrypted)\n');
      break;
    case 'PRISMA_SCHEMA':
      console.log('   Content of prisma/schema.prisma file\n');
      break;
  }
});

console.log('\n📋 Verification Steps:\n');
console.log('1. Go to: https://github.com/YOUR_USERNAME/YOUR_REPO/settings/secrets/actions');
console.log('2. Click "New repository secret" for each missing secret');
console.log('3. Verify all secrets are added correctly');
console.log('4. Re-run the GitHub Actions workflow\n');
