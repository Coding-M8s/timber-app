import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { AddSheet, ArrangedKeyBar, KeyTile } from "../src/phone/screens/ArrangedKeyBar";
import { KeyBar } from "../src/phone/screens/KeyBar";
import { KEY_ROW_TEXT, KeyChips, KeyList, KeyRowRow } from "../src/phone/screens/KeyRowRow";
import { FOOT_KEYS, type FootKey } from "../src/phone/terminal-keys";
import type { KeyRowChanges } from "../src/phone/use-key-row";

/* The key row and its Settings row as they first draw (issue 1158), in Bun. */

const ignore = () => {};
const draw = (key: FootKey) => <button type="button" data-key={key} />;
const keptAs = (text: string | null) => ({ get: () => text, set: ignore });
const bar = (kept: string | null, dictates = true) => renderToStaticMarkup(<ArrangedKeyBar store={keptAs(kept)} dictates={dictates} disabled={false} begin={ignore} draw={draw} />);
const keysOf = (markup: string) => [...markup.matchAll(/data-key="([^"]+)"/g)].map(match => match[1]);
const ROW: FootKey[] = ["tab", "keyboard", "voice", "esc"];

describe("the Terminal's key row", () => {
	test("is the default one, drawn as before, while the switch is off, also when another was saved", () => {
		const plain = renderToStaticMarkup(<KeyBar draw={draw} />);
		expect(keysOf(plain)).toEqual([...FOOT_KEYS]);
		expect(bar(JSON.stringify({ on: false }))).toBe(plain);
		expect(bar(JSON.stringify({ on: false, keys: ROW }))).toBe(plain);
		// With nothing kept the switch is on, so the default row can be held (issue 1223).
		expect(bar(null)).toContain('data-arranges="true"');
		expect(keysOf(bar(null))).toEqual([...FOOT_KEYS]);
	});

	test("is the saved one with it on, without voice where the page cannot dictate", () => {
		const kept = JSON.stringify({ on: true, keys: ROW });
		expect(keysOf(bar(kept))).toEqual(ROW);
		expect(keysOf(bar(kept, false))).toEqual(["tab", "keyboard", "esc"]);
	});

	test("keeps the keyboard button beside the row only while it is the last key", () => {
		const after = (keys: FootKey[]) => bar(JSON.stringify({ on: true, keys })).split("</div>")[1];
		expect(after(["tab", "keyboard"])).toContain('data-key="keyboard"');
		expect(after(["keyboard", "tab"])).not.toContain("data-key");
	});
});

test("a tile looks like its key and has a minus, which the only key left has not", () => {
	const tile = (id: FootKey, last = false) => renderToStaticMarkup(<KeyTile id={id} lifted={false} order={2} last={last} remove={ignore} />);
	expect(tile("ctrl-c")).toContain('<span class="key">^C</span>');
	expect(tile("ctrl-c")).toContain('aria-label="Remove Control C"');
	expect(tile("attach")).toContain("<svg");
	expect(tile("paste")).toContain(">Paste</span>");
	expect(tile("esc", true)).not.toContain("<button");
});

test("the sheet offers the keys that are not in the row, and says so when there are none", () => {
	const sheet = renderToStaticMarkup(<AddSheet keys={["home", "ctrl-l"]} add={ignore} reset={ignore} close={ignore} />);
	expect([...sheet.matchAll(/aria-label="(Add [^"]+)"/g)].map(match => match[1])).toEqual(["Add a key", "Add Home", "Add Control L"]);
	expect(sheet).toContain("Reset to the default row");
	expect(renderToStaticMarkup(<KeyChips keys={[]} add={ignore} />)).toContain(KEY_ROW_TEXT.none);
});

describe("Settings", () => {
	test("has the switch, on at first, and the list's button only while it is on", () => {
		const row = (kept: string | null) => renderToStaticMarkup(<KeyRowRow store={keptAs(kept)} />);
		expect(row('{"on":false}')).toContain('aria-checked="false"');
		expect(row('{"on":false}')).not.toContain("change-keys");
		expect(row(null)).toContain('aria-checked="true"');
		expect(row('{"on":true}')).toContain('aria-checked="true"');
		expect(row('{"on":true}')).toContain("change-keys");
	});

	test("lists the row's keys, with what an end or the only key cannot do marked as off", () => {
		const list = (keys: FootKey[]) => renderToStaticMarkup(<KeyList changes={{ row: { on: true, keys } } as unknown as KeyRowChanges} />);
		const off = (markup: string) => [...markup.matchAll(/aria-label="([^"]+)" aria-disabled="true"/g)].map(match => match[1]);
		expect(off(list(["esc", "tab", "up"]))).toEqual(["Move Escape up", "Move Up arrow down"]);
		expect(off(list(["esc"]))).toEqual(["Move Escape up", "Move Escape down", "Remove Escape"]);
	});
});

test("nothing jiggles with Reduce Motion on", () => {
	const css = readFileSync(join(import.meta.dir, "../src/phone/styles.css"), "utf8");
	const still = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map(match => match[1]!.replace(/\s+/g, " ")).join();
	expect(css).toMatch(/\.key-shake \{[^}]*animation: key-jiggle/);
	expect(still).toContain(".key-shake { animation: none; }");
});
