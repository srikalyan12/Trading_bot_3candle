#!/bin/bash
set -e

echo "=== 1. Updating Ubuntu & Installing Python, Node.js, Nginx ==="
sudo apt update && sudo apt install -y python3-pip python3-venv nodejs npm nginx apache2-utils

echo "=== 2. Setting up Backend Virtual Environment ==="
mkdir -p /root/nifty-bot/backend /root/nifty-bot/frontend
cd /root/nifty-bot/backend
python3 -m venv venv
./venv/bin/pip install --upgrade pip
./venv/bin/pip install fastapi uvicorn pydantic kotakneoapi pandas

echo "=== 3. Building React Frontend ==="
cd /root/nifty-bot/frontend
if [ ! -f "package.json" ]; then
  npm create vite@latest . -- --template react
  npm install
fi
cp /root/nifty-bot/App.jsx /root/nifty-bot/frontend/src/App.jsx
npm run build

echo "=== 4. Creating systemd Auto-Restart Service (niftybot.service) ==="
cat << 'EOF' > /etc/systemd/system/niftybot.service
[Unit]
Description=Nifty 5-Min Cascading Range & Kotak Neo Trading Bot
After=network.target

[Service]
User=root
WorkingDirectory=/root/nifty-bot/backend
Environment="TZ=Asia/Kolkata"
ExecStart=/root/nifty-bot/backend/venv/bin/uvicorn main:app --host 127.0.0.1 --port 8000
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable niftybot
sudo systemctl restart niftybot

echo "=== 5. Configuring Nginx Reverse Proxy + Password Protection ==="
echo "Enter a password for your dashboard login (Username: admin):"
sudo htpasswd -c /etc/nginx/.htpasswd admin

cat << 'EOF' > /etc/nginx/sites-available/niftybot
server {
    listen 80;
    server_name _;

    auth_basic "Nifty Trading Bot";
    auth_basic_user_file /etc/nginx/.htpasswd;

    location / {
        root /root/nifty-bot/frontend/dist;
        try_files $uri /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:8000/api/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }

    location /ws/ {
        proxy_pass http://127.0.0.1:8000/ws/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
    }
}
EOF

sudo ln -sf /etc/nginx/sites-available/niftybot /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl restart nginx

PUBLIC_IP=$(curl -s ifconfig.me)
echo "=========================================================="
echo "DEPLOYMENT COMPLETE!"
echo "1. Whitelist this Static IP in Kotak Neo: $PUBLIC_IP"
echo "2. Open your Dashboard anywhere at: http://$PUBLIC_IP"
echo "=========================================================="
