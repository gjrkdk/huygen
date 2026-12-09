# PDF fonts

Noto Sans, embedded in the draft invoice PDF (`src/pdf/invoice-pdf.tsx`).

- Source: the `@fontsource/noto-sans` npm package, version 5.3.1, files `noto-sans-latin-400-normal.woff` and `noto-sans-latin-700-normal.woff`. The files are copied unchanged.
- Upstream: Noto Project Authors, https://github.com/notofonts/latin-greek-cyrillic
- Subset: Latin, as made by Fontsource. Weights 400 (regular) and 700 (bold), no italics.
- Licence: SIL Open Font License 1.1, see `OFL.txt`. It must stay next to the font files.

To update, download the same two files from a newer `@fontsource/noto-sans` release, replace them and change the version above.
