# Hướng dẫn cấu hình Nginx + HTTPS để truy cập Dashboard bằng điện thoại

## 1. Tạo `ADMIN_PASSWORD_HASH` trên máy local hoặc VPS

Chạy lệnh sau (nhập mật khẩu qua `stdin` để không lưu mật khẩu vào lịch sử shell):

```bash
printf '%s' 'MAT_KHAU_CUA_BAN' | pnpm admin hash-password
```

Lệnh sẽ in ra dòng `ADMIN_PASSWORD_HASH=scrypt$...`. Copy dòng này dán vào file `.env` trên VPS (`/opt/zalo-ai-agent/.env`).
> Lưu ý: Nếu thiếu `ADMIN_PASSWORD_HASH` trong `.env`, server sẽ từ chối khởi động dashboard.

## 2. Build frontend trên VPS

```bash
cd /opt/zalo-ai-agent
pnpm --filter @zalo/web build
```

## 3. Cài đặt Nginx & Certbot (Ubuntu/Debian)

```bash
sudo apt update
sudo apt install -y nginx certbot python3-certbot-nginx
```

Copy file cấu hình và sửa `bot.example.com` thành tên miền của bạn:

```bash
sudo cp /opt/zalo-ai-agent/deploy/nginx-zalo-dashboard.conf /etc/nginx/sites-available/zalo-dashboard
sudo nano /etc/nginx/sites-available/zalo-dashboard
sudo ln -sf /etc/nginx/sites-available/zalo-dashboard /etc/nginx/sites-enabled/zalo-dashboard
```

Cấp chứng chỉ HTTPS bằng Let's Encrypt:

```bash
sudo certbot --nginx -d bot.example.com
sudo nginx -t && sudo systemctl reload nginx
```

## 4. Truy cập trên điện thoại

Mở trình duyệt trên điện thoại và truy cập `https://bot.example.com`.
- Cookie phiên đăng nhập được gắn cờ `HttpOnly`, `Secure` (khi qua HTTPS) và `SameSite=Strict`.
- Backend Fastify vẫn chỉ lắng nghe nội bộ `127.0.0.1:3000`, không mở cổng trực tiếp ra Internet.
