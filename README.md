# ICT30017_PA

Cafe Admin Wireframes

Files created:
- index.html — Dashboard wireframe
- reports.html — Reports wireframe
- approvals.html — Admin Approval wireframe
- css/style.css — shared grayscale styles
- js/main.js — small interactions (mock real-time orders)

Open `index.html`, `reports.html`, or `approvals.html` in a browser to view the grayscale wireframes.
 
Colored M Cafe admin panel (high-fidelity, warm palette):
- m_index.html — Dashboard (colored)
- m_reports.html — Reports (colored)
- m_approvals.html — Admin Approval (colored)
- css/mstyle.css — colored design system and layout
- js/mmain.js — interactions for colored panels (mock live orders)

Open `m_index.html`, `m_reports.html`, or `m_approvals.html` in a browser to preview the high-fidelity version.

## Firebase Setup (Admin Pages)

Firebase has been wired into all `admin-*.html` pages using CDN scripts and shared files:

- `js/firebase-config.js`
- `js/firebase-client.js`

### 1) Create Firebase Project

1. Go to Firebase Console and create/select a project.
2. In **Project settings** > **Your apps**, add a **Web app**.
3. Copy the Firebase config object values.

### 2) Enable Services

1. **Authentication**: enable at least Email/Password provider (if you plan login).
2. **Realtime Database**: create database in production or test mode.

### 3) Add Your Config

Open `js/firebase-config.js` and replace placeholder values:

- `apiKey`
- `authDomain`
- `projectId`
- `messagingSenderId`
- `appId`

Once these are filled, Firebase auto-initializes and exposes:

- `window.firebaseServices.app`
- `window.firebaseServices.auth`
- `window.firebaseServices.db`

### 4) Run Locally

Serve with a local web server (recommended):

```bash
python3 -m http.server 8000
```

Then open:

- `http://localhost:8000/admin-dashboard.html`

### 5) Optional Realtime Database Rules (Development)

Use permissive rules only temporarily while testing:

```json
{
  "rules": {
    ".read": true,
    ".write": true
  }
}
```

Tighten rules before production deployment. Example production rules:

```json
{
  "rules": {
    ".read": "auth != null",
    ".write": "auth != null"
  }
}
```

### 6) Seed Database with Mock Data

You can populate your Realtime Database with the project's mock data for testing.

1. Open any admin page (for example `http://localhost:8000/admin-dashboard.html`).
2. Open the browser DevTools Console.
3. Run:

```javascript
// then run
seedMockData();
```

This will write `menu`, `orders`, `staff`, and basic `settings` into your Realtime Database. Use with caution — it will overwrite those paths.

## Shared Menu Contract

All three app roles should read the same realtime menu path:

- `menu/{itemId}` for each drink/item

Use the normalized menu fields documented in [MENU_SCHEMA_AND_ROLES.md](MENU_SCHEMA_AND_ROLES.md):

- `name`
- `category`
- `price` or `priceHot`/`priceCold`
- `description`
- `imageUrl`
- `available`
- `createdAt`
- `updatedAt`

Role summary:

- Admin: full create/edit/delete/image/availability control
- Staff: availability only
- Customer: read-only menu display

Deploy `database.rules.json` so staff can only toggle availability and customer pages can only read.