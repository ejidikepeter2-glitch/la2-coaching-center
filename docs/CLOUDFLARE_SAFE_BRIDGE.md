# LA2 Cloudflare Pages safe bridge

## Purpose

This is a staged hosting migration. Cloudflare Pages serves the static LA2 site.
A Pages Function forwards same-origin `/api/*` requests to the existing
production Vercel API at `https://la2-coaching-center.vercel.app`.

This avoids prematurely porting Firebase Admin, Gemini, Cloudinary, Agora,
Supabase Storage, and Firebase Cloud Messaging code into a different runtime.
Their current secrets and server-side authorization remain on Vercel.

## Safety boundary

- Do not delete, disable, or change the existing Vercel project.
- Do not change DNS or the existing `vercel.app` domain.
- Do not copy server secrets into Cloudflare; the bridge needs no secrets.
- Keep the Vercel API deployment available while the bridge is in use.
- Do not call this a full backend migration: it is a Cloudflare frontend with
  a server-to-server API bridge to Vercel.

## Cloudflare Pages build settings

For this repository, which is a static HTML/CSS/JavaScript site:

- Framework preset: None
- Build command: leave empty
- Build output directory: /
- Root directory: leave empty (repository root)
- Production branch for the first test: `cloudflare-pages-safe-bridge`
  (only after this branch is visible in the branch selector)

The Pages Function is in `functions/api/[[path]].js`. The root
`_routes.json` restricts Function invocation to `/api/*`, leaving static
pages and assets to be served directly by Pages.

## Before calling the Cloudflare test ready

1. Confirm the Pages build succeeds and the homepage and all static pages load.
2. Confirm unauthenticated API calls return the expected JSON authorization
   response rather than an HTML 404.
3. Test sign-in and sign-out on the Pages hostname. Add that hostname to
   Firebase Authentication's authorized domains only if Firebase requires it.
4. Test AI Tutor and image questions, Inbox messages, voice/video calls,
   incoming-call notifications, Cloudinary media, RTC configuration,
   announcements, and Library upload/delete.
5. Check push-notification click destinations. Some existing Vercel API
   handlers currently build notification links using the Vercel hostname.
6. Check the service worker, PWA installation, cache behavior, and offline
   fallback on the Pages hostname.
7. Test from Airtel without VPN and from MTN.

## Rollout

Do not change the Pages production branch to `main`, merge this branch, or
replace any public URL until the above tests pass and the owner explicitly
approves the next step. The original Vercel site remains the rollback target.
