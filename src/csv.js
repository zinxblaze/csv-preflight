(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CsvPreflight = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const DELIMITERS = [",", ";", "\t", "|"];

  function pushDiagnostic(list, severity, code, message, row, line) {
    list.push({ severity, code, message, row: row || null, line: line || null });
  }

  function parseCsv(input, delimiter) {
    if (typeof input !== "string") throw new TypeError("CSV input must be text.");
    if (typeof delimiter !== "string" || delimiter.length !== 1 || delimiter === '"' || delimiter === "\r" || delimiter === "\n") {
      throw new Error("Delimiter must be one character other than a quote or line break.");
    }
    const text = input.charCodeAt(0) === 0xFEFF ? input.slice(1) : input;
    const rows = [];
    const diagnostics = [];
    let cells = [];
    let field = "";
    let inQuotes = false;
    let afterQuote = false;
    let line = 1;
    let recordStartLine = 1;
    let recordNumber = 1;

    function endField() {
      cells.push(field);
      field = "";
      afterQuote = false;
    }
    function endRecord() {
      endField();
      rows.push({ cells, line: recordStartLine });
      cells = [];
      recordNumber += 1;
      recordStartLine = line;
    }
    function consumeNewline(index, preserve) {
      const isCRLF = text[index] === "\r" && text[index + 1] === "\n";
      const token = isCRLF ? "\r\n" : text[index];
      if (preserve) field += token;
      line += 1;
      return isCRLF ? index + 1 : index;
    }

    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (inQuotes) {
        if (char === '"') {
          if (text[index + 1] === '"') {
            field += '"';
            index += 1;
          } else {
            inQuotes = false;
            afterQuote = true;
          }
        } else if (char === "\r" || char === "\n") {
          index = consumeNewline(index, true);
        } else {
          field += char;
        }
        continue;
      }

      if (afterQuote) {
        if (char === delimiter) {
          endField();
          continue;
        }
        if (char === "\r" || char === "\n") {
          index = consumeNewline(index, false);
          endRecord();
          continue;
        }
        if (char === " " || char === "\t") {
          pushDiagnostic(diagnostics, "warning", "whitespace-after-quote", "Whitespace appears after a closing quote before the next delimiter or line break.", recordNumber, line);
          field += char;
          afterQuote = false;
          continue;
        }
        pushDiagnostic(diagnostics, "error", "characters-after-quote", "Unexpected character after a closing quote.", recordNumber, line);
        field += char;
        afterQuote = false;
        continue;
      }

      if (char === delimiter) {
        endField();
      } else if (char === "\r" || char === "\n") {
        index = consumeNewline(index, false);
        endRecord();
      } else if (char === '"') {
        if (field.length === 0) {
          inQuotes = true;
        } else {
          pushDiagnostic(diagnostics, "error", "quote-in-unquoted-field", "A quote appears inside an unquoted field.", recordNumber, line);
          field += char;
        }
      } else {
        field += char;
      }
    }

    if (inQuotes) {
      pushDiagnostic(diagnostics, "error", "unterminated-quote", "A quoted field was not closed before the end of the file.", recordNumber, recordStartLine);
    }
    if (field.length > 0 || cells.length > 0 || (text.length > 0 && !/[\r\n]$/.test(text))) {
      endField();
      rows.push({ cells, line: recordStartLine });
    }
    return { rows, diagnostics };
  }

  function detectDelimiter(text) {
    const scores = DELIMITERS.map((delimiter) => {
      const parsed = parseCsv(text.slice(0, 65536), delimiter);
      const useful = parsed.rows.filter((row) => row.cells.some((cell) => cell.trim() !== ""));
      const widths = useful.map((row) => row.cells.length);
      const width = widths.length ? Math.max(...widths) : 1;
      const consistent = widths.filter((n) => n === width).length;
      return { delimiter, width, consistency: consistent / Math.max(1, widths.length), sampleRows: widths.length };
    });
    scores.sort((a, b) => {
      const aScore = a.width > 1 ? a.width * 10 + a.consistency + Math.min(a.sampleRows, 10) / 100 : 0;
      const bScore = b.width > 1 ? b.width * 10 + b.consistency + Math.min(b.sampleRows, 10) / 100 : 0;
      return bScore - aScore;
    });
    return scores[0].delimiter;
  }

  function analyzeCsv(input, requestedDelimiter) {
    if (typeof input !== "string") throw new TypeError("CSV input must be text.");
    const bom = input.charCodeAt(0) === 0xFEFF;
    const text = bom ? input.slice(1) : input;
    const delimiter = requestedDelimiter === "auto" || !requestedDelimiter
      ? detectDelimiter(text)
      : requestedDelimiter;
    const parsed = parseCsv(text, delimiter);
    const diagnostics = parsed.diagnostics.slice();

    if (!text.trim()) {
      pushDiagnostic(diagnostics, "error", "empty-file", "The file is empty.");
      return makeReport(delimiter, [], diagnostics, 0, 0);
    }
    if (!parsed.rows.length) {
      pushDiagnostic(diagnostics, "error", "no-records", "No CSV records were found.");
      return makeReport(delimiter, [], diagnostics, 0, 0);
    }
    if (bom) pushDiagnostic(diagnostics, "info", "utf8-bom", "A UTF-8 byte-order mark was detected and ignored.");

    const header = parsed.rows[0].cells;
    const headerNames = new Map();
    header.forEach((value, index) => {
      const trimmed = value.trim();
      if (!trimmed) {
        pushDiagnostic(diagnostics, "error", "blank-header", `Header column ${index + 1} has no name.`, 1, parsed.rows[0].line);
      } else {
        const key = trimmed.toLocaleLowerCase("en-US");
        if (headerNames.has(key)) {
          pushDiagnostic(diagnostics, "error", "duplicate-header", `Header "${trimmed}" duplicates column ${headerNames.get(key)} (case-insensitive).`, 1, parsed.rows[0].line);
        } else {
          headerNames.set(key, index + 1);
        }
      }
    });

    let blankRows = 0;
    let malformedRows = 0;
    let duplicateRows = 0;
    const seenRows = new Set();
    const dataRows = parsed.rows.slice(1);
    dataRows.forEach((record, offset) => {
      const rowNumber = offset + 2;
      const isBlank = record.cells.every((cell) => cell.trim() === "");
      if (isBlank) {
        blankRows += 1;
        pushDiagnostic(diagnostics, "warning", "blank-row", "This record is completely blank.", rowNumber, record.line);
        return;
      }
      if (record.cells.length !== header.length) {
        malformedRows += 1;
        pushDiagnostic(diagnostics, "error", "column-count", `Expected ${header.length} fields, found ${record.cells.length}.`, rowNumber, record.line);
      }
      const key = JSON.stringify(record.cells);
      if (seenRows.has(key)) {
        duplicateRows += 1;
        pushDiagnostic(diagnostics, "warning", "duplicate-row", "This data row duplicates an earlier row exactly.", rowNumber, record.line);
      } else {
        seenRows.add(key);
      }
    });

    return makeReport(delimiter, header, diagnostics, dataRows.length, blankRows, {
      malformedRows, duplicateRows,
      nonBlankRows: dataRows.length - blankRows,
      preview: parsed.rows.slice(0, 6).map((row) => row.cells),
    });
  }

  function makeReport(delimiter, headers, diagnostics, recordCount, blankRows, extra) {
    const errors = diagnostics.filter((item) => item.severity === "error").length;
    const warnings = diagnostics.filter((item) => item.severity === "warning").length;
    return {
      delimiter: delimiter === "\t" ? "TAB" : delimiter,
      headers,
      recordCount,
      blankRows,
      malformedRows: extra ? extra.malformedRows : 0,
      duplicateRows: extra ? extra.duplicateRows : 0,
      nonBlankRows: extra ? extra.nonBlankRows : 0,
      diagnostics,
      errors,
      warnings,
      ok: errors === 0,
      preview: extra ? extra.preview : [],
    };
  }

  return { parseCsv, detectDelimiter, analyzeCsv };
});
