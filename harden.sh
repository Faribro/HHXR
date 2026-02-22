#!/bin/bash
# Description: DevSecOps Hardening Script for Azure VM running HHXR TB Surveillance
# MUST RUN AS ROOT

echo "[*] Initiating Zero-Defect Security Hardening for HHXR Production Node..."

# 1. Update Packages
echo "[*] Updating System Packages..."
apt-get update && apt-get upgrade -y

# 2. Configure UFW (Uncomplicated Firewall)
echo "[*] Configuring UFW Rules..."
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
echo "y" | ufw enable

# 3. Secure SSH (Disable Root Login and Password Authentication)
echo "[*] Hardening SSH Configuration..."
sed -i 's/^#*PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config
sed -i 's/^#*PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i 's/^#*X11Forwarding.*/X11Forwarding no/' /etc/ssh/sshd_config

# Restart SSH daemon to apply changes
systemctl restart sshd

echo "[*] Hardening Complete. Machine locked down to defined parameters."
