# LA2 2.0 — secure backend setup

This branch contains the first trusted server-side services. Nothing in this document has been deployed to the live site or Firebase project.

## Vercel server environment

Create a Firebase service account for the existing Firebase project `jamb-cbt-mock`. Store its full JSON key only in Vercel Project Settings → Environment Variables:

- Name: `FIREBASE_SERVICE_ACCOUNT_JSON`
- Value: the complete service-account JSON document
- Environment: Preview first; add Production only after testing and approval

Do not put the JSON key in GitHub, source files, screenshots, or chat. Do not use the Firebase web configuration as a server credential. The API helper checks that the service-account project ID is `jamb-cbt-mock`.

The service account needs permission to verify/manage Firebase Authentication users and read/write the Firestore collections used by the API. Keep the key private and rotate it if it is ever exposed.

The existing Agora environment variables remain server-only:

- `AGORA_APP_ID`
- `AGORA_APP_CERTIFICATE`

## API routes in this branch

- `POST /api/admin/staff` — appoint or remove staff using an already-registered email. Only the Super Admin can appoint/remove administrators or remove staff access. Role changes are audited in `activity_logs`.
- `POST /api/exams/submit` — verifies the Firebase ID token, reads the candidate profile, checks the open exam, grades against private `answer_keys`, and creates a result once. The client cannot choose its score or overwrite a previous result.
- `GET /api/exams/result?examCode=...` — returns only a pending status before release; after release it returns the candidate's score and answer explanations.
- `GET /api/exams/leaderboard?examCode=...` — returns a privacy-limited leaderboard only after results are released.
- `GET /api/agora-token` — requires an authenticated tutor or administrator before issuing a live-class publisher token.

## Safe rollout order

1. Keep working on `la2-2-implementation`.
2. Configure the service-account secret in Vercel Preview only.
3. Deploy a Preview build and test with dedicated test accounts and a test exam.
4. Test staff assignment/removal, grading, duplicate submission rejection, pending results, released results, leaderboard privacy, and live-class authorization.
5. Review and test Firestore rules in the Firebase Emulator Suite. The current `firestore.rules` is a draft and is not ready to publish: existing study-room access is intentionally blocked until participant membership is migrated.
6. Only after those tests pass should a production rollout be planned.

## Important compatibility note

The server uses Firebase Admin SDK and Vercel API routes. Firebase Admin bypasses Firestore Security Rules, so each API route performs its own authentication and authorization checks. Never expose the service-account JSON to browser code.
