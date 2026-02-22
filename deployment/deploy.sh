#!/bin/bash

# HHXR TB Surveillance - Complete Azure VM Deployment Script
# Alliance India - Production Setup

set -e

echo "🚀 HHXR TB Surveillance - Azure VM Deployment"
echo "=============================================="

# Configuration
DOMAIN="hhxr-tb"  # Replace with your actual subdomain
EMAIL="faridsayyed1010@gmail.com"
APP_DIR="/opt/hhxr-tb"
DUCKDNS_DIR="/opt/duckdns"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log() {
    echo -e "${GREEN}[$(date '+%Y-%m-%d %H:%M:%S')] $1${NC}"
}

warn() {
    echo -e "${YELLOW}[$(date '+%Y-%m-%d %H:%M:%S')] WARNING: $1${NC}"
}

error() {
    echo -e "${RED}[$(date '+%Y-%m-%d %H:%M:%S')] ERROR: $1${NC}"
    exit 1
}

# 1. System Updates
log "Updating system packages..."
sudo apt update && sudo apt upgrade -y

# 2. Install Required Packages
log "Installing required packages..."
sudo apt install -y nginx certbot python3-certbot-nginx curl git nodejs npm

# 3. Install Bun Runtime
log "Installing Bun runtime..."
curl -fsSL https://bun.sh/install | bash
export PATH="$HOME/.bun/bin:$PATH"
echo 'export PATH="$HOME/.bun/bin:$PATH"' >> ~/.bashrc

# 4. Setup DuckDNS Directory
log "Setting up DuckDNS..."
sudo mkdir -p $DUCKDNS_DIR
sudo cp duckdns_update.sh $DUCKDNS_DIR/update_ip.sh
sudo chmod +x $DUCKDNS_DIR/update_ip.sh

# 5. Test DuckDNS Update
log "Testing DuckDNS update..."
sudo $DUCKDNS_DIR/update_ip.sh

# 6. Setup Crontab for DuckDNS
log "Setting up DuckDNS cron job..."
(crontab -l 2>/dev/null; echo "*/5 * * * * $DUCKDNS_DIR/update_ip.sh >/dev/null 2>&1") | crontab -

# 7. Configure Nginx
log "Configuring Nginx..."
sudo cp nginx-hhxr-tb.conf /etc/nginx/sites-available/hhxr-tb
sudo ln -sf /etc/nginx/sites-available/hhxr-tb /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default

# 8. Test Nginx Configuration
log "Testing Nginx configuration..."
sudo nginx -t

# 9. Start Nginx
log "Starting Nginx..."
sudo systemctl enable nginx
sudo systemctl restart nginx

# 10. Setup SSL with Certbot
log "Setting up SSL certificate..."
sudo certbot --nginx -d ${DOMAIN}.duckdns.org --email $EMAIL --agree-tos --non-interactive --redirect

# 11. Setup Auto-renewal
log "Setting up SSL auto-renewal..."
sudo systemctl enable certbot.timer
sudo systemctl start certbot.timer

# 12. Clone and Setup Application
log "Setting up HHXR TB application..."
sudo mkdir -p $APP_DIR
cd $APP_DIR

# If running from deployment directory, copy files
if [ -f "../package.json" ]; then
    sudo cp -r ../* .
else
    # Clone from repository if needed
    warn "Application files not found locally. Please upload your application files to $APP_DIR"
fi

# 13. Install Dependencies and Build
if [ -f "package.json" ]; then
    log "Installing application dependencies..."
    bun install
    
    log "Building application..."
    bun run build
fi

# 14. Setup PM2 for Process Management
log "Installing and configuring PM2..."
sudo npm install -g pm2

# Create PM2 ecosystem file
cat > ecosystem.config.js << EOF
module.exports = {
  apps: [{
    name: 'hhxr-tb-app',
    script: 'bun',
    args: 'start',
    cwd: '$APP_DIR',
    instances: 1,
    autorestart: true,
    watch: false,
    max_memory_restart: '1G',
    env: {
      NODE_ENV: 'production',
      PORT: 3000,
      NEXTAUTH_URL: 'https://${DOMAIN}.duckdns.org'
    }
  }]
}
EOF

# 15. Start Application with PM2
if [ -f "package.json" ]; then
    log "Starting application with PM2..."
    pm2 start ecosystem.config.js
    pm2 save
    pm2 startup
fi

# 16. Setup Firewall
log "Configuring firewall..."
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable

# 17. Final Status Check
log "Performing final status checks..."
echo ""
echo "🔍 Service Status:"
echo "=================="
sudo systemctl status nginx --no-pager -l
echo ""
sudo systemctl status certbot.timer --no-pager -l
echo ""
pm2 status

echo ""
echo "🎉 Deployment Complete!"
echo "======================"
echo "Domain: https://${DOMAIN}.duckdns.org"
echo "SSL Certificate: ✅ Installed"
echo "DuckDNS Updates: ✅ Every 5 minutes"
echo "Application: ✅ Running on PM2"
echo ""
echo "📋 Next Steps:"
echo "1. Update your .env file with production values"
echo "2. Test the application at https://${DOMAIN}.duckdns.org"
echo "3. Monitor logs: pm2 logs hhxr-tb-app"
echo "4. Check DuckDNS logs: tail -f /var/log/duckdns.log"