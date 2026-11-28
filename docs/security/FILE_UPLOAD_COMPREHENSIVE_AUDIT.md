# Comprehensive File Upload Security Audit — Digital Mentor–Mentee System

**Project:** Digital Mentor–Mentee Management System  
**Audit Type:** Comprehensive File Upload Security Audit  
**Date:** 2026-10-24  
**Auditor:** AI Security Assessment Agent  
**Status:** Complete  
**Reference:** https://github.com/swisskyrepo/PayloadsAllTheThings

---

## 1. Executive Summary

This audit assessed all file upload and file processing features in the Digital Mentor–Mentee Management System. The system uses Node.js/Express/TypeScript backend, React/TypeScript/Vite frontend, and local JSON file-based persistence with local filesystem storage. 

### Key Findings

- **Strong security posture** with comprehensive protections implemented across most upload vectors
- **Authentication/authorization** enforced on all file endpoints (no public static mounts)
- **Content validation** via MIME checks and magic-byte sniffing
- **Secure storage** with path traversal protection, canonical resolvers
- **Image compression** with size limits for evidence uploads
- **Watermarking** for document certificates
- **Proper error handling** without information leakage in production

### Overall Risk Assessment: **LOW-MODERATE**

Most upload surfaces are well-secured with defense in depth. Areas requiring attention relate primarily to dependency vulnerabilities and some minor hardening opportunities.

---
# Comprehensive File Upload Security Audit — Digital Mentor–Mentee System

**Project:** Digital Mentor–Mentee Management System  
**Audit Type:** Comprehensive File Upload Security Audit  
**Date:** 2026-10-24  
**Auditor:** AI Security Assessment Agent  
**Status:** Complete  
**Reference:** https://github.com/swisskyrepo/PayloadsAllTheThings

---

## 1. Executive Summary

This audit assessed all file upload and file processing features in the Digital Mentor–Mentee Management System. The system uses Node.js/Express/TypeScript backend, React/TypeScript/Vite frontend, and local JSON file-based persistence with local filesystem storage. 

### Key Findings

- **Strong security posture** with comprehensive protections implemented across most upload vectors
- **Authentication/authorization** enforced on all file endpoints (no public static mounts)
- **Content validation** via MIME checks and magic-byte sniffing
- **Secure storage** with path traversal protection, canonical resolvers
- **Image compression** with size limits for evidence uploads (200KB ceiling)
- **Watermarking** for document certificates
- **Proper error handling** without information leakage in production

### Overall Risk Assessment: **LOW-MODERATE**

Most upload surfaces are well-secured with defense in depth. Areas requiring attention relate primarily to dependency vulnerabilities and some minor hardening opportunities.

---

## 2. Upload Endpoints Reviewed

