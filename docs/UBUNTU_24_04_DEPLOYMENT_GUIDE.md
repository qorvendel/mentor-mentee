# Ubuntu Server 24.04 LTS Deployment Guide (KSRCE Digital Mentor–Mentee)

> **Honest verification status:** This guide and the accompanying templates under `deploy/ubuntu/` were prepared on Windows (`Node v24.15.0` / `npm 10.9.9`). **No live Ubuntu 24.04 server, WSL distro, or Docker Linux engine was available during preparation**, so every Linux runtime step below remains **`NOT VERIFIED`** until executed on the college server.

## Target Server Specifications
- **OS:** Ubuntu Server 24.04 LTS
- **Compute / RAM:** 20 CPU threads (allocation TBD), 16 GB RAM
- **Storage:** 100 GB NVMe primary (`/opt/ksrce-mentor`), 2 TB persistent volume (`/srv/ksrce-mentor`)
- **Stack:** Node.js 24, Nginx, HTTPS (Certbot/TLS), PM2 **or** systemd, system Chromium, MongoDB Community Server 8.0 *(disabled by default until Phase 10/11 migration)*

---

## Critical Single-Writer Rule (JSON Storage)
While `MONGODB_PERSISTENCE_ENABLED=false`, local JSON files remain authoritative. You **MUST run exactly one backend process**:
- **PM2:** `instances: 1`, `exec_mode: 'fork'` ([ecosystem.config.cjs](../deploy/ubuntu/ecosystem.config.cjs)) — **never** `cluster` mode.
- **systemd:** single unit ([ksrce-mentor-backend.service](../deploy/ubuntu/ksrce-mentor-backend.service)).
- Stop the backend process before running offline `db:backup` or `db:restore` so `.writer.lock` is free.

---

## Critical Lockfile Rule (`npm ci`)
Always install dependencies from the **repository root** using the root `package-lock.json`:

```bash
cd /opt/ksrce-mentor
npm ci --include=optional
```

> **Do NOT run `cd backend && npm ci`.** `backend/package-lock.json` is stale and retains legacy Windows `file:` paths (`file:../../../../mini projects/New folder`). Root `package-lock.json` has zero Windows `file:` paths and passed `npm ci --dry-run` on Node `v24.15.0`.

---

## 1. System Packages & Node.js 24

```bash
sudo apt update && sudo apt install -y curl ca-certificates gnupg build-essential python3 nginx certbot python3-certbot-nginx ufw logrotate chromium-browser
# Verify Node.js 24 LTS is installed (via NodeSource or nvm system install):
node -v   # Must satisfy engines: ">=24"
npm -v
which chromium || which chromium-browser || which google-chrome
```

