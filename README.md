# SIKKA

Static HTML, CSS and JavaScript storefront with a Vercel Function that lets Studio publish shared catalogue content to this GitHub repository.

## Enable Studio publishing

1. Connect this repository to a Vercel project and deploy it. Vercel should use the repository root as the project root; no build command is needed.
2. In GitHub, create a fine-grained personal access token limited to `Chaitanya070/Sikka`, with **Contents: Read and write** permission. Do not put this token in website code or send it in chat.
3. In Vercel, open **Project Settings → Environment Variables** and add:
   - `GITHUB_TOKEN` — the fine-grained token
   - `SIKKA_STUDIO_SECRET` — a separate strong password for Studio publishing
   - `GITHUB_REPOSITORY` — `Chaitanya070/Sikka` (optional; this is the default)
   - `GITHUB_BRANCH` — `main` (optional; this is the default)
4. Apply the variables to Production (and Preview if needed), then redeploy so the Function receives them.
5. Open `/admin.html` on the deployed site. On the first save in each browser session, enter `SIKKA_STUDIO_SECRET` when prompted. Studio commits the shared `store-content.json` file to GitHub; Vercel then redeploys the storefront.

The storefront fetches `store-content.json` as its shared source. Existing browser-only edits are kept in local storage; if they differ from the shared file, Studio offers **Load shared version** or **Publish this browser** so neither version is silently discarded.

The GitHub token is only used by `api/store-content.js` on Vercel. The shared content file is public storefront content and should not contain secrets or private customer information.
