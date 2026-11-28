# Live Development Workflow

This document describes the **only** supported way to run the app while
developing locally. It exists because `npm run build` is a production build: it
writes static files to `frontend/dist` and does **not** update a running browser.
Live updates come from the Vite development server, not from `dist`.

---

## 1. The two processes

| Process | Command | URL | Purpose |
|---|---|---|---|
| Vite dev server (React/TS + HMR) | `npm run dev:frontend` | **http://localhost:3000** | The UI you open in the browser |
| Backend API (Express + `tsx watch`) | `npm run dev:backend` | http://localhost:5050 | API only — it does not serve the UI |

Run both together from the repository root:

```powershell
npm run dev
```

Or run them in two terminals:

```powershell
# Terminal 1
npm run dev:backend

# Terminal 2
npm run dev:frontend
```

Then open:

```text
http://localhost:3000
```

### URLs you must NOT use for live development

| URL | Why it does not live-reload |
|---|---|
| `http://localhost:5050` | Backend API only. It does not serve `frontend/dist`. |
| `frontend/dist/index.html` (`file:///...`) | Static build; module/asset URLs assume a web server. |
| `http://localhost:4173` (`vite preview`) | Serves the production build in `dist`; requires `npm run build` after every edit. |
| Any Render / static-deployment URL | That is a deployed production build. Local edits appear only after build + deploy. |

> Rule of thumb: if the page URL is not **http://localhost:3000** (or the Vite
> port printed in the terminal), HMR cannot update it.

---

## 2. What was wrong (root cause)

1. **The browser was able to stay on a production/static build.** `npm run build`
   only rewrites `frontend/dist`; it never feeds the Vite dev server. A tab open
   on a static build, `vite preview`, `:5050`, or the deployed Render frontend
   keeps showing the old bundle no matter how many successful builds are run.
2. **A production PWA service worker could control a local origin.**
   `frontend/public/sw.js` is cache-first for static assets. If a production
   build (or a preview/static server) was ever opened on `localhost`, that worker
   stayed registered and served cached `index.html` / JS / CSS, so Vite's HMR
   updates were never visible even though the dev server reported them.
3. **The old dev-only unregistration code never ran.** It used
   `import.meta.env.DEV` inside a **classic** inline `<script>` in
   `frontend/index.html`. `import.meta` is a syntax error in classic scripts, so
   the entire block (including the unregister call) was discarded.
4. **Vite could silently move ports.** `strictPort` was not set. If something
   already held `:3000` (for example a static server serving `dist`), Vite
   started on `:3001` while the browser stayed on `:3000` looking at the old
   static app.

Vite's watcher and HMR were **not** disabled. A live edit during verification
produced `[vite] hmr update /src/styles/index.css`.

---

## 3. What was changed to make the workflow safe

- `frontend/vite.config.ts`
  - `server.host: 'localhost'`, `server.port: 3000`, `strictPort: true`
  - `server.hmr: true` (explicit)
  - `server.watch.ignored` excludes `node_modules`, `.git`, `dist`, and
    `dist-test` so production output never triggers dev reloads.
  - `preview.port: 4173`, `strictPort: true`
  - Existing `/api` → `http://localhost:5050` proxy is unchanged.
- `frontend/index.html`
  - The PWA registration block no longer uses `import.meta`, so it is valid in a
    classic script.
  - On `localhost` / `127.0.0.1` / dev ports it unregisters service workers and
    deletes this origin's caches before loading from the network.
  - On real production origins it registers `/sw.js` exactly as before.
- `frontend/public/sw.js`
  - Added a local-origin self-destruct guard: if a production worker is somehow
    installed on a loopback/dev origin, it clears caches and unregisters itself.
  - Production caching behaviour is unchanged on non-local origins.

Application features, business logic, authentication, authorization, API
contracts, and storage are untouched.

---

## 4. One-time cleanup after this change

If the browser already had the stale worker installed, clean it once:

1. Open **http://localhost:3000**.
2. Press `Ctrl + Shift + R` (hard reload).
3. If the page still looks stale: DevTools → **Application** →
   **Service Workers** → **Unregister**, then **Storage** → **Clear site data**.
4. Reload.

Or run this in the DevTools console on `http://localhost:3000`:

```js
navigator.serviceWorker.getRegistrations()
  .then((rs) => Promise.all(rs.map((r) => r.unregister())));
caches.keys()
  .then((keys) => Promise.all(keys.map((k) => caches.delete(k))));
```

After that, edits under `frontend/src` update in place. A full reload is only
needed when you change code that HMR cannot hot-replace (for example some
module-level side effects).

---

## 5. API routing / backend check

`frontend/.env` currently contains:

```dotenv
VITE_API_URL=http://localhost:5050
```

So the browser calls `http://localhost:5050/api/...` directly. The Vite `/api`
proxy is the fallback when `VITE_API_URL` is empty.

Verify the API is the one you think it is:

```powershell
Invoke-RestMethod http://localhost:5050/api/health
```

Expected:

```json
{"status":"ok","database":"connected"}
```

In DevTools → **Network**, API requests should go to either:

- `http://localhost:5050/api/...` (direct `VITE_API_URL`), or
- `http://localhost:3000/api/...` (Vite proxy, when `VITE_API_URL` is empty).

If you see requests going to `https://digital-mentor-mentee.onrender.com`, the
browser is running the deployed frontend, not the local Vite server.

> To use the proxy instead of a direct URL, set `VITE_API_URL=` (empty) in
> `frontend/.env` and restart Vite.

---

## 6. Port conflicts

`strictPort: true` now makes a conflict explicit instead of moving Vite to
another port. Check and clear ports with PowerShell:

```powershell
Get-NetTCPConnection -LocalPort 3000,5050 -State Listen -ErrorAction SilentlyContinue |
  Select-Object LocalAddress, LocalPort, OwningProcess

# If a stale process owns :3000:
Stop-Process -Id <OwningProcess> -Force
```

Do not run `vite preview`, `serve -s dist`, or any other static server on port
3000 while developing.

---

## 7. Production build (not the dev loop)

Only when you intentionally want a production bundle:

```powershell
npm run build
```

That runs the backend TypeScript build and the frontend `tsc && vite build` into
`frontend/dist`. The deployed static host should publish `frontend/dist` (see
`render.yaml`). This is separate from `npm run dev`.
