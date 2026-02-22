#!/bin/bash

echo "🏛️ TB Infrastructure Check - Database Verification"
echo "=================================================="

# Check if we're in the correct directory
if [ ! -f "prisma/schema.prisma" ]; then
    echo "❌ Error: Run this script from the TB_APP root directory"
    exit 1
fi

echo "📊 Checking OTP Table..."
echo "SELECT COUNT(*) as total_otps, COUNT(CASE WHEN used = false THEN 1 END) as active_otps FROM \"OTPCode\";" | bunx prisma db execute --stdin

echo ""
echo "📱 Recent OTP Codes (Last 5):"
echo "SELECT phone, code, \"expiresAt\", used, \"createdAt\" FROM \"OTPCode\" ORDER BY \"createdAt\" DESC LIMIT 5;" | bunx prisma db execute --stdin

echo ""
echo "🔐 Neural Authenticator Data:"
echo "SELECT \"userId\", \"credentialDeviceType\", \"createdAt\" FROM \"Authenticator\" LIMIT 5;" | bunx prisma db execute --stdin

echo ""
echo "👥 User Statistics:"
echo "SELECT role, COUNT(*) as count FROM \"User\" GROUP BY role;" | bunx prisma db execute --stdin

echo ""
echo "✅ Database verification complete!"