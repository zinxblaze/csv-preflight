const test = require("node:test");
const assert = require("node:assert/strict");
const { parseCsv, detectDelimiter, analyzeCsv } = require("../src/csv.js");

test("parses quoted delimiters, escaped quotes, and embedded newlines", () => {
  const parsed = parseCsv('name,note\r\nA,"said ""hello"""\r\nB,"two\nlines"\r\n', ",");
  assert.deepEqual(parsed.rows.map((row) => row.cells), [
    ["name", "note"], ["A", 'said "hello"'], ["B", "two\nlines"],
  ]);
  assert.equal(parsed.diagnostics.length, 0);
});

test("tracks physical line numbers for records after quoted newlines", () => {
  const parsed = parseCsv('a,b\n"x\ny",2\nz,3\n', ",");
  assert.equal(parsed.rows[2].line, 4);
});

test("detects semicolon and tab delimiters", () => {
  assert.equal(detectDelimiter("a;b\n1;2\n3;4\n"), ";");
  assert.equal(detectDelimiter("a\tb\n1\t2\n"), "\t");
});

test("reports blank headers, case-insensitive duplicates, ragged and duplicate rows", () => {
  const report = analyzeCsv('\uFEFFName,name,\nAda,Lovelace,1\nGrace,Hopper\nAda,Lovelace,1\n', "auto");
  const codes = report.diagnostics.map((item) => item.code);
  assert.ok(codes.includes("utf8-bom"));
  assert.ok(codes.includes("duplicate-header"));
  assert.ok(codes.includes("blank-header"));
  assert.ok(codes.includes("column-count"));
  assert.ok(codes.includes("duplicate-row"));
  assert.equal(report.errors, 3);
  assert.equal(report.duplicateRows, 1);
});

test("reports unterminated and malformed quoted fields", () => {
  const unterminated = analyzeCsv('a,b\n"unfinished,2', ",");
  assert.ok(unterminated.diagnostics.some((item) => item.code === "unterminated-quote"));
  const malformed = analyzeCsv('a,b\nhello"there,2\n', ",");
  assert.ok(malformed.diagnostics.some((item) => item.code === "quote-in-unquoted-field"));
});

test("reports empty files and blank records without treating a final newline as a row", () => {
  assert.ok(analyzeCsv("", "auto").diagnostics.some((item) => item.code === "empty-file"));
  const report = analyzeCsv("a,b\n1,2\n\n3,4\n", ",");
  assert.equal(report.recordCount, 3);
  assert.equal(report.blankRows, 1);
});

test("punctuation in a single note cannot dominate delimiter detection", () => {
  const report = analyzeCsv("id;note\n1;red,green,blue,yellow\n2;plain");
  assert.equal(report.delimiter, ";");
  assert.equal(report.errors, 0);
});
