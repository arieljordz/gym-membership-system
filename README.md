# 🏋️ Gym Membership Information System (MERN)

A production-ready **Gym Membership Information System** built with the **MERN stack**
(MongoDB, Express.js, React.js, Node.js). It supports member self-service and full
admin management: membership plans, promotions, manual payments with proof upload,
secure QR membership passes, QR scanning for gym entry, attendance tracking, expiry
notifications, dashboards, and exportable reports (PDF/Excel).

---

## ✨ Features

### 👤 Member
- Register / login with JWT (access + refresh tokens), email verification & password reset
- Browse membership plans (Daily / Weekly / Monthly) with auto-applied promotions
- Subscribe and submit a manual payment with proof-of-payment upload
- **Live QR pass** that changes every 30 seconds once payment is approved, so screenshots and shared
  photos stop working; it keeps working offline
- **Installable app** (add to home screen); opens and shows the live QR pass without signal
- **How busy is the gym?** — people in now and typical check-ins per hour
- View current membership, attendance history, and payment history
- Personal dashboard with membership status and days remaining
- **Early renewal**: a plan bought while still covered starts when the current one ends (no lost days);
  "Renew" buttons and renew links in expiry emails; resume an unpaid subscription
- Download a numbered **PDF receipt** for every approved payment
- Profile management & password change

### 🛠️ Admin / Staff
- **Dashboard analytics** — members, revenue, attendance trends (Chart.js)
- **Plans** — full CRUD + activate/deactivate
- **Promotions** — discount %, validity window, activate/deactivate
- **Payments** — review proof, approve (auto-activates membership + issues QR) or reject
- **Members** — manage users, roles, enable/disable, delete
- **Subscriptions** — view & filter all subscriptions; **freeze / resume** a membership (optionally until a
  date, max 90 days); the end date and any queued renewal move back by the frozen time
- **Front Desk** (staff/admin) — find or register a member, take an in-person payment, activate instantly,
  print the receipt
- **Receipts** — official receipt numbers (`OR-<year>-000001`) assigned on approval
- **QR Scanner** (staff/admin) — camera scan or manual paste of the live code; **check in by name** for
  members who forgot their phone (logged as manual); **who's in the gym now**
- **Insights** (admin) — members at risk (active but no visit in 14+ days), renewal rate, monthly
  run-rate, revenue vs the previous 30 days, memberships expiring unrenewed, promo performance
- **Occupancy & peak hours** card on the admin dashboard
- **Attendance** — filter, view, export (Excel/PDF)
- **Backup and restore** (admin) — download all data as one file and put it back
- **Reports** — membership / revenue / attendance, export as PDF or Excel
- Automated **expiry reminders** (7 / 3 / 1 days, skipped once renewed) + auto-expire and auto-resume of
  frozen memberships via an hourly scheduler

---

## 🧱 Tech Stack

| Layer    | Technology |
|----------|------------|
| Frontend | React 18, Vite 6, Redux Toolkit, React Router 6, Axios, Bootstrap 5 (dark mode), Chart.js, html5-qrcode, qrcode.react, react-toastify |
| Backend  | Node.js, Express 4, Mongoose 8, JWT, bcryptjs, Multer, QRCode + HMAC, ExcelJS, PDFKit, node-cron, Nodemailer |
| Database | MongoDB |
| Security | Helmet, CORS, rate-limiting, express-validator, signed QR payloads |

---

## 📁 Folder Structure

