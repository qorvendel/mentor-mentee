# Dependency Audit Evidence

**Date:** 2025-10-23  
**Tool:** npm 10.9.9, Node.js v24.15.0

## Backend Audit

**Command:** `cd backend && npm audit`

```
6 vulnerabilities (2 moderate, 3 high, 1 critical)

dompurify (<3.2.4 via jspdf 2.5.2): 6 XSS advisories [CRITICAL/HIGH]
sharp (0.34.5): libvips/libheif/librsvg [HIGH]
uuid (<11.1.1 via exceljs 4.4.0): buffer bounds [MODERATE]
```

## Frontend Audit

**Command (all deps):** `cd frontend && npm audit`
```
2 high severity vulnerabilities (devDependencies only)
- source-map-js 1.0.0-1.2.1: event-loop DoS (transitive via vite)
- vite <=6.4.3: launch-editor issues, middleware issues
```

**Command (production only):** `cd frontend && npm audit --omit=dev`
```
found 0 vulnerabilities
```

**Conclusion:** Frontend production dependencies are clean. The 2 high vulnerabilities are in `vite`/`source-map-js`, which are build-time devDependencies and are not shipped to production.

## Summary Table

| Package | Version | Severity | Scope | Ecosystem | Fix Available |
|---------|---------|----------|-------|-----------|---------------|
| dompurify | <3.2.4 | Critical/High | Backend prod (via jspdf) | npm | Yes (breaking) |
| sharp | 0.34.5 | High | Backend prod (direct) | npm | Yes (breaking) |
| uuid | <11.1.1 | Moderate | Backend prod (via exceljs) | npm | Yes (breaking) |
| vite | <=6.4.3 | High | Frontend dev only | npm | Yes (`npm audit fix`) |
| source-map-js | 1.0.0-1.2.1 | High | Frontend dev only | npm | Yes (`npm audit fix`) |
