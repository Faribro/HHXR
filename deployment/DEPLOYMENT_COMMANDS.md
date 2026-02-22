# HHXR TB Surveillance - Azure VM Deployment Commands
# Alliance India - Quick Reference

## 1. DuckDNS Setup Commands

# Create DuckDNS directory and script
sudo mkdir -p /opt/duckdns
sudo cp duckdns_update.sh /opt/duckdns/update_ip.sh
sudo chmod +x /opt/duckdns/update_ip.sh

# Test DuckDNS update
sudo /opt/duckdns/update_ip.sh

# Add to crontab (runs every 5 minutes)
(crontab -l 2>/dev/null; echo "*/5 * * * * /opt/duckdns/update_ip.sh >/dev/null 2>&1") | crontab -

## 2. Nginx Configuration

# Copy and enable site
sudo cp nginx-hhxr-tb.conf /etc/nginx/sites-available/hhxr-tb
sudo ln -sf /etc/nginx/sites-available/hhxr-tb /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default

# Test and restart Nginx
sudo nginx -t
sudo systemctl restart nginx

## 3. SSL Certificate Setup

# Install certificate (replace hhxr-tb with your subdomain)
sudo certbot --nginx -d hhxr-tb.duckdns.org --email faridsayyed1010@gmail.com --agree-tos --non-interactive --redirect

# Setup auto-renewal
sudo systemctl enable certbot.timer
sudo systemctl start certbot.timer

# Test renewal
sudo certbot renew --dry-run

## 4. Application Deployment

# Install Bun
curl -fsSL https://bun.sh/install | bash
export PATH="$HOME/.bun/bin:$PATH"

# Setup application directory
sudo mkdir -p /opt/hhxr-tb
cd /opt/hhxr-tb

# Install dependencies and build
bun install
bun run build

# Install PM2
sudo npm install -g pm2

# Start application
pm2 start ecosystem.config.js
pm2 save
pm2 startup

## 5. Monitoring Commands

# Check DuckDNS logs
tail -f /var/log/duckdns.log

# Check Nginx logs
sudo tail -f /var/log/nginx/hhxr-tb.access.log
sudo tail -f /var/log/nginx/hhxr-tb.error.log

# Check application logs
pm2 logs hhxr-tb-app

# Check SSL certificate status
sudo certbot certificates

# Check service status
sudo systemctl status nginx
sudo systemctl status certbot.timer
pm2 status

## 6. Firewall Configuration

sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
sudo ufw status

## 7. Troubleshooting Commands

# Restart services
sudo systemctl restart nginx
pm2 restart hhxr-tb-app

# Check DNS resolution
nslookup hhxr-tb.duckdns.org

# Test SSL
curl -I https://hhxr-tb.duckdns.org

# Check port 3000
sudo netstat -tlnp | grep :3000

## 8. Environment Variables

# Production .env location: /opt/hhxr-tb/.env
NEXTAUTH_URL="https://hhxr-tb.duckdns.org"
DATABASE_URL="postgresql://azureuser:Alliance1221@103.216.179.68:5432/prison_db?schema=public&sslmode=require"
NEXTAUTH_SECRET="6f9b8c2d1e5a4f3b7d9c0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v"