```
gym-membership-system/
├── server/                     # Express + MongoDB API
│   ├── server.js               # entry: connect DB, start schedulers, listen
│   ├── .env.example
│   └── src/
│       ├── app.js              # express app + middleware + routes
│       ├── config/             # env, db, cloudinary
│       ├── utils/              # logger, ApiError, ApiResponse, token, qrcode, email, exporters
│       ├── models/             # 9 Mongoose models
│       ├── middleware/         # auth, rbac, error, validate, upload, audit
│       ├── services/           # membership, notification, scheduler
│       ├── controllers/        # 9 controllers
│       ├── routes/             # 11 route files
│       └── seed/seed.js        # demo data seeder
│
├── client/                     # React + Vite SPA
│   ├── vite.config.js          # dev proxy -> :5000
│   └── src/
│       ├── main.jsx / App.jsx  # bootstrap + router
│       ├── api/axios.js        # axios instance + interceptors
│       ├── app/store.js        # redux store
│       ├── features/           # auth & theme slices
│       ├── components/         # Layout, Sidebar, Navbar, QRCard, ...
│       ├── pages/              # auth, member, admin, staff pages
│       └── utils/              # format, constants, download
│
└── docs/
    ├── API.md                  # REST API reference
    └── SCHEMA.md               # database schema + ER diagram
```

---

## 🚀 Getting Started

### Prerequisites
- Node.js 20.19+ (tested on v22)
- MongoDB running locally (`mongodb://127.0.0.1:27017`) or a MongoDB Atlas URI

### 1. Backend
```bash
cd server
cp .env.example .env        # then edit values (or use defaults for local dev)
npm install
npm run seed                # creates demo users, plans, promos, sample data
npm run dev                 # starts API on http://localhost:5000
```

### 2. Frontend
```bash
cd client
cp .env.example .env        # VITE_API_URL=/api (proxied to :5000)
npm install
npm run dev                 # starts SPA on http://localhost:5173
```

Open **http://localhost:5173**.

---

## 🔑 Demo Credentials

| Role   | Email              | Password      |
|--------|--------------------|---------------|
| Admin  | admin@demo.test    | Admin@12345   |
| Staff  | staff@demo.test    | Staff@12345   |
| Member | member@demo.test   | Member@12345  |

> John already has an **active** membership with an approved payment, an issued QR pass,
> and sample attendance logs — perfect for testing the scanner and dashboards.

---

## 🔐 Environment Variables (server/.env)

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | API port | `5000` |
| `CLIENT_URL` | Address of the site: used in email links, and in production the only site allowed to call the API | `http://localhost:5173` |
| `TRUST_PROXY` | How visitors are told apart for the request limits: the number of proxies in front of the server, or `cf-connecting-ip` on hosts behind Cloudflare such as Render | `1` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/gym_membership` |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | JWT signing secrets (must differ) | **required in prod**, ≥ 32 chars |
| `JWT_ACCESS_EXPIRES` / `JWT_REFRESH_EXPIRES` | Token lifetimes | `15m` / `7d` |
| `QR_SECRET` | HMAC secret for signing QR passes | **required in prod**, ≥ 32 chars |
| `QR_STATIC_ALLOWED` | Also accept the old fixed (printed / screenshot) QR codes | `false` |
| `APP_TIMEZONE` | Gym's IANA time zone: day boundaries, reports, dashboard, reminder schedule | `Asia/Manila` |
| `GYM_NAME` / `GYM_ADDRESS` / `GYM_CONTACT` | Shown on receipts and emails | `FitZone Gym` / — / — |
| `SMTP_USER` / `SMTP_PASS` | Gmail address and app password for sending email (optional; logs to console if unset) | — |
| `CLOUDINARY_*` | Image uploads (optional; falls back to local `server/uploads`, which Render wipes on every deploy) | — |
| `DATABASE_LIMIT_MB` | Size limit of the database plan, such as `512` on Atlas's free one; lets a restore refuse in time when it won't fit (optional) | — |
| `CLIENT_DIST` | Folder with the built client (only needed by tests) | `client/dist` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Seed admin credentials | see table above |

With `NODE_ENV=production` the API refuses to start if `MONGODB_URI`, `CLIENT_URL`,
`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` or `QR_SECRET` is missing, too short or
still a development default, and `npm run seed` refuses to run (it wipes all data).

---

## ☁️ Deployment (Render)

The app runs as **one Render web service**. With `NODE_ENV=production` the server also serves the
built client from `client/dist`, so pages and API share one address. Without a build, or in
development, the server is API-only.

| Setting | Value |
|---------|-------|
| Service type | Web Service (Node) |
| Branch | `main` |
| Root Directory | *(empty)* |
| Build Command | `npm ci --prefix server && npm ci --prefix client --include=dev && npm run build` |
| Start Command | `npm start` |
| Health Check Path | `/api/health` |

`--include=dev` is required: Vite is a dev dependency, and with `NODE_ENV=production` npm would skip it
("vite: not found").

Environment variables:

- **Required:** `NODE_ENV=production`, `NODE_VERSION=22`, `TRUST_PROXY=cf-connecting-ip`,
  `CLIENT_URL` (the service's own `https://...onrender.com` address), `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `QR_SECRET`
