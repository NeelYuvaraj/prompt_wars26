# Security Summary

This security review audited the full backend Express API, authentication/authorization layer, Supabase SQL RLS policies, file upload pipeline, and React client surface of **The Lost & Found Detective**.

## Reviewed Files

| Layer | Files Audited |
| --- | --- |
| API Entry & Security Middleware | `server.ts`, `server/app.ts`, `server/auth.ts`, `server/config.ts`, `server/validation.ts` |
| Modular API Routers | `server/routes/authRoutes.ts`, `server/routes/itemRoutes.ts`, `server/routes/matchRoutes.ts`, `server/routes/adminRoutes.ts` |
| Multi-Agent & Persistence Layer | `server/db.ts`, `server/agents/orchestratorAgent.ts`, `server/agents/imageAgent.ts`, `server/agents/matchingAgent.ts`, `server/agents/verificationAgent.ts`, `server/agents/notificationAgent.ts` |
| Database Schema & RLS Policies | `supabase/migrations/001_initial_schema.sql`, `supabase/migrations/002_rls_and_storage.sql` |
| Frontend Surface & Validation | `src/lib/api.ts`, `src/lib/itemFilters.ts`, `src/components/*`, `src/pages/*` |

## Issues Resolved

| ID | Severity | Vulnerability | Remediation Applied | Verification |
| --- | --- | --- | --- | --- |
| SEC-01 | High | **IDOR on Verification Initiation (`POST /api/matches/:id/verify`)**: Any signed-in student could initiate an ownership verification session on another student's lost report. | Enforced `assertOwnerOrStaff(lostReport.reporter_id, actor)` inside `orchestrateInitiateVerification` (`server/agents/orchestratorAgent.ts`), returning HTTP `403`. | Verified by `server/agents.test.ts` and `server/api.test.ts` (Alex calling `/api/matches/:id/verify` on Maya's match returns `403`). |
| SEC-02 | High | **Exposure of Verification Sessions on Match Feed (`GET /api/matches`)**: `verification_session` (questions, claimant answers, AI verdict/confidence) was previously attached for all callers. | Added `canViewVerificationSession` & `sanitizeMatchForViewer` (`server/validation.ts`) so sessions are redacted (`null`) unless the caller is the claimant, lost-report owner, staff, or admin. | Verified by `server/validation.test.ts` and `server/api.test.ts` (`GET /api/matches` returns `verification_session: null` for anonymous & unrelated users). |
| SEC-03 | High | **MIME-Spoofable File Uploads & Unsafe File Serving (`POST /api/reports/*`, `GET /api/uploads/:filename`)**: Multer only inspected the client-supplied `Content-Type` header, enabling HTML/SVG scripts renamed as `.jpg`. | Added binary magic-byte inspection `validateImageBufferSignature` (`server/validation.ts`) in `assertValidUploadedImage` (`server/routes/itemRoutes.ts`) and added `Content-Security-Policy: default-src 'none'`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin` on `/api/uploads/:filename`. | Verified by `server/validation.test.ts` and `server/api.test.ts` (uploading `<script>alert("xss")</script>` with `image/jpeg` returns `400`). |
| SEC-04 | Medium | **Missing CSRF Enforcement on Staff/Admin Mutations**: `requireStaffOrAdmin` skipped `verifyCsrfForCookieMutations`, and origin verification accepted missing/mismatched `Host` when `Origin` was present. | Enforced `verifyCsrfForCookieMutations` in both `requireAuth` and `requireStaffOrAdmin`, plus strict `URL(origin).host === host` check in `server/auth.ts`. | Verified by `server/auth.ts` unit checks and `server/api.test.ts`. |
| SEC-05 | High | **Supabase RLS Self-Role Escalation**: `profiles_update_own` policy in `002_rls_and_storage.sql` allowed users to modify their own `role` and `is_demo` columns directly if using Supabase client keys. | Added `WITH CHECK` constraint requiring `role` and `is_demo` to remain identical to the existing row in `public.profiles`. | Verified by SQL policy review (`supabase/migrations/002_rls_and_storage.sql`). |
| SEC-06 | Low | **Self-Demotion & Malformed Route Identifiers**: Missing UUID format checks on `:id` params and lack of guard against admin self-demotion. | Added `isValidUuid` checks across item, match, notification, and admin endpoints, self-demotion guard in `PATCH /api/admin/users/:userId/role`, and non-leaking 500 handler in `server/app.ts`. | Verified by `server/api.test.ts` (`400` on invalid UUIDs & self-demotion). |

## Safeguards Verified

- **Secret Isolation**: `GEMINI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` reside exclusively in backend `server/config.ts` and are never returned by `/api/capabilities` or bundled into client Vite code.
- **Credential & Session Hardening**: Passwords use 16-byte random salt `crypto.scryptSync` (`verifyPassword` uses `crypto.timingSafeEqual`); session cookies use HMAC-SHA256 tokens with `HttpOnly` and iframe-compatible `SameSite=None; Secure; Partitioned` over HTTPS.
- **Private Detail Confidentiality**: `private_verification_details` on lost reports is stripped via `sanitizeLostReport` for unauthenticated callers and other students on `/api/items`, `/api/items/:type/:id`, and `/api/matches`, visible only to the owner and authorized staff/admins.
- **XSS & Path Traversal**: React renders text safely without `dangerouslySetInnerHTML`; upload retrieval checks `isSafeUploadFilename` and canonical path prefix containment (`resolved.startsWith(uploadsDir + path.sep)`).
- **Rate Limiting & Duplicate Protection**: `express-rate-limit` protects `/api` (`300/min`) and `/api/auth` (`60/min`); `DuplicateSubmissionTracker` blocks rapid duplicate lost/found filings (`409`).

## PoC Verification

All runtime security proofs below are automated and executed against a real Express HTTP listener (`createApp`) via `npm test`:

1. **IDOR PoC (`POST /api/matches/:id/verify` & `POST /api/matches/claim`)**:
   - Logged in as student A (`maya.chen@campus.edu`), created a lost report and matched found report from student B (`alex.rivera@campus.edu`).
   - Attempted `POST /api/matches/<match_id>/verify` with Alex's Bearer token -> Server returned `403 Forbidden` (`Only the lost report owner or campus staff can initiate ownership verification.`).
2. **Confidential Verification Session & Secret Redaction PoC (`GET /api/matches`, `GET /api/items`)**:
   - After Maya initiated verification (`201 Created`), queried `GET /api/matches` anonymously and with Alex's token -> `verification_session` evaluated to `null` and `lost_report.private_verification_details` evaluated to `undefined`.
   - Queried `GET /api/matches` with Maya's token -> returned the full active `verification_session` questions.
3. **MIME-Spoofed Upload PoC (`POST /api/reports/lost`)**:
   - Submitted `multipart/form-data` with payload `<script>alert("xss")</script>` labeled `Content-Type: image/jpeg` as `evil.jpg`.
   - Server rejected upload with `400 Bad Request` before writing to disk or executing image analysis.
4. **Privilege Escalation & RBAC PoC (`POST /api/auth/signup`, `GET /api/admin/overview`, `PATCH /api/admin/users/:userId/role`)**:
   - Attempted signup with `role: "admin"` -> Zod schema rejected request with `400`.
   - Attempted `GET /api/admin/overview` and `POST /api/admin/verification/:sessionId/decision` with student token -> rejected with `403`.
   - Attempted `PATCH /api/admin/users/<admin_id>/role` with `role: "student"` using admin token -> blocked with `400`.
