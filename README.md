# Bloomerang In-Kind Gift Demo — Vercel

This package is ready to deploy to Vercel. The files in this folder must be at the repository root.

## Required root structure

```text
index.html
api/
  in-kind-gift.js
package.json
vercel.json
```

Do not place these files inside another `InKindGiftForm-Vercel` folder unless you set that folder as the Vercel **Root Directory**.

## Deploy

1. Create a GitHub repository.
2. Upload the contents of this folder to the repository root.
3. Import the repository into Vercel.
4. In Vercel project settings, leave **Root Directory** blank if the files are at the repository root.
5. Add the environment variables:
   - `BLOOMERANG_PRIVATE_KEY`
   - `BLOOMERANG_FUND_ID`
6. Deploy.

Vercel automatically detects `api/in-kind-gift.js`; no `functions` entry is required in `vercel.json`.


## Temporary API diagnostics

If a submission fails while testing, add this Vercel environment variable and redeploy:

```text
DEBUG_ERRORS=true
```

The form will then show the Bloomerang API response after the generic error. Remove `DEBUG_ERRORS` or set it to `false` before sharing the site broadly.
