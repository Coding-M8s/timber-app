import { describe, expect, test } from "bun:test";
import { mergeFile } from "../src/shared/structural-merge";
import { printUnit } from "../src/shared/structural-merge/outline";
import { outlineOf } from "../src/shared/structural-merge/parse";

const page = (head: string[], body = "<div id=\"root\"></div>") => ["<!doctype html>", "<html>", "<head>", ...head, "</head>", "<body>", body, "</body>", "</html>", ""].join("\n");

const charset = "<meta charset=\"utf-8\">";
const color = "<meta name=\"theme-color\" content=\"#000\">";
const title = "<title>App</title>";
const base = page([charset, color, title]);
const merge = (ours: string, theirs: string, from = base, path = "index.html") => mergeFile({ path, base: from, ours, theirs });
const refused = (ours: string, theirs: string) => expect(merge(ours, theirs).ok).toBe(false);

describe("merging HTML by its head", () => {
	const edited = color.replace("#000", "#fff");
	const manifest = "<link rel=\"manifest\" href=\"./app.webmanifest\">";
	const capable = "<meta name=\"mobile-web-app-capable\" content=\"yes\">";

	test("gives the file back from its outline", () => {
		const outline = outlineOf("a.html", base);
		expect(outline?.ok && printUnit(outline.unit)).toBe(base);
	});

	test.each(["index.html", "index.htm"])("keeps an edited meta and the keyed elements added behind it in %s", path => {
		const result = merge(page([charset, edited, title]), page([charset, color, manifest, capable, title]), base, path);
		expect(result).toMatchObject({ ok: true, text: page([charset, edited, manifest, capable, title]) });
	});

	test("keeps metas both sides add at one place", () => {
		const other = "<meta name=\"author\" content=\"a\">";
		const result = merge(page([charset, color, capable, title]), page([charset, color, other, title]));
		expect(result).toMatchObject({ ok: true, text: page([charset, color, capable, other, title]) });
	});

	test("refuses one meta changed two ways", () => {
		refused(page([charset, edited, title]), page([charset, color.replace("#000", "#111"), title]));
	});

	test.each([
		["scripts", "<script src=\"a.js\"></script>", "<script src=\"b.js\"></script>"],
		["stylesheets", "<link rel=\"stylesheet\" href=\"a.css\">", "<link rel=\"stylesheet\" href=\"b.css\">"],
		["styles", "<style>a { color: red }</style>", "<style>a { color: blue }</style>"],
		["one name with two contents", "<meta name=\"author\" content=\"a\">", "<meta name=\"author\" content=\"b\">"],
	])("refuses %s added by both", (_name, one, other) => {
		refused(page([charset, color, one, title]), page([charset, color, other, title]));
	});

	test("refuses both changing the same text of the body", () => {
		refused(page([charset, color, title], "<p>one two</p>"), page([charset, color, title], "<p>three</p>"));
	});

	test.each([
		["a tag closed that was not opened", "<meta name=\"a\" content=\"b\"></metas>"],
		["a tag that is not closed", "<title>x"],
	])("refuses a head with %s", (_name, broken) => {
		refused(page([charset, edited, title]), page([charset, color, broken, title]));
	});
});

describe("one tag both sides add at two places", () => {
	const page = (...head: string[]) => ["<!doctype html>", "<html>", "<head>", ...head.map(line => `\t${line}`), "</head>", "<body></body>", "</html>", ""].join("\n");
	const [a, b, c, sheet] = ['<meta name="a" content="1">', '<meta name="b" content="2">', '<meta name="c" content="3">', '<link rel="stylesheet" href="s.css">'];

	test("is refused, not written twice", () => {
		const result = mergeFile({ path: "a.html", base: page(a!, b!, c!), ours: page(a!, sheet!, b!, c!), theirs: page(a!, b!, c!, sheet!) });
		expect(result.ok).toBe(false);
	});
});
