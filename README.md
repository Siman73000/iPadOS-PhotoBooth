# Wedding Photo Booth

An iPad-first wedding photo booth built with Next.js, Safari camera APIs, Vercel, and Redis Cloud using the official `node-redis` client.

## Features

- Rear-facing iPad camera (`facingMode: environment`)
- Very large touch-first controls for guests
- Single-photo mode
- Three-photo strip mode with automatic countdowns
- Photo-strip composition rendered in the browser
- JPEG compression before upload
- Photos stored directly in Redis as atomic binary records
- QR code generated in the browser for every saved photo
- QR destination serves the photo from Redis as a downloadable/viewable JPEG
- Automatic return to the welcome screen after 30 seconds
- No audio, no printer, no guest login

## Redis Cloud + Vercel deployment

1. Create a Redis Cloud database. Redis provides a Vercel integration that can provision a Redis Cloud database and connect it to a Vercel project.
2. In Vercel, connect the Redis Cloud database to this project.
3. Add the Redis Cloud connection string as the Vercel environment variable `REDIS_URL`.
4. Deploy the repository as a Next.js application.
5. Open the deployment in Safari on the iPad and grant camera permission.
6. Add the site to the iPad Home Screen for a more app-like booth experience.

The application uses `node-redis` and expects a standard Redis connection URL. Use the exact connection string supplied by Redis Cloud, with TLS (`rediss://`) when enabled.

## Local development

Create `.env.local` using `.env.example`, then run:

```bash
npm install
npm run dev
```

## Notes about Redis photo storage

The app stores each new JPEG and its metadata in a single Redis string (`photo:<uuid>:data`). The value contains a four-byte big-endian metadata length, UTF-8 JSON metadata, then the original JPEG bytes. This is one atomic SET, with an optional expiration. Previously saved chunked photos remain readable by their original QR URLs.

The client enforces a maximum of 4,000,000 bytes, below the standard Vercel 4.5 MB function payload limit. If needed, it reduces JPEG quality and then dimensions; the server advertises any lower configured limit. The review screen retains the original image if an upload fails.

### Verify your deployment

- In Vercel Project Settings > Environment Variables, set `REDIS_URL` for Production (and Preview if needed). Copy the exact Redis Cloud connection string from the Connect screen. Use `rediss://` only for a TLS-enabled endpoint; use the supplied port and credentials. Redeploy after changing environment variables.
- Open `https://your-app.vercel.app/api/health`. A successful response is `{"ok":true,"redis":"connected","check":"ping"}`. This verifies connectivity and authentication, but not write permissions.
- Run `npm run test:deployment -- https://your-app.vercel.app` to POST a small synthetic JPEG and download it again, checking byte-for-byte equality. This creates one ordinary test photo in Redis (it follows your photo expiration policy).
- If the health check or upload fails, review Vercel Runtime Logs for `[redis]`, `[health]`, or `[photos:save]`. Diagnostic codes include `REDIS_CONFIG`, `REDIS_AUTH`, `REDIS_TLS`, `REDIS_DNS`, `REDIS_NETWORK`, `REDIS_TIMEOUT`, `REDIS_PERMISSION`, `REDIS_CAPACITY`, and `REDIS_ERROR`. Credentials are not printed. Verify endpoint accessibility, TLS settings, ACLs, and free capacity in Redis Cloud.

Uploads are currently publicly accessible as in the original kiosk design. For public production use, protect photo creation with booth authentication or another access control and rate limiting to avoid database abuse; public QR retrieval by UUID remains a separate concern.

For a real wedding, choose a Redis Cloud plan with enough storage and bandwidth for the expected number of photos. `PHOTO_TTL_SECONDS` can be set to automatically expire photos after the wedding, such as `2592000` for 30 days.

## Wedding branding

The current visual system is intentionally white and blue. Replace the `OUR WEDDING` footer in `components/PhotoBooth.tsx` and the title/subtitle strings in that file with the couple's names/date before deployment.
