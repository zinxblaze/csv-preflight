# CSV Preflight

A small CSV structure checker that runs entirely in your browser. It is designed for the moment before you import an export into a spreadsheet, database, or another tool.

**[Open CSV Preflight](https://csv-preflight-orq.pages.dev/)**

## Checks

- Empty files and blank records.
- Empty header cells and duplicate headers (case-insensitive).
- Rows with a different number of fields than the header.
- Exact duplicate data rows.
- Common malformed quoting, including an unclosed quoted field.
- Comma, semicolon, tab, and pipe delimiters, with a best-effort auto-detect option.
- UTF-8 byte-order marks, which are ignored before parsing and reported.

It understands quoted delimiters, escaped double quotes, and newlines inside quoted fields. It accepts UTF-8 files up to 20 MB. Use the delimiter selector when auto-detection does not match an unusual file.

## Privacy

The selected file is read by the browser's File API and parsed locally. There is no upload endpoint, server-side processing, analytics, or third-party dependency. The app does not modify the source file. You can export the findings as JSON.

## Run locally

Open `index.html` in a current browser. No build step is required.

## Development

Requires Node.js 18 or newer.

```sh
npm test
```

Tests cover quoted fields, escaped quotes, multiline records, physical line numbers, delimiter detection, headers, ragged rows, duplicates, malformed quotes, and blank records.

## Scope and known limits

This is a structural preflight, not a full CSV validator or data-quality platform. It does not infer dates or types, check business rules, repair files, or guarantee that another application interprets values the same way. Auto-detection is heuristic; explicitly choose a delimiter when needed. The parser accepts RFC 4180-style double-quoted fields, and flags non-standard quote placement.

## License

MIT. See [LICENSE](LICENSE).

Auto-detection favors rows that match the header width. For single-column files, irregular headers or ties, choose the delimiter manually and check the preview.
