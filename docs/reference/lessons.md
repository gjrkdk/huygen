# Lessons

## PDF fonts failed to load in the Next dev server

- Symptom: in `pnpm dev`, downloading a PDF and finalising returned 500 with `ENOENT: open '/_next/static/media/noto-sans-latin-400-normal.<hash>.woff'`. `next build` plus `next start` worked.
- Cause: Turbopack treats `new URL("<literal path>", import.meta.url)` as a static asset and can rewrite it to a web path. The PDF font registration needs a file path on disk.
- Fix: build the font directory from `fileURLToPath(import.meta.url)` and `path.join`, which Turbopack does not treat as an asset. `invoice-pdf.test.ts` reads both font files from disk.
- Not reproduced: on the fix branch the old code rendered PDFs fine in dev, so the trigger in the reporter's setup was not identified. The fix removes the pattern known to cause it.