- **Needed for payment photos:** `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- **Optional:** `SMTP_USER`, `SMTP_PASS`, `APP_TIMEZONE`, `GYM_NAME`, `GYM_ADDRESS`, `GYM_CONTACT`
  (Render's free plan blocks outgoing email ports, so emails need a paid instance)
- **Don't set** `PORT` (Render does) or `VITE_API_URL` (the client uses `/api`)

If the address changes, update `CLIENT_URL`: with the wrong value every sign-in is refused with a 403.
The database must allow the service's outbound IP addresses (Render: **Connect → Outbound**).

---

## 🧾 QR Membership Pass & Scanning

- On payment approval, the server issues a QR pass with a random per-pass secret (only ever sent to
  the member who owns it).
- The member app shows a **live code** `G2:<code>:<window>:<otp>`: `window` is the current 30-second
  slot and `otp` an HMAC-SHA256 of `code:window` with the pass secret. It is computed on the phone, so
  it works offline; the server accepts up to 2 slots of clock drift either way. A screenshot stops
  working after about a minute.
- The **Scanner** page (staff/admin) reads the QR via camera (or manual paste) and
  `POST /api/attendance/scan`. The server checks the code and membership status, then records an
  attendance log with a result: `granted`, `denied_expired`, `denied_inactive`, or `not_found`.
- No phone? Staff search the member by name and `POST /api/attendance/check-in { memberId }`; the
  log is marked `method: "manual"`.
- Old fixed (signed JSON) codes are refused unless `QR_STATIC_ALLOWED=true` (for gyms that print cards).

### Offline app (PWA)

The client ships a web app manifest and a service worker (`client/public/sw.js`, production builds
only). It caches the app shell and the member's last membership, profile and attendance responses,
so the live QR opens without signal. The cached data is cleared on logout or when the session expires.

Pages open from the cached app shell, also while the server is down. Each build that differs gets its own
cache (`client/vite.config.js` fills in the version and file list), and a new version takes over when the
visitor presses **Reload** in the "A new version is ready" message.

### When the server is asleep

Free hosting stops the server after a quiet period, and starting it again takes up to about a minute. Until
the server has answered once, `client/src/api/serverWatch.js` watches the GET requests: after 4 seconds, or
when the server can't be reached, a message appears above the page. Failed requests are retried up to 12 times
and the page then continues by itself. Requests that change data are never repeated.

The page itself comes from the same server, so this only helps **returning** visitors, whose browser has the app
in its cache. On a first visit the hosting's own loading screen appears instead.

**Installing:** the **Install app** button is on the home page, and in the top bar after signing in. Open the deployed site (HTTPS, or `localhost` after `npm run build && npm --prefix client run preview`).
- Chrome / Edge / Android: the button opens the browser's install dialog.
- iPhone / iPad, and browsers without that dialog: the button shows the steps, such as **Share → Add to Home Screen**.

The installed app opens on `/dashboard` and has shortcuts to the QR pass and attendance (long-press the icon).
The service worker is only registered in production builds, so use a production build to test installing.

---

## 💾 Backup & Restore

**On the Backup page (admin):** *Download a backup* saves everything in one file; *Restore a backup* checks a file,
shows the record counts now and in the backup, makes you download a backup of now, and then replaces all data.
Both ask for your password again. During a restore nobody can change anything; afterwards members and staff sign in
again and open devices reload.

| | Downloaded file | `npm run backup` |
|---|---|---|
| Members, staff, plans, promotions, subscriptions, payments, check-ins, QR passes, notifications, receipt counters | ✅ | ✅ |
| Admin accounts, activity log | — | ✅ |
| Sign-in sessions, email and reset links, sent-reminder marks | — | — |
| Payment photos (only their links) and the values in `.env` | — | — |

**Keep backups private.** They hold personal data, password hashes and the keys of the QR passes.

**On the server**, from the `server` folder:

```bash
npm run backup                              # saves the database in MONGODB_URI to server/backups (ignored by git)
npm run restore -- <file> <new database>    # only into an empty database; a name or a full mongodb:// address
```

To use the production settings: `node --env-file=.env.production src/scripts/backup.js`. Render wipes its disk on
every deploy, so run this on your own computer. After losing everything: restore into a new database, set `MONGODB_URI` to it and
restart the app. Use a file from `npm run backup` for that, because a downloaded file has no admin login.

Good to know:
- A restore never changes admin accounts, and never lowers the receipt counter: numbers that were already given out
  aren't used again.
- It is all or nothing. The data is loaded into temporary tables (`restore_tmp_...`) and swapped in at the end, so the
  database briefly needs room for both. A server that stops during the swap finishes it at the next start.
- The page accepts files up to 50 MB (400 MB unpacked); the command has no limit.
- After changing a model so that old records no longer fit, raise `format.version` in
  `server/src/services/backup/format.js`. A new collection must be added to `tables.js` next to it.

---

## 📊 Reports & Exports

Admin can export **membership**, **revenue**, and **attendance** reports as **Excel**
(ExcelJS) or **PDF** (PDFKit) with optional date ranges. Attendance logs are also
exportable from the Attendance page.

---

## 📚 Documentation
- [`docs/API.md`](docs/API.md) — full REST API reference
- [`docs/SCHEMA.md`](docs/SCHEMA.md) — database schema & ER diagram

---

## 🎭 End-to-end tests (Playwright)

The tests in `e2e/tests` click through the app in Chromium: signing in, page access per role, paying for a
plan and getting it approved or rejected, scanning the QR pass, the front desk, plan management, the phone layout,
and opening the app while the server is asleep or stopped.

```bash
npm run install:all         # once: installs the root, server and client packages
npm run test:e2e:install    # once: downloads the test browser
npm run test:e2e            # run everything
npm run test:e2e:ui         # pick and watch tests
npm run test:e2e:report     # open the last report (screenshots and traces of failures)
```

Each run builds the client and starts the app on port 5055 with a freshly seeded `gym_e2e` database, so it
needs a local MongoDB (`TEST_MONGO_URL`, default `mongodb://127.0.0.1:27017`). It doesn't use `server/.env`:
your own database, email and Cloudinary accounts are never touched. CI runs these tests on every push/PR.

---

## 📜 Available Scripts

**server**
- `npm run dev` — start API with nodemon
- `npm start` — start API
- `npm run seed` — seed demo data
- `npm run backup` / `npm run restore` — see [Backup & Restore](#-backup--restore)
- `npm test` — API, page-serving, service worker and sleeping server tests (Node's built-in test runner). Needs a MongoDB server at
  `TEST_MONGO_URL` (default `mongodb://127.0.0.1:27017`); each test file uses its
  own throwaway database. CI runs these and the client build on every push/PR.

**client**
- `npm run dev` — Vite dev server
- `npm run build` — production build
- `npm run preview` — preview the production build

---

## 📄 License
MIT — for educational/demo use.