*(If `chromium-browser` installs a snap wrapper that breaks headless printing, install Google Chrome `.deb` or Playwright's Chromium binary and point `KSRCE_PDF_CHROME_PATH` in `/etc/ksrce-mentor/backend.env` to the exact executable.)*

*(Native modules: `sharp` ships Linux x64 prebuilds; `sqlite3` is a `devDependency` only — `build-essential` + `python3` are included in case `npm ci` compiles it when devDependencies are installed.)*

---

## 2. Service User & Persistent Storage Layout

```bash
sudo useradd --system --home /opt/ksrce-mentor --shell /usr/sbin/nologin ksrce
sudo mkdir -p /srv/ksrce-mentor/{data,uploads,backups} /var/log/ksrce-mentor /etc/ksrce-mentor
sudo chown -R ksrce:ksrce /srv/ksrce-mentor /var/log/ksrce-mentor
sudo chmod 700 /srv/ksrce-mentor/data /srv/ksrce-mentor/uploads /srv/ksrce-mentor/backups
```

Ensure `/srv/ksrce-mentor` is mounted from the **2 TB persistent volume** in `/etc/fstab` so data, uploads, and backups survive restarts and OS rebuilds.

---

## 3. Environment Configuration (Secrets Out of Repo)

```bash
sudo cp /opt/ksrce-mentor/deploy/ubuntu/env.production.example /etc/ksrce-mentor/backend.env
sudo chown root:ksrce /etc/ksrce-mentor/backend.env
sudo chmod 640 /etc/ksrce-mentor/backend.env
```

Edit `/etc/ksrce-mentor/backend.env` and fill in `JWT_SECRET` (`openssl rand -base64 48`), exact `CLIENT_URL`, `ADMIN_PASSWORD`, `PRINCIPAL_PASSWORD`, and optional `SMTP_*` / `BACKUP_S3_*` / `GEMINI_API_KEY`. Keep `MONGODB_PERSISTENCE_ENABLED=false` until Phase 10/11 approval.

---

## 4. Build (From Repository Root)

```bash
cd /opt/ksrce-mentor
npm ci --include=optional
npm --prefix backend run build
VITE_API_URL=https://mentor.example.ac.in npm --prefix frontend run build:production
```

*(Note: `frontend/scripts/validate-production-env.cjs` fails the build if `VITE_API_URL` is missing, has a path suffix, or uses non-HTTPS on a public hostname.)*

---

## 5. Process Manager (Choose ONE: systemd or PM2)

### Option A — systemd (Recommended)
```bash
sudo cp /opt/ksrce-mentor/deploy/ubuntu/ksrce-mentor-backend.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now ksrce-mentor-backend
sudo systemctl status ksrce-mentor-backend
```

### Option B — PM2
```bash
sudo npm install -g pm2
pm2 start /opt/ksrce-mentor/deploy/ubuntu/ecosystem.config.cjs
pm2 save
pm2 startup systemd
```

---

## 6. Nginx, HTTPS & Firewall

```bash
sudo cp /opt/ksrce-mentor/deploy/ubuntu/nginx-ksrce-mentor.conf /etc/nginx/sites-available/ksrce-mentor
# Update server_name and certificate paths before enabling
sudo ln -s /etc/nginx/sites-available/ksrce-mentor /etc/nginx/sites-enabled/ksrce-mentor
sudo nginx -t && sudo systemctl reload nginx

# Firewall: expose SSH, HTTP, HTTPS only — NEVER port 5050 or 27017 externally
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw deny 5050/tcp
sudo ufw deny 27017/tcp
sudo ufw enable

# Obtain TLS certificate via Certbot
sudo certbot --nginx -d mentor.example.ac.in
```

Add log rotation at `/etc/logrotate.d/ksrce-mentor` for `/var/log/ksrce-mentor/*.log` (`daily`, `rotate 14`, `compress`, `copytruncate`, `missingok`).

---

## 7. Backup & Restore Procedures

### Offline Consistent Backup (Stop backend first)
```bash
sudo systemctl stop ksrce-mentor-backend
cd /opt/ksrce-mentor/backend
DATA_DIR=/srv/ksrce-mentor/data UPLOADS_DIR=/srv/ksrce-mentor/uploads \
  npm run db:backup -- --output-root /srv/ksrce-mentor/backups --label nightly
npm run db:verify-backup -- --from /srv/ksrce-mentor/backups/<timestamp>-nightly
sudo systemctl start ksrce-mentor-backend
```

### Off-Server Automated Backup
Configure `BACKUP_INTERVAL_MINUTES` and all five `BACKUP_S3_*` variables in `/etc/ksrce-mentor/backend.env` (see `deploy/ubuntu/env.production.example`), or mirror `/srv/ksrce-mentor/backups` off-server via cron/rclone. Verify one run immediately with `npm --prefix backend run db:backup:schedule-once`.

### Safe Restore (Always dry-run first!)
```bash
sudo systemctl stop ksrce-mentor-backend
cd /opt/ksrce-mentor/backend
npm run db:restore -- --from /srv/ksrce-mentor/backups/<snapshot> \
  --data-dir /srv/ksrce-mentor/data --uploads-dir /srv/ksrce-mentor/uploads --dry-run
# Only after inspecting dry-run output:
npm run db:restore -- --from /srv/ksrce-mentor/backups/<snapshot> \
  --data-dir /srv/ksrce-mentor/data --uploads-dir /srv/ksrce-mentor/uploads --confirm
sudo systemctl start ksrce-mentor-backend
```

---

## 8. Post-Deploy Verification Checklist (`NOT VERIFIED` Until Run on Linux)
- [ ] `npm ci --include=optional` succeeds cleanly from repo root on Ubuntu 24.04
- [ ] `curl -sS https://mentor.example.ac.in/api/health` returns `200` with `storage.healthy: true` and `writer.held: true`
- [ ] `curl -sS http://<server-ip>:5050/api/health` is blocked externally by UFW
- [ ] Unauthenticated `GET /uploads/<file>` returns `401`
- [ ] Only 1 backend process is running (`ps` / `pm2 list` / `systemctl status`)
- [ ] Director creation & reset generate unique random one-time passwords (`mustChangePassword: true`)
- [ ] PDF Official Record Book renders through system Chromium without scratch-dir leaks
- [ ] Backup creation, `db:verify-backup`, and isolated `db:restore --dry-run` succeed
- [ ] Process restart recovery (`systemctl restart ksrce-mentor-backend`) preserves records and uploads
- [ ] 7-role live smoke test + sustained concurrent load test completed
- [ ] **MongoDB 8.0 cutover gate:** clean the `238` orphans / `2` validation errors / `4` embedded HOD `department` objects flagged by `mongodb:migrate:dry-run` and pass `test:mongodb-integration` against staging MongoDB 8.0 before enabling persistence.
