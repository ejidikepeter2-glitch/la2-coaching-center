# LA2 Cloudflare Pages migration plan

## Safety boundary

This is a parallel migration track. The production Vercel project, its `la2-coaching-center.vercel.app` hostname, the `main` branch, Firebase data/rules, and existing Vercel environment variables must remain unchanged until the Cloudflare copy has passed end-to-end testing.

The existing `vercel.app` hostname is controlled by Vercel and cannot be assigned directly to Cloudflare Pages. Cloudflare will provide a separate `*.pages.dev` hostname unless a domain owned by LA2 is connected.

## Repository assessment

LA2 is a static, root-level HTML/CSS/JavaScript application with Firebase client-side services. It also has nine Vercel API handlers:

- `/api/agora-token`
- `/api/ask-ai`
- `/api/cloudinary-media`
- `/api/library-delete`
- `/api/library-upload-url`
- `/api/rtc-config`
- `/api/send-announcement`
- `/api/send-call-push`
- `/api/send-push`

The repository currently contains only four Netlify function adapters (AI, Cloudinary media, RTC config, and call push). Those adapters are not Cloudflare Pages Functions and cannot simply be copied into Cloudflare.

Several server handlers depend on Node-oriented packages and services, including Firebase Admin, Cloudinary SDK, Agora token generation, and Firebase Cloud Messaging. Cloudflare now provides Node.js compatibility for Workers/Pages Functions, but it is a subset with some APIs implemented as stubs; each dependency must be tested in the actual Workers runtime rather than assumed compatible. See [Cloudflare Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/) and [Pages Functions](https://developers.cloudflare.com/pages/functions/). A static-only Pages deployment would load some pages but break server-backed features; it must not be presented as a complete LA2 alternative.

## Required migration work

1. Keep the current site and all existing production credentials untouched.
2. Add a Cloudflare Pages deployment configuration on this migration branch only, after the Pages Functions route design is ready.
3. Port each API endpoint to Cloudflare Pages Functions/Workers. Use Firebase Admin replacements based on supported Firebase REST/Google service-account flows, or another verified Workers-compatible design. Do not expose service-account credentials in browser code.
4. Preserve endpoint paths so current frontend calls continue to work.
5. Port Cloudinary signing/upload, Supabase library operations, Agora token generation, AI requests, announcements, and push notifications individually.
6. Add environment bindings for the Cloudflare project only. Never copy secrets into Git.
7. Run a clean build and endpoint tests, then deploy a preview to a separate `pages.dev` hostname.
8. Test login, student/tutor roles, CBT, inbox text/media, calls and call notifications, AI Tutor and @AI, library upload/read/delete, announcements, and community using both Airtel (without VPN) and MTN.
9. Only after all tests pass should the owner decide whether to share the alternate URL. Do not change Vercel production or DNS as part of this preparation.

## Deployment configuration status

No Cloudflare Pages configuration is added yet. This is intentional: enabling static hosting before the API ports exist would create a misleading partial copy with broken features. Cloudflare's current Git integration supports automatic branch previews, and its build settings allow a static site with no build command; see [Git integration](https://developers.cloudflare.com/pages/get-started/git-integration/) and [build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/). Cloudflare currently recommends Workers with Static Assets for new full-stack applications, while Pages Functions remain available for Pages projects; see [Pages Functions overview](https://developers.cloudflare.com/pages/functions/).

## Required Cloudflare account action

The repository owner must create/connect a Cloudflare account and authorize the GitHub repository for Pages. The first safe deployment target should be a preview project/branch, not a replacement for Vercel.
