# Tapp backend

Express API for the tailor booking app. The screens are in the Tapp-frontend repository.

## Run it on your computer

You need Node.js 22 or newer and MongoDB. With Docker, `docker compose up -d` starts a MongoDB.

```bash
npm install
cp .env.example .env     # set PLATFORM_ADMIN_EMAILS to your own email
npm run dev              # http://localhost:4000/api/health
```

Then start the frontend and open http://localhost:3000/login. Anyone can register with an email and password. Set the password of an address in `PLATFORM_ADMIN_EMAILS` with **Forgot password**, because its owner must confirm it. Without a Resend key, emails are printed in this terminal. Without S3, photos go to the `uploads` folder.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the server and restarts on changes |
| `npm test` | Runs the tests on a throwaway MongoDB (the first run downloads it) |
| `npm run typecheck`, `npm run lint` | Checks the code |
| `npm run build`, `npm start` | Builds and runs the production version |
| `npm run invite -- tailor@example.com` | Puts a tailor on the invited list, which matters only with `SIGNUP_MODE=invite`. The platform owner can also invite in the app, on the Invites page |

## How the code is arranged

```
src/
  server.ts       starts the server
  app.ts          Express setup and routes
  config/         settings read from .env
  middleware/     login check, shop check, errors, rate limits
  modules/        one folder per feature: model, schema, service, routes
  lib/            email, photo storage, database, helpers
tests/
```

Rules to keep when changing it:

- **Every query on products, slots, contacts and orders must include `shopId`.** `lib/tenant.ts` refuses one that does not, and `tests/tenancy.test.ts` tries to reach another shop's data. Add new tailor routes to that test.
- **Places in a slot change only through `takePlaces` and `freePlaces`**, which check the limit in one database step.
- **Balances are worked out from payments**, never stored.

## Put it online

Build the `Dockerfile`, or run `npm ci && npm run build && npm start`. Set the values in `.env.example`, with `NODE_ENV=production`. The server refuses to start when a required value is missing.

The frontend passes `/api` requests on to this server, so this server does not need a public address. If a web server such as nginx sends `/api` here directly, it must pass `X-Forwarded-For`. Set `TRUST_PROXY` to the number of proxies each request passes through.

### On Vercel

The repositories belong to a GitHub organization. Vercel's free plan deploys them only while they are public; private ones need the Pro plan. Make one project for each repository. `vercel.json` already sets the framework and the Mumbai region.

1. **MongoDB Atlas:** create a cluster in Mumbai and a database user. Vercel has no fixed addresses, so network access must allow `0.0.0.0/0`. Use a long random password.
2. **Backend project:** set these production variables, then deploy. Open `/api/health` to check that it answers `{"ok":true}`.

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `APP_URL` | The address of the frontend, such as `https://YOUR-SITE` |
| `MONGODB_URI` | From Atlas, with the database name `tapp` |
| `SESSION_SECRET`, `PROXY_SECRET` | Two different results of `openssl rand -hex 32` |
| `PLATFORM_ADMIN_EMAILS` | Your email |
| `RESEND_API_KEY`, `EMAIL_FROM` | From Resend, after you verify your domain there |
| `STORAGE`, `S3_BUCKET`, `S3_REGION` | `s3`, and your bucket |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | The keys of the AWS user |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional |

3. **Frontend project:** set `BACKEND_URL` to the backend's address and `PROXY_SECRET` to the same value as in the backend, then deploy.

The backend's own address is public, but it refuses requests without `PROXY_SECRET`. Turn off Vercel Authentication for the backend's production address, or the frontend cannot reach it.

### Google login

1. In [Google Cloud Console](https://console.cloud.google.com/auth/clients), create a project and an OAuth client of type **Web application**.
2. Add the redirect address `https://YOUR-SITE/api/auth/google/callback`, and `http://localhost:3000/api/auth/google/callback` for development.
3. Put the client ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

The Google button appears on the login page once both are set.

### Photos on Amazon S3

1. Create a bucket with **Block all public access** on.
2. Give the server's AWS user `s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` on `arn:aws:s3:::YOUR-BUCKET/*`.
3. Let the website upload to it, in the bucket's CORS settings:

```json
[{ "AllowedOrigins": ["https://YOUR-SITE"], "AllowedMethods": ["PUT", "GET"], "AllowedHeaders": ["content-type"], "MaxAgeSeconds": 3600 }]
```

4. Set `STORAGE=s3`, `S3_BUCKET` and `S3_REGION`.

To start before the bucket exists, set `STORAGE=none`. Everything works except adding photos.
