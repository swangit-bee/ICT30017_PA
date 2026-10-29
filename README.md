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

## Legacy Firebase (removed)

This project previously used Firebase for some admin pages. Firebase has been removed
from the codebase and replaced with Supabase where applicable. A small compatibility
shim (`admin-js/firebase-shim.js`) remains to provide the legacy functions used by
older admin scripts (`loadFirebaseData`, `watchFirebaseData`, `setFirebaseData`, etc.).

If you are migrating fully to Supabase, replace shim-backed calls with `loadData`/`watchData`
from `admin-js/supabase-loader.js` and remove the shim.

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


