# Deployment guide

## 1. Firebase project
1. Create a Firebase project; enable **Authentication → Email/Password**, **Cloud Firestore** (production mode) and **Storage**.
2. Project settings → General → copy the **Web API key** (public identifier) into `FIREBASE_WEB_API_KEY`. The browser never talks to Firebase directly, so no authorized-domain or client-config setup is needed.
3. Admin credentials: on Cloud Run attach a runtime service account (see section 4); no key file is required. For local work only, a service-account key can go in `.env.local` as `FIREBASE_SERVICE_ACCOUNT_JSON` (git-ignored). Never commit a key, and delete keys that were ever shared.
4. Set `FIREBASE_STORAGE_BUCKET` to the default bucket name.

## 2. Rules and indexes
```bash
firebase use <project-id>
firebase deploy --only firestore:rules,firestore:indexes,storage
```
Rules deny all direct client access (the server uses the Admin SDK). Wait for indexes to finish building (console → Firestore → Indexes) before sending traffic;
a query hitting a missing index fails with a link to create it. The emulator does **not** enforce indexes, so verify the main list screens once against the real project.

## 3. First admin and reference data
```bash
SEED_ADMIN_EMAIL=you@company.com SEED_ADMIN_PASSWORD='<strong>' SEED_ADMIN_NAME='Your Name' npm run seed
```
Change the password after first login. Create agents from **Agent Management**.

## 4. Google Cloud Run (recommended; Vercel is not recommended)
The repo ships a `Dockerfile` (Next.js `output: "standalone"`, Node 22, non-root, listens on `$PORT`). Cloud Run accepts request bodies up to 32 MB over HTTP/1, so the 10 MB document upload limit works as is. Vercel's ~4.5 MB request-body limit would break uploads.

No credentials are baked into the image. Preferred setup: attach a **runtime service account** to the Cloud Run service and give it
`roles/datastore.user`, `roles/firebaseauth.admin` and `roles/storage.objectAdmin` (on the bucket). The Admin SDK then uses Application Default Credentials and **no key file exists at all**.
(Only if you cannot use an attached service account: store the JSON in Secret Manager and pass it as `FIREBASE_SERVICE_ACCOUNT_JSON`.)

```bash
PROJECT=loancrm-d5eb0
REGION=asia-south1
SA=loan-crm-run@$PROJECT.iam.gserviceaccount.com

# one-time: runtime service account + roles
gcloud iam service-accounts create loan-crm-run --project $PROJECT
for R in roles/datastore.user roles/firebaseauth.admin; do gcloud projects add-iam-policy-binding $PROJECT --member serviceAccount:$SA --role $R; done
gcloud storage buckets add-iam-policy-binding gs://$PROJECT.firebasestorage.app --member serviceAccount:$SA --role roles/storage.objectAdmin

# one-time: cron secret
openssl rand -hex 32 | gcloud secrets create loan-crm-cron --data-file=- --project $PROJECT
gcloud secrets add-iam-policy-binding loan-crm-cron --member serviceAccount:$SA --role roles/secretmanager.secretAccessor

# build + deploy (no NEXT_PUBLIC_* build args needed: the browser never talks to Firebase directly)
gcloud run deploy loan-crm --source . --project $PROJECT --region $REGION --service-account $SA --allow-unauthenticated \
  --min-instances 1 --max-instances 5 --cpu 1 --memory 512Mi --timeout 60 --concurrency 40 \
  --set-env-vars FIREBASE_ADMIN_PROJECT_ID=$PROJECT,FIREBASE_STORAGE_BUCKET=$PROJECT.firebasestorage.app,FIREBASE_WEB_API_KEY=<web-api-key>,AUDIT_RETENTION_DAYS=730,AUDIT_RETENTION_PROTECTED_DAYS=2555 \
  --set-secrets CRON_SECRET=loan-crm-cron:latest
```
`FIREBASE_WEB_API_KEY` is the public Web API key (Project settings → General). It is read at runtime by `/api/auth/login`.

### Environment variables
| Variable | Purpose | Default |
|---|---|---|
| `FIREBASE_ADMIN_PROJECT_ID` | project for Admin SDK | from ADC |
| `FIREBASE_STORAGE_BUCKET` | document bucket | required |
| `FIREBASE_WEB_API_KEY` | public Web API key for server-side password sign-in | required |
| `CRON_SECRET` | Bearer secret for `/api/cron/*` | required for cron |
| `LOGIN_MAX_PER_EMAIL_IP` / `LOGIN_MAX_PER_IP` / `LOGIN_MAX_PER_EMAIL` | failed-login limits per window | 5 / 30 / 15 |
| `LOGIN_WINDOW_SECONDS` | rate-limit window and maximum lock time | 900 |
| `TRUSTED_PROXY_HOPS` | how many right-most `X-Forwarded-For` entries are added by trusted proxies | 1 (Cloud Run); use 2 behind an external HTTPS load balancer |
| `AUDIT_RETENTION_DAYS` | ordinary audit records (floor 90) | 730 |
| `AUDIT_RETENTION_PROTECTED_DAYS` | security/financial audit records (floor 365) | 2555 |
| `AUDIT_RETENTION_ENABLED` | `true` lets the cron route delete; otherwise it only reports | unset (dry run) |

### Firestore TTL for sessions and rate-limit counters (one-time)
```bash
gcloud firestore fields ttls update expiresAt --collection-group=sessions --enable-ttl --project $PROJECT
gcloud firestore fields ttls update expiresAt --collection-group=rateLimits --enable-ttl --project $PROJECT
```
Expired sessions are rejected by the app regardless; TTL only removes the old documents.

### Scheduled jobs
```bash
URL=$(gcloud run services describe loan-crm --region $REGION --format 'value(status.url)')
SECRET=$(gcloud secrets versions access latest --secret loan-crm-cron)
gcloud scheduler jobs create http loan-crm-notifications --location $REGION --schedule "0 * * * *" --http-method GET \
  --uri "$URL/api/cron/notifications" --headers "Authorization=Bearer $SECRET"
gcloud scheduler jobs create http loan-crm-audit-retention --location $REGION --schedule "30 2 * * 0" --http-method GET \
  --uri "$URL/api/cron/audit-retention" --headers "Authorization=Bearer $SECRET"
```
The audit-retention job is a **dry run** until you set `AUDIT_RETENTION_ENABLED=true` on the service. To run it by hand:
`npm run audit:retention` (report only) or `npm run audit:retention -- --execute --confirm-project=<id>` (requires `ALLOW_PRODUCTION_AUDIT_CLEANUP=yes` against a real project).

### Run the container image locally
`docker build -t loan-crm .` then `docker run --rm -p 8080:8080 -e FIREBASE_ADMIN_PROJECT_ID=... -e FIREBASE_STORAGE_BUCKET=... -e FIREBASE_WEB_API_KEY=... -e GOOGLE_APPLICATION_CREDENTIALS=/key.json -v $PWD/key.json:/key.json:ro loan-crm`.
To run the same standalone server without Docker: `npm run build && npm run start:standalone`.

## 5. Post-deploy checklist
* Sign in as admin; create an agent; grant a small permission set; confirm restricted pages redirect to `/forbidden`.
* Upload a document and download it; confirm the Storage object has no public URL.
* Record a test collection and check `auditLogs` and `paymentRecords`.
* Review Firestore **backups / PITR** and Auth password policy for your compliance needs (PAN and financial data are personal data).