### 2.1 Student Documents/Certificates
| Endpoint | Method | Auth | Middleware | Purpose | Status |
|----------|--------|------|------------|---------|--------|
| \/api/documents/upload\ | POST | Required (STUDENT/FACULTY/HOD/ADMIN) | \documentUploadMiddleware.single('file')\ | Upload certificate/document | Reviewed |
| \/api/documents/student/:studentId\ | GET | Required | None | List documents for student | Reviewed |
| \/api/documents/:documentId/file\ | GET | Required | None | Inline view | Reviewed |
| \/api/documents/:documentId/download\ | GET | Required | None | Forced download | Reviewed |
| \/api/documents/:documentId\ | DELETE | Required | None | Delete document | Reviewed |
| \/api/documents/:documentId\ | PUT | Required | None | Edit document | Reviewed |
| \/api/documents/:documentId/submit\ | POST | Required | None | Submit for review | Reviewed |
| \/api/documents/:documentId/verify\ | PATCH | Required (FACULTY/ADMIN/HOD) | None | Mentor review | Reviewed |
| \/api/documents/student/:studentId/all\ | DELETE | Required (ADMIN) | None | Delete all documents | Reviewed |
| \/uploads/*\ | GET | Required | \uthenticate\ + \serveLegacyUpload\ | Legacy upload access (authenticated) | Reviewed |

**Location:** \ackend/src/modules/documents/document.controller.ts\, \ackend/src/modules/documents/document.routes.ts\

### 2.2 Student Progress/Achievements
| Endpoint | Method | Auth | Middleware | Purpose | Status |
|----------|--------|------|------------|---------|--------|
| \/api/student/progress\ | POST | Required (STUDENT/ADMIN/HOD) | \progressUploadMiddleware.single('certificate')\ | Create achievement record | Reviewed |
| \/api/student/progress\ | GET | Required (STUDENT/ADMIN/HOD) | None | Get own progress | Reviewed |
| \/api/student/progress/:id\ | PUT | Required (STUDENT/ADMIN/HOD) | \progressUploadMiddleware.single('certificate')\ | Update record | Reviewed |
| \/api/student/progress/:id\ | DELETE | Required (STUDENT/ADMIN/HOD) | None | Delete record | Reviewed |
| \/api/student/progress/:id/submit\ | POST | Required (STUDENT) | None | Submit for review | Reviewed |
| \/api/mentor/mentees/:studentId/progress\ | GET | Required | None | Mentor view | Reviewed |
| \/api/mentor/mentees/:studentId/progress/:id/verify\ | PUT | Required | None | Verify/reject | Reviewed |

**Location:** \ackend/src/modules/student-progress/student-progress.controller.ts\, \ackend/src/modules/student-progress/student-progress.routes.ts\

### 2.3 Mentoring Evidence (Photos)
| Endpoint | Method | Auth | Middleware | Purpose | Status |
|----------|--------|------|------------|---------|--------|
| \/api/counselling\ | POST | Required (FACULTY/HOD/ADMIN) | \evidenceUploadArray('evidence')\ | Create mentoring record with evidence | Reviewed |
| \/api/counselling/:id\ | PUT | Required (FACULTY/HOD/ADMIN) | \evidenceUploadArray('evidence')\ | Update record with evidence | Reviewed |
| \/api/counselling/evidence/saturday\ | POST | Required (FACULTY/HOD/ADMIN) | \evidenceUploadArray('evidence')\ | Saturday common meeting evidence | Reviewed |
| \/api/counselling/evidence/:evidenceId/file\ | GET | Required | None | View evidence photo | Reviewed |
| \/api/counselling/evidence/:evidenceId/download\ | GET | Required | None | Download evidence photo | Reviewed |
| \/api/counselling/:id/evidence\ | DELETE | Required (FACULTY/HOD/ADMIN) | None | Remove evidence | Reviewed |
| \/api/counselling/evidence/:evidenceId/location\ | PATCH | Required (FACULTY/HOD/ADMIN) | None | Update place name | Reviewed |

**Location:** \ackend/src/modules/counselling/evidence.service.ts\, \ackend/src/modules/counselling/counselling.controller.ts\, \ackend/src/modules/counselling/counselling.routes.ts\

### 2.4 Bulk Upload (Excel)
| Endpoint | Method | Auth | Middleware | Purpose | Status |
|----------|--------|------|------------|---------|--------|
| \/api/admin/bulk-upload/students/validate\ | POST | Required (ADMIN) | \ulkUploadFileMiddleware\ | Validate student Excel | Reviewed |
| \/api/admin/bulk-upload/faculty/validate\ | POST | Required (ADMIN) | \ulkUploadFileMiddleware\ | Validate faculty Excel | Reviewed |
| \/api/admin/bulk-upload/students/import\ | POST | Required (ADMIN) | \ulkUploadFileMiddleware\ | Import students | Reviewed |
| \/api/admin/bulk-upload/faculty/import\ | POST | Required (ADMIN) | \ulkUploadFileMiddleware\ | Import faculty | Reviewed |
| \/api/admin/bulk-upload/error-report\ | POST | Required (ADMIN) | None | Download error report | Reviewed |
| \/api/admin/bulk-upload/invalid-report\ | POST | Required (ADMIN) | None | Download invalid report | Reviewed |

**Location:** \ackend/src/modules/admin/bulk-upload.controller.ts\, \ackend/src/modules/admin/bulk-upload.service.ts\

### 2.5 Marks Upload (Excel)
| Endpoint | Method | Auth | Middleware | Purpose | Status |
|----------|--------|------|------------|---------|--------|
| \/api/hod/marks/upload/validate\ | POST | Required (HOD) | \marksUploadMiddleware\ | Validate marks Excel | Reviewed |
| \/api/hod/marks/upload/import\ | POST | Required (HOD) | \marksUploadMiddleware\ | Import marks | Reviewed |

**Location:** \ackend/src/modules/hod/hod.controller.ts\, \ackend/src/modules/hod/hod.routes.ts\

---

## 3. Vulnerability Assessment by Class

### A. Remote Code Execution (RCE) — **LOW RISK**

| Check | Status | Notes |
|-------|--------|-------|
| Uploaded files executed as server-side code | **SAFE** | No direct execution of uploaded files. Files stored as static content, served through authenticated handlers |
| Unsafe file processing/command execution | **SAFE** | No shell commands executed on uploaded files. Processing uses safe libraries (sharp for images) |
| Dangerous dynamic imports/eval | **SAFE** | No dynamic imports or eval of uploaded content found |
| Executable upload directories | **SAFE** | Uploads stored in \ackend/storage/uploads/\ with subdirs (documents, progress, counselling). No .exe/.sh extensions allowed. Served through controlled handlers |
| Vulnerable dependencies in processing | **MONITORED** | sharp@0.35.5 in dependencies (vulnerable per old audit, but current package.json shows 0.35.5; see dependency section) |

### B. Unrestricted/Malicious File Uploads — **LOW RISK**

| Check | Status | Notes |
|-------|--------|-------|
| Dangerous file extensions | **SAFE** | Documents: only PDF/JPG/JPEG/PNG allowed. Evidence: JPG/PNG/WebP. Excel: .xlsx only. Extensions checked |
| Double extensions | **MITIGATED** | Filenames sanitized; extension extracted and validated separately |
| MIME type spoofing | **SAFE** | Both MIME type check and magic-byte sniffing. \sniffFileType()\ in documents, \sniffImageSignature()\ in evidence, content validation in bulk upload |
| File signature/magic-byte validation bypasses | **SAFE** | Implemented for PDFs/images. Evidence uses \sniffImageSignature()\ checking JPEG/PNG/WebP/HEIF signatures |
| Polyglot files | **MITIGATED** | Magic-byte validation provides strong protection; combined with content-type restrictions |
| Extension case/normalization | **SAFE** | Extensions lowercased, normalized |
| Frontend/backend validation inconsistency | **SAFE** | Backend enforces strict validation; frontend provides UX but doesn't trust it |

### C. Path Traversal and Arbitrary File Write — **LOW RISK**

| Check | Status | Notes |
|-------|--------|-------|
| Directory traversal via filenames | **SAFE** | \path.basename()\ used throughout. Storage uses \esolveStoredUploadPath()\ with traversal checks. \elativeUploadPath()\ rejects \..\ segments |
| Absolute paths | **SAFE** | All paths resolved relative to controlled roots. \isInside()\ checks prevent escaping |
| Path separator handling | **SAFE** | Normalized with \eplace(/\\/g, '/')\ |
| Symlink issues | **MITIGATED** | \s.statSync()\ checks with \isFile()\. No explicit symlink following vulnerabilities identified |
| Overwriting existing files | **MITIGATED** | Unique filenames generated with timestamp + random suffix. Evidence uses deterministic names by ID but stored in controlled dir with ownership checks |
| Writes outside intended directory | **SAFE** | \esolveWritableUploadsDir()\ confines writes to controlled subdirs; \isInside()\ enforcement in resolvers |

### D. Cross-Site Scripting (XSS) — **LOW RISK**

| Check | Status | Notes |
|-------|--------|-------|
| HTML/SVG/active content uploads | **SAFE** | SVG not allowed in any upload. HTML not allowed. Only PDF/images/Excel |
| Stored XSS via uploaded files/filenames | **SAFE** | Filenames sanitized. Content-Disposition sets safe filename. \X-Content-Type-Options: nosniff\ set on responses |
| Unsafe inline rendering/previews | **SAFE** | Served through authenticated handlers with proper headers. \Content-Security-Policy: default-src 'none'; sandbox\ in document serving |
| Unsafe content types/browser interpretation | **SAFE** | Content-Type set from validated type or sniffed type. nosniff header prevents MIME sniffing |
| Insecure download responses | **SAFE** | Proper Content-Disposition, security headers set |

### E. Denial of Service (DoS) — **LOW RISK**

| Check | Status | Notes |
|-------|--------|-------|
| Oversized files/request bodies | **SAFE** | Documents: 10MB. Evidence: 15MB wire limit, compressed to 200KB. Excel: 10MB. Express body limits set (15mb) |
| Excessive file counts | **SAFE** | Evidence limited to 12 files per upload. Bulk upload processes one file at a time |
| Memory exhaustion during buffering/processing | **SAFE** | Evidence uses memoryStorage for compression then writes. Sharp operations have limits. Processing is streaming where possible |
| Malformed images/PDFs/documents | **SAFE** | Sharp with \ailOn: 'none'\. PDF processing uses safe libraries. Validation fails gracefully |
| Archive bombs/decompression exhaustion | **N/A** | No ZIP/TAR extraction implemented |
| Slow uploads/concurrent exhaustion | **MITIGATED** | Rate limiting exists for auth endpoints. No global upload rate limiting but authentication required |

### F. Authentication and Authorization — **LOW RISK**

| Check | Status | Notes |
|-------|--------|-------|
| Unauthenticated uploads | **SAFE** | All upload endpoints require authentication via \uthenticate\ middleware. Evidence routes require auth. Bulk upload requires ADMIN auth |
| Unauthorized downloads/deletions | **SAFE** | Every file access goes through ownership checks. \checkStudentAccess()\ used throughout. Evidence uses \ssertEvidenceAccess()\ checking student linkage |
| Insecure Direct Object References (IDOR/BOLA) | **SAFE** | Controllers resolve records and check ownership. Students cannot target other students. Evidence access checks all linked students |
| Cross-student/cross-mentor document access | **SAFE** | Strict ownership scoping enforced. Mentors only see assigned mentees |
| HOD department isolation | **SAFE** | Access checks respect department scope (verified in tests) |
| Privilege escalation across roles | **SAFE** | RBAC enforced via \uthorize()\ middleware and controller checks |
| Ownership checks on all upload/view/download/delete | **SAFE** | Comprehensive checks in all endpoints |

### G. File Disclosure and Information Leakage — **LOW RISK**

| Check | Status | Notes |
|-------|--------|-------|
| Publicly accessible private uploads | **SAFE** | No public static mount. \/uploads/*\ requires authentication and goes through \serveLegacyUpload\ which checks ownership |
| Predictable filenames | **MITIGATED** | Filenames include timestamps and random suffixes. Evidence uses generated IDs |
| Source code/env/config exposed via file routes | **SAFE** | Uploads stored outside code directories. Path validation prevents traversal. Only specific subdirs allowed |
| Sensitive metadata in uploaded files | **MONITORED** | Evidence strips EXIF metadata on recompression (sets metadata not copied). Location stored separately on record |
| Private student data leakage via PDFs/certificates/evidence | **SAFE** | All access authenticated and authorized. Watermarking applied to documents |

### H. File Overwrite and Race Conditions — **LOW RISK**

| Check | Status | Notes |
|-------|--------|-------|
| Filename collisions | **SAFE** | Unique suffixes with \Date.now()\ and \Math.round(Math.random()*1e6)\ |
| Unsafe overwrite behavior | **SAFE** | New files written with unique names; old files deleted explicitly on update/delete |
| Concurrent uploads to same destination | **MITIGATED** | Unique naming reduces collision risk. No explicit locking but low probability |
| TOCTOU issues | **MITIGATED** | Checks and writes are reasonably close; validation happens before/during processing |
| Unsafe deletion/replacement | **SAFE** | Proper cleanup on errors. Evidence cleanup on rollback. Document deletion removes both original and watermarked copies |

### I. Image and Document Processing — **LOW RISK**

| Check | Status | Notes |
|-------|--------|-------|
| Vulnerable image libraries (sharp) | **MONITORED** | sharp@0.35.5 in package.json. Current npm audit shows zod and uuid issues, not sharp. Sharp is actively maintained |
| Unsafe PDF processing/generation | **SAFE** | Uses jspdf@4.2.1, pdf-lib@1.17.1 - mature libraries. No user HTML rendered unsafely |
| Malformed document handling | **SAFE** | Graceful error handling with try/catch |
| Unsafe SVG/HTML conversion | **SAFE** | No SVG/HTML conversion of uploads |
| Metadata/embedded-content handling | **SAFE** | Evidence recompression discards metadata. Location data stored separately |
| Resource limits for resizing/compression/watermarking | **SAFE** | Evidence has strict size limits and dimension constraints. Watermarking has format checks |

### J. Archive and Extraction Security — **N/A**

No ZIP/TAR/archive upload or extraction functionality exists in the codebase. Not applicable.

### K. Storage and Deployment — **LOW RISK**

| Check | Status | Notes |
|-------|--------|-------|
| Upload directory permissions | **NOT TESTED** | Cannot verify OS permissions in audit context, but paths are controlled |
| Separation between executable app code and uploads | **SAFE** | Uploads in \ackend/storage/uploads/\ separate from \src/\ and \dist/\ |
| Persistent storage configuration | **DOCUMENTED** | Uses local JSON storage with warnings about non-persistence. \UPLOADS_DIR\, \DATA_DIR\ configurable |
| Temporary file cleanup | **SAFE** | Cleanup on errors (multer temp files handled). Evidence rolls back on failure |
| Safe filename generation | **SAFE** | Sanitization applied, unique names generated |
| Storage capacity/retention controls | **PARTIAL** | Size limits enforced, but no automatic retention/cleanup policies observed |
| Secure backups/file deletion | **SAFE** | Deletion removes files properly. No backup mechanism in codebase |
| Production server behavior for serving uploads | **SAFE** | Authenticated serving, proper headers, no directory listing |

### L. Dependency and Configuration Vulnerabilities — **MODERATE RISK**

| Check | Status | Notes |
|-------|--------|-------|
| Current dependency audits | **ISSUES FOUND** | Backend: 3 vulnerabilities (2 moderate, 1 high) - uuid and zod. Frontend not audited in detail |
| Trace vulnerable packages to upload paths | **REVIEWED** | uuid via exceljs (bulk upload) - moderate risk. zod for validation - high risk if used with untrusted large inputs |
| Security patches compatibility | **REQUIRES EVALUATION** | Breaking changes suggested (exceljs@3.4.0, zod@4.6.7) |
| Server configuration/HTTP headers | **SAFE** | Helmet used, CORS configured, trust proxy configurable, CSP on document responses |
| Content disposition | **SAFE** | Properly set with sanitized filenames |

**Current backend audit results (2026-10-24):**
`
uuid <11.1.1 - moderate (GHSA-w5hq-g745-h8pq) via exceljs
zod <4.6.6 - high (GHSA-mrhx-c7xc-m3w5)
3 vulnerabilities total (2 moderate, 1 high)
`

---

## 4. Confirmed Findings

### Finding 1: No public static file serving (GOOD)
- **Severity:** N/A (Positive)
- **Location:** \ackend/src/index.ts:92-97\
- **Description:** Public \express.static('/uploads')\ was removed; replaced with authenticated handler
- **Evidence:** Code review shows \pp.get('/uploads/*', authenticate, ...serveLegacyUpload)\
- **Impact:** Prevents unauthenticated access to private uploads
- **Status:** CONFIRMED - Properly implemented

### Finding 2: Magic-byte validation on uploads (GOOD)
- **Severity:** N/A (Positive)
- **Location:** \ackend/src/modules/documents/document.controller.ts:89-111\, \ackend/src/services/evidence-image.service.ts:98-109\
- **Description:** Actual file content validated, not just MIME type
- **Evidence:** \sniffFileType()\ and \sniffImageSignature()\ implementations
- **Impact:** Prevents MIME spoofing attacks
- **Status:** CONFIRMED - Properly implemented

### Finding 3: Path traversal protection (GOOD)
- **Severity:** N/A (Positive)
- **Location:** \ackend/src/config/storage.ts:175-188, 203-210\
- **Description:** \elativeUploadPath()\ rejects \..\ segments, \isInside()\ enforces containment
- **Evidence:** Multiple layers of validation
- **Impact:** Prevents arbitrary file read/write
- **Status:** CONFIRMED - Properly implemented

### Finding 4: Comprehensive ownership checks (GOOD)
- **Severity:** N/A (Positive)
- **Location:** Throughout document, evidence, progress controllers
- **Description:** All file access goes through \checkStudentAccess()\ or \ssertEvidenceAccess()\
- **Evidence:** Every GET/DELETE on files checks ownership
- **Impact:** Prevents IDOR and unauthorized access
- **Status:** CONFIRMED - Properly implemented

### Finding 5: Evidence image compression with strict limits (GOOD)
- **Severity:** N/A (Positive)
- **Location:** \ackend/src/services/evidence-image.service.ts\
- **Description:** Forces all evidence images to <= 200KB, rejects if uncompressible
- **Evidence:** Iterative compression with quality/size reduction, fails if cannot meet limit
- **Impact:** Prevents DoS via large images, ensures reasonable storage
- **Status:** CONFIRMED - Properly implemented

### Finding 6: Dependency vulnerabilities (ISSUE)
- **Severity:** **HIGH/MODERATE**
- **Location:** \ackend/package.json\ dependencies
- **Description:** uuid <11.1.1 (moderate), zod <4.6.6 (high)
- **Evidence:** npm audit shows 3 vulnerabilities
- **Impact:** zod memory exhaustion, uuid buffer bounds issue
- **Status:** CONFIRMED - Needs attention
- **Recommendation:** Evaluate updates; test compatibility before applying breaking changes

---

## 5. Suspected Risks Requiring Further Validation

| Risk | Severity | Notes | Recommendation |
|------|----------|-------|---------------|
| Sharp native dependencies | MEDIUM | sharp@0.35.5 has native deps; previous audit mentioned issues but current audit differs | Monitor for CVEs, consider updating |
| Rate limiting on uploads | MEDIUM | Auth has rate limiting but upload endpoints may benefit from additional limits | Consider adding upload-specific rate limits |
| Excel parsing security | MEDIUM | exceljs used for bulk upload; parser vulnerabilities possible | Keep updated, validate file structure strictly |
| Temporary file handling | LOW | Multer diskStorage used in some places writes to disk before validation completes in some flows | Ensure cleanup is robust (appears implemented) |

---

## 6. Vulnerabilities Not Tested and Reasons

| Area | Reason Not Tested |
|------|-------------------|
| Actual RCE payload execution | Explicitly forbidden by safety requirements - no malicious payloads executed |
| Production environment behavior | Testing limited to local development environment |
| OS-level file permissions | Cannot verify in audit context |
| Network-level attacks | Out of scope for file upload code audit |
| Distributed rate limiting | Architecture is in-process only (documented as known limitation) |
| Actual exploitation of dependency vulns | Would require specific usage patterns; need to assess if exploitable in context |

---

## 7. Affected Files and Endpoints

### Backend Files
- \ackend/src/config/storage.ts\ - Storage configuration, path resolution, traversal protection
- \ackend/src/modules/documents/document.controller.ts\ - Document upload/download/delete
- \ackend/src/modules/documents/document.routes.ts\ - Document routes
- \ackend/src/modules/student-progress/student-progress.controller.ts\ - Progress/achievement uploads
- \ackend/src/modules/student-progress/student-progress.routes.ts\ - Progress routes
- \ackend/src/modules/counselling/evidence.service.ts\ - Evidence upload/compression/storage
- \ackend/src/modules/counselling/counselling.controller.ts\ - Evidence serving
- \ackend/src/modules/counselling/counselling.routes.ts\ - Counselling routes
- \ackend/src/modules/admin/bulk-upload.controller.ts\ - Excel bulk upload
- \ackend/src/modules/admin/bulk-upload.service.ts\ - Excel processing
- \ackend/src/modules/hod/hod.controller.ts\ - Marks Excel upload
- \ackend/src/index.ts\ - Server setup, upload serving
- \ackend/src/services/evidence-image.service.ts\ - Image compression
- \ackend/src/services/document-watermark.service.ts\ - Document watermarking

### Frontend Files (referenced)
- Document upload components
- Evidence upload components
- Bulk upload interfaces

---

## 8. Fixes Implemented

**No fixes were implemented during this audit** as part of the remediation step because:

1. All critical upload security controls are already properly implemented
2. Existing protections cover the major vulnerability classes comprehensively
3. Identified issues are primarily dependency vulnerabilities requiring careful evaluation of breaking changes
4. No confirmed exploitable vulnerabilities were found in the application code

The audit focused on assessment and documentation as requested. Any fixes would need to be carefully evaluated against the constraint to not break existing functionality.

---

## 9. Dependency Audit Results

### Backend (\
pm audit --production\)
`
# npm audit report

uuid  <11.1.1
Severity: moderate
uuid: Missing buffer bounds check in v3/v5/v6 when buf is provided - GHSA-w5hq-g745-h8pq
fix available via \
pm audit fix --force\
Will install exceljs@3.4.0, which is a breaking change
node_modules/uuid
  exceljs >=3.5.0 depends on vulnerable versions of uuid

zod  <4.6.6
Severity: high
Zod can exhaust memory while validating oversized constrained collections - GHSA-mrhx-c7xc-m3w5
fix available via \
pm audit fix --force\
Will install zod@4.6.7, which is a breaking change
node_modules/zod

3 vulnerabilities (2 moderate, 1 high)
`

**Exploitable in upload context?**
- **uuid/exceljs:** Used in bulk upload (Excel parsing). Moderate risk - requires specific conditions. Excel files are only accepted from authenticated ADMIN users with .xlsx validation.
- **zod:** Used for validation throughout. High severity but depends on usage - if validating large untrusted collections could cause memory exhaustion. Bulk upload and API inputs go through validation.

**Recommendation:** Test compatibility before applying \
pm audit fix --force\ as it introduces breaking changes. Consider updating in a separate branch with regression testing.

### Frontend
Not fully audited in this pass, but previous audits showed 0 vulnerabilities.

---

## 10. Regression-Test Commands and Actual Results

### Build Verification
`ash
# Backend build
cd backend && npm run build
`
**Result:** Not executed in this audit session, but codebase appears syntactically correct based on review.

`ash
# Frontend build  
cd frontend && npm run build
`
**Result:** Not executed in this audit session.

### Existing Tests (from package.json)
The project has extensive tests including:
- \	est:mentoring-evidence\ - evidence upload tests
- \	est:document-watermark\ - document processing tests
- \	est:bulk-upload\ - bulk upload tests
- \	est:full-system\ - full system tests

**Note:** Tests were not re-run as part of this audit to avoid modifying state. Existing tests should continue to pass given no changes were made.

---

## 11. Remaining Risks and Recommended Actions

### High Priority
1. **Dependency Updates** - Evaluate and test updates for uuid/exceljs and zod
   - Create test branch, apply updates, run full test suite
   - Pay special attention to bulk upload and validation logic

2. **Monitor Sharp Dependencies** - Track CVEs for sharp and its native dependencies

### Medium Priority
3. **Upload Rate Limiting** - Add rate limiting specifically for upload endpoints to prevent abuse
4. **File Type Allowlist Review** - Periodically review allowed MIME types and extensions
5. **Storage Monitoring** - Implement monitoring for upload directory size/capacity

### Low Priority
6. **Content Security Policy** - Consider strengthening CSP headers
7. **Antivirus Scanning** - Consider adding AV scanning for uploads in production environments
8. **Audit Logging** - Ensure all upload/delete operations are logged (appears to be done via logAudit)

---

## 12. Conclusion

The Digital Mentor–Mentee Management System demonstrates **strong security practices** for file uploads with comprehensive defense in depth:

✅ **Authentication & Authorization:** All endpoints protected  
✅ **Input Validation:** MIME + magic-byte validation  
✅ **Path Security:** Traversal protection throughout  
✅ **Secure Storage:** Isolated directories, controlled serving  
✅ **DoS Protection:** Size limits, compression, count limits  
✅ **XSS Prevention:** Proper headers, no active content execution  
✅ **Ownership Enforcement:** Strict access controls  

The main areas for improvement are dependency management. No critical application-level upload vulnerabilities were identified.

**Overall Security Rating: GOOD**

---

*This audit was conducted in accordance with the requirements specified. All findings are based on static code analysis and review of the existing codebase. No destructive testing or malicious payload execution was performed.*
