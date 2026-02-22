#!/bin/bash

# HHXR TB Surveillance - DuckDNS IP Update Script
# Alliance India - Production Deployment

# Configuration
DOMAIN="hhxr-tb"  # Replace with your actual subdomain
TOKEN="4f0a1a5e-c4c0-4304-b681-2682dd1ff3b1"
LOG_FILE="/var/log/duckdns.log"

# Create log directory if it doesn't exist
mkdir -p "$(dirname "$LOG_FILE")"

# Function to log with timestamp
log_message() {
    echo "$(date '+%Y-%m-%d %H:%M:%S') - $1" >> "$LOG_FILE"
}

# Get current public IP
CURRENT_IP=$(curl -s https://ipv4.icanhazip.com/)

if [ -z "$CURRENT_IP" ]; then
    log_message "ERROR: Failed to retrieve current IP address"
    exit 1
fi

# Update DuckDNS
RESPONSE=$(curl -s "https://www.duckdns.org/update?domains=${DOMAIN}&token=${TOKEN}&ip=${CURRENT_IP}")

if [ "$RESPONSE" = "OK" ]; then
    log_message "SUCCESS: IP updated to $CURRENT_IP for ${DOMAIN}.duckdns.org"
else
    log_message "ERROR: Failed to update IP. Response: $RESPONSE"
    exit 1
fi

# Optional: Check if IP actually changed
RESOLVED_IP=$(nslookup "${DOMAIN}.duckdns.org" | grep -A1 "Name:" | tail -1 | awk '{print $2}')
if [ "$RESOLVED_IP" = "$CURRENT_IP" ]; then
    log_message "VERIFIED: DNS resolution matches current IP ($CURRENT_IP)"
else
    log_message "WARNING: DNS resolution ($RESOLVED_IP) doesn't match current IP ($CURRENT_IP)"
fi