import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type DictationSettings, dictationEngine, readDictationSettings, serializeDictationSettings } from "../src/phone/dictation";
import { createDictationLog } from "../src/phone/dictation-log";
import type { BrowserDictation } from "../src/phone/platform";
import { DictationRows } from "../src/phone/screens/DictationRows";

const none = () => { throw new Error("not used"); };
const rows = (can: { browser: boolean; record: boolean }, saved: string | null = null) => {
	const dictation: BrowserDictation = { available: () => can.browser, canRecord: () => can.record, start: none, record: none, settings: { get: () => saved, set: none }, log: createDictationLog(Date.now) };
	return renderToStaticMarkup(<DictationRows dictation={dictation} />);
};
const ON = JSON.stringify({ quietSeconds: 2, throughDesktop: true });

test("the switch to dictate through the desktop is off at first, and shows only where the page can record (issue 829)", () => {
	const both = rows({ browser: true, record: true });
	expect(both).toContain('aria-labelledby="dictation-desktop-title" aria-checked="false"');
	expect(both).toContain("Pause before listening stops");
	// Words wait for Return, so there is no switch to send them (issue 1157).
	expect(both.match(/role="switch"/g)).toHaveLength(1);
	expect(rows({ browser: true, record: true }, ON)).toContain('aria-labelledby="dictation-desktop-title" aria-checked="true"');
	const recognizerOnly = rows({ browser: true, record: false }, ON);
	expect(recognizerOnly).toContain("dictation-slider");
	expect(recognizerOnly).not.toContain("dictation-desktop-title");
	expect(rows({ browser: false, record: false }, ON)).toBe("");
	expect(renderToStaticMarkup(<DictationRows dictation={undefined} />)).toBe("");
});

test("a browser that hears no speech itself shows the pause only once the desktop does", () => {
	const can = { browser: false, record: true };
	expect(rows(can)).not.toContain("dictation-slider");
	expect(rows(can)).toContain("dictation-desktop-title");
	expect(rows(can, ON)).toContain("dictation-slider");
});

test("who hears the audio: this browser unless the phone is set to the desktop and can record", () => {
	const off: DictationSettings = { quietSeconds: 2 };
	const on: DictationSettings = { ...off, throughDesktop: true };
	expect([true, false].flatMap(browser => [true, false].map(record => [dictationEngine(off, { browser, record }), dictationEngine(on, { browser, record })])))
		.toEqual([["browser", "desktop"], ["browser", "browser"], [null, "desktop"], [null, null]]);
});

test("the setting is kept only while it is on, so what a phone kept before reads and writes the same", () => {
	expect(readDictationSettings(ON)).toEqual({ quietSeconds: 2, throughDesktop: true });
	for (const throughDesktop of [false, "yes", 1]) expect(readDictationSettings(JSON.stringify({ throughDesktop }))).toEqual({ quietSeconds: 2 });
	expect(serializeDictationSettings(readDictationSettings(null))).toBe('{"quietSeconds":2}');
	expect(readDictationSettings(serializeDictationSettings(readDictationSettings(ON)))).toEqual(readDictationSettings(ON));
});
