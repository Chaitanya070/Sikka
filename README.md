# SIKKA Storefront and Studio

This project keeps the original HTML, CSS, JavaScript and Canvas storefront and adds a small Node.js service with SQLite-backed catalogue data and a protected product studio. It uses Node built-ins only; there are no framework or database packages to install.

## Run locally

Install Node.js 22.5 or later, then run from the project directory:

```powershell
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173) for the storefront or [http://127.0.0.1:4173/admin](http://127.0.0.1:4173/admin) for the studio. Press Ctrl+C in the server terminal to stop it. The app creates `data/sikka.sqlite` and `uploads/` on first run. The five existing products are seeded without changing the supplied PNG files.

## First owner account

On the first server start, a one-time setup code is printed in that server terminal. Keep the terminal private, open `/admin`, enter the code, an owner email and a unique password of at least 12 characters. Initial owner setup is disabled after the first account is created. Sign-in uses scrypt password hashes, rate limits, random server-side sessions, an HttpOnly SameSite cookie and same-origin checks on writes. The server binds to `127.0.0.1` by default.

This is a local development foundation, not a production security certification. Before hosting publicly, configure HTTPS and secure cookies, add owner recovery and multi-user role management, deploy behind a reviewed reverse proxy, back up the database, and move uploads to durable object storage.

## Product administration

In `/admin`, the Products page lets the owner edit product name, slug, collection, category, description, SKU, price, MRP, badge, sizes, size-level stock, publication status, front/side image, scale, offsets and turn direction. Images must be PNG, JPEG or WebP and under 8 MB. New files are named with random IDs and are stored in `uploads/`; originals are not overwritten. Archiving hides a product from the storefront while retaining its record. The Rack preview switches between the stored side and front views.

Prices entered in the studio are INR; the database stores integer paise. Size stock must be configured before the customer Add to Bag control is enabled. Search and collection filtering use the live published catalogue. The shopping bag and wishlist use browser local storage only; they are not order or inventory records.

## Brand and product data

The storefront can still run as static files with a basic HTTP server and uses its built-in five-product data if `/api/products` is unavailable. With the Node service, the public catalogue comes from SQLite. Product front and side image paths are stored in the shared product records. Brand colors and typography remain CSS custom properties in `style.css`.

## What is not connected yet

There are no real prices, size availability, shipping rules, legal policies, contact details, tax settings, or payment credentials in the supplied project. The UI does not invent them. Checkout is deliberately disabled; the bag only calculates subtotals from owner-configured prices and does not create orders or claim payment. Customer accounts, order fulfilment, returns, discount codes, reviews, newsletters, shipping and payment-provider webhooks, full CMS modules, staff roles and analytics are not implemented. A real payment integration requires a provider account, server-side secrets and verified webhook setup. Do not deploy this foundation as a live store until these systems and business policies are configured and reviewed.

## Local audit status

On 2026-11-27, JavaScript syntax and project JSON configuration checks passed. A disposable local copy passed 14 HTTP smoke checks covering storefront/admin pages, catalogue reads, owner setup lock, authenticated access, product validation/create/publish/archive, SKU and size validation, WebP upload delivery, and logout. Product images are present as five front-view and five side-view PNGs. These checks do not validate the Firebase Emulator Suite or any deployed service. The local fixes keep SQLite and Firebase product validation closer, but no checkout/payment/order flow is implemented.

## Architecture

- Storefront: existing vanilla HTML, CSS and Canvas renderer.
- Service: Node.js built-in HTTP server (`server.mjs`).
- Persistent local catalogue, owners, sessions and audit entries: SQLite (`node:sqlite`).
- Uploaded product images: local `uploads/` directory.
- Public catalogue: `GET /api/products`.
- Owner endpoints: `/api/admin/*`, protected by the server session.

## Firebase integration foundation

The user supplied the existing Firebase project ID and web app config; they are set in `.firebaserc` and `firebase-config.js`. The authenticated CLI confirmed the project is active and confirmed the supplied web app (`SIKKA Website`). Localhost uses SQLite by default; Firebase mode activates on non-local hosts. The existing Hosting site is `https://sikka-2c2b4.web.app`; its returned `appId` differs from the listed web app ID and must be checked before any Hosting deployment. After the user approved Standard in `asia-south1`, a read-only database check found none and the default Standard Firestore database was created there. No product/customer data has been migrated. The Functions list command failed, so existing Functions state is unverified. Billing plan, Storage bucket state, Authentication providers, and deployed rules were not verified. No rules, functions, or site were deployed.

The storefront reads published products from Firestore and sends `view_item` and `add_to_cart` events to the supplied Analytics measurement ID, without customer PII. Studio uses Firebase Authentication custom claims and callable Cloud Functions for product administration. Inventory counts remain in a protected subcollection. Product images first upload to a private draft path; a callable function checks the actual file signature and copies valid PNG, JPEG, or WebP bytes to the public media path. Firestore and Storage rules deny unlisted access. The Firebase SDK is loaded from Google's official CDN only when a complete config is present, so blank-config local mode does not need that network dependency.

### Connect the existing project

1. Verify `.firebaserc` still points to `sikka-2c2b4`; `.firebaserc.example` is only a template.
2. The supplied web app config is in `firebase-config.js`. Web configuration is public by design; never place service-account keys or payment secrets there.
3. In the existing project's Authentication service, enable email/password sign-in and create/verify each intended owner account. Set the comma-separated `SIKKA_OWNER_EMAILS` allowlist in the ignored `functions/.env.sikka-2c2b4` file before deploying functions. Each verified account on the allowlist can bootstrap its own owner claim; other accounts are denied.
4. Install dependencies in `functions/`, inspect the existing project's services, run the Emulator Suite and security checks, and review the rules before deploying. Admin product writes and inventory changes go through callable functions.
5. Populate the existing products through Studio or use a separately reviewed migration. The local SQLite catalogue and uploads are not automatically copied to Firebase. Keep the local database and image files unchanged until the migrated records and media have been checked.

The Firebase files in this change are an implementation foundation and need project-specific emulator validation before deployment. The Firestore database exists, but the project’s rules, indexes, Storage rules, and callable Functions have not been deployed or verified against the live project. Checkout, orders, customer accounts, returns, discounts, payment-provider integration, and their callable business logic are not implemented. The shopping bag remains browser-local and the existing storefront intentionally does not claim to create orders or accept payment. Firebase Hosting is configured for the static pages; it does not host the local SQLite Node service.

Do not deploy functions until the existing project, owner email, enabled services, billing implications, and rules have been reviewed. No production deployment or data migration was performed.

SQLite and local uploads are suitable for single-instance development. Production use needs managed backups, durable object storage, migrations, monitoring and deployment-specific security controls.
