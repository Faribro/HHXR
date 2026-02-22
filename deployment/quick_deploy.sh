#!/bin/bash

# HHXR TB - Quick SSH Deployment to Azure VM
# IP: 20.192.11.166

echo "🚀 Deploying HHXR TB to Azure VM..."

# Upload deployment files
scp -i "C:\Users\farid\.ssh\prisionvm_key.pem" -r deployment/ azureuser@20.192.11.166:/tmp/

# SSH and run deployment
ssh -i "C:\Users\farid\.ssh\prisionvm_key.pem" azureuser@20.192.11.166 << 'EOF'
cd /tmp/deployment
chmod +x *.sh
sudo ./deploy.sh
EOF

echo "✅ Deployment complete!"
echo "🌐 Access: https://hhxr-tb.duckdns.org"