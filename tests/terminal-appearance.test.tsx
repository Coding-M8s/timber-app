import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { TERMINAL_FIND_LABEL, terminalFindHint } from "../src/mainview/terminal-find-format";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createSavedPreferences } from "../src/bun/preferences";
import { createSettingsHolder } from "../src/bun/settings";
import { App } from "../src/mainview/App";
import { type KeepSessionsView, TerminalSectionView, switchesDiffer, type TerminalSectionViewProps } from "../src/mainview/components/settings/TerminalSection";
import { CTRL_COPY_PASTE_HINT, CTRL_COPY_PASTE_LABEL, CTRL_COPY_PASTE_MAC, EMOJI_WIDTH_HINT, EMOJI_WIDTH_LABEL, PROGRAM_COPY_HINT, PROGRAM_COPY_LABEL } from "../src/mainview/terminal-format";
import { KEEP_SESSIONS_HINT, RECORD_TERMINALS_LABEL, KEEP_SESSIONS_LABEL, backgroundCount, describeBackgroundSessions, describeStopResult } from "../src/mainview/kept-sessions-format";
import { estimateTerminalSize } from "../src/mainview/terminal-look";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import {
	NEW_SESSIONS_TEXT, SESSION_NAMING_HINTS, TERMINAL_APPEARANCE_TEXT, TERMINAL_CURSOR_HINTS, TERMINAL_FONT_HINT, TERMINAL_SECTION_DESCRIPTION, TERMINAL_SIZE_HINT,
	missingFontNote, terminalDraftModel, terminalDraftOf,
} from "../src/mainview/terminal-appearance-format";
import { setTerminalAppearance, terminalAppearance, watchTerminalAppearance } from "../src/mainview/terminal-look";
import { applyPreferenceChange, defaultPreferences, readPreferences, writePreferences } from "../src/shared/preferences";
import {
	type TerminalAppearance, defaultTerminalAppearance, estimateTerminalCells, fontIsInstalled, readTerminalAppearance, readTerminalFont,
	readTerminalFontSize, salvageTerminalAppearance, terminalFontStack,
} from "../src/shared/terminal-appearance";

const settle = async () => {
	for (let round = 0; round < 5; round++) await Bun.sleep(0);
};
const NERD: TerminalAppearance = { fontFamily: "JetBrainsMono Nerd Font", fontSize: 15, cursor: "bar" };

describe("reading the terminal's appearance", () => {
	test("is Geist Mono at 13 pixels with a block cursor by default", () => {
		expect(defaultTerminalAppearance()).toEqual({ fontFamily: "", fontSize: 13, cursor: "block" });
		expect(defaultPreferences().terminal).toEqual(defaultTerminalAppearance());
	});

	test("clamps a size outside the limits and rounds it, and refuses one that is not a number", () => {
		expect(readTerminalFontSize(15)).toBe(15);
		expect(readTerminalFontSize(4)).toBe(10);
		expect(readTerminalFontSize(99)).toBe(24);
		expect(readTerminalFontSize(14.6)).toBe(15);
		for (const value of ["14", null, undefined, Number.NaN, Number.POSITIVE_INFINITY, {}]) expect(readTerminalFontSize(value)).toBeUndefined();
	});

	test("keeps one font name, trimmed, and refuses what would break out of it in CSS", () => {
		expect(readTerminalFont("  JetBrainsMono Nerd Font ")).toBe("JetBrainsMono Nerd Font");
		expect(readTerminalFont("")).toBe("");
		// The built-in font's name is the default.
		expect(readTerminalFont("geist mono")).toBe("");
		for (const value of ['Fira"; color: red', "Fira, serif", "Fira'", "Fira;", "a\\b", "x".repeat(201), 7, null]) expect(readTerminalFont(value)).toBeUndefined();
	});

	test("refuses a change it cannot read whole, and keeps what it can of a saved one", () => {
		expect(readTerminalAppearance(NERD)).toEqual(NERD);
		expect(readTerminalAppearance({ ...NERD, fontSize: 40 })).toEqual({ ...NERD, fontSize: 24 });
		for (const value of [null, "bar", { ...NERD, cursor: "underline" }, { ...NERD, fontSize: "big" }, { fontSize: 15, cursor: "bar" }]) {
			expect(readTerminalAppearance(value)).toBeUndefined();
		}
		expect(salvageTerminalAppearance({ fontFamily: "Iosevka", fontSize: "big", cursor: "bar" })).toEqual({ fontFamily: "Iosevka", fontSize: 13, cursor: "bar" });
		expect(salvageTerminalAppearance("nonsense")).toEqual(defaultTerminalAppearance());
	});

	test("as part of the preferences, never fails, and a save that cannot be read is named", () => {
		expect(readPreferences({ terminal: NERD }).terminal).toEqual(NERD);
		expect(readPreferences({ terminal: { fontFamily: "Iosevka", fontSize: "x", cursor: "beam" } }).terminal).toEqual({ fontFamily: "Iosevka", fontSize: 13, cursor: "block" });
		expect(readPreferences({ terminal: 12 }).terminal).toEqual(defaultTerminalAppearance());
		expect(readPreferences(writePreferences({ ...defaultPreferences(), terminal: NERD })).terminal).toEqual(NERD);
		expect(applyPreferenceChange(defaultPreferences(), { terminal: { ...NERD, cursor: "beam" } }).unreadable).toEqual(["terminal"]);
	});

	test("puts the chosen font first, then Geist Mono and the Nerd Font symbols", () => {
		expect(terminalFontStack("")).toBe('"Geist Mono", "Symbols Nerd Font Mono", "Symbols Nerd Font", ui-monospace, "Cascadia Code", Consolas, monospace');
		expect(terminalFontStack("Iosevka")).toBe('"Iosevka", "Geist Mono", "Symbols Nerd Font Mono", "Symbols Nerd Font", ui-monospace, "Cascadia Code", Consolas, monospace');
	});

	test("tells an installed font from one drawn in a stand-in", () => {
		const widths: Record<string, number> = { "72px monospace": 600, "72px serif": 500 };
		const missing = (font: string) => widths[font.replace(/"[^"]*", /, "")]!;
		expect(fontIsInstalled("Nope", missing)).toBe(false);
		expect(fontIsInstalled("Iosevka", font => font.includes("Iosevka") ? 610 : widths[font]!)).toBe(true);
		expect(fontIsInstalled("", () => 0)).toBe(true);
	});

	test("estimates the cells for the chosen size, as for 13 pixels before", () => {
		expect(estimateTerminalCells(0, 400, 13)).toEqual({ cols: 80, rows: 24 });
		expect(estimateTerminalCells(796, 674, 13)).toEqual({ cols: 100, rows: 40 });
		expect(estimateTerminalCells(796, 674, 20)).toEqual({ cols: 65, rows: 26 });
		expect(estimateTerminalCells(100, 60, 24)).toEqual({ cols: 20, rows: 5 });
	});
});

describe("the saved terminal appearance", () => {
	let root: string;
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-terminal-look-")));
	});
	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("is there after a restart", async () => {
		const file = join(root, "restart", "settings.json");
		const first = createSavedPreferences(createSettingsHolder(file, () => {}));
		expect(await first.save({ terminal: NERD })).toEqual({ outcome: "saved", preferences: { ...defaultPreferences(), terminal: NERD } });
		expect(JSON.parse(readFileSync(file, "utf8")).preferences.terminal).toEqual(NERD);
		expect((await createSavedPreferences(createSettingsHolder(file, () => {})).load()).terminal).toEqual(NERD);
	});

	test("refuses a change it cannot read and keeps the file as it was", async () => {
		const file = join(root, "refuse", "settings.json");
		const preferences = createSavedPreferences(createSettingsHolder(file, () => {}));
		await preferences.save({ terminal: NERD });
		const before = readFileSync(file, "utf8");
		const result = await preferences.save({ terminal: { ...NERD, cursor: "beam" } as unknown as TerminalAppearance });
		expect(result).toEqual({ outcome: "failed", message: "Nothing was saved, because these settings could not be read: terminal." });
		expect(readFileSync(file, "utf8")).toBe(before);
	});

	test("reads a size edited by hand outside the limits as the nearest one, and a size that is not a number as the default", async () => {
		const file = join(root, "by-hand", "settings.json");
		mkdirSync(join(file, ".."), { recursive: true });
		writeFileSync(file, JSON.stringify({ version: 1, repositories: [], preferences: { terminal: { fontFamily: "Iosevka", fontSize: 80, cursor: "bar" } } }));
		expect((await createSavedPreferences(createSettingsHolder(file, () => {})).load()).terminal).toEqual({ fontFamily: "Iosevka", fontSize: 24, cursor: "bar" });
		writeFileSync(file, JSON.stringify({ version: 1, repositories: [], preferences: { terminal: { fontFamily: "Iosevka", fontSize: "large", cursor: "bar" } } }));
		expect((await createSavedPreferences(createSettingsHolder(file, () => {})).load()).terminal).toEqual({ fontFamily: "Iosevka", fontSize: 13, cursor: "bar" });
	});
});

describe("the mock engine and the store", () => {
	test("the mock engine holds the appearance and refuses one it cannot read", async () => {
		const engine = createMockEngine();
		expect((await engine.loadPreferences()).terminal).toEqual(defaultTerminalAppearance());
		expect(await engine.savePreferences({ terminal: NERD })).toEqual({ outcome: "saved", preferences: { ...defaultPreferences(), terminal: NERD } });
		expect((await engine.loadPreferences()).terminal).toEqual(NERD);
		const refused = await engine.savePreferences({ terminal: { ...NERD, fontSize: "big" } as unknown as TerminalAppearance });
		expect(refused.outcome).toBe("failed");
		expect((await engine.loadPreferences()).terminal).toEqual(NERD);
	});

	test("the store shows a saved appearance, and terminals hear each change once", async () => {
		const store = createAppStore(createMockEngine(), () => () => {});
		store.start();
		await settle();
		const heard: TerminalAppearance[] = [];
		const stop = watchTerminalAppearance(appearance => heard.push(appearance));
		try {
			expect((await store.savePreferences({ terminal: NERD })).outcome).toBe("saved");
			expect(store.getState().preferences.terminal).toEqual(NERD);
			setTerminalAppearance(store.getState().preferences.terminal);
			setTerminalAppearance({ ...NERD });
			expect(heard).toEqual([NERD]);
			expect(terminalAppearance()).toEqual(NERD);
			// A pane is measured for the chosen size before its terminal is drawn.
			expect(estimateTerminalSize({ clientWidth: 796, clientHeight: 674 } as HTMLElement)).toEqual(estimateTerminalCells(796, 674, 15));
		} finally {
			stop();
			setTerminalAppearance(defaultTerminalAppearance());
		}
	});
});

describe("Settings, Terminal", () => {
	const saved = defaultTerminalAppearance();
	const view = (props: Partial<TerminalSectionViewProps>) => renderToStaticMarkup(
		<TerminalSectionView draft={terminalDraftOf(saved)} saved={saved} naming="plain" savedNaming="plain" save={{ state: "idle" }} fontInstalled onEdit={() => {}} onNaming={() => {}} onSave={() => {}} {...props} />,
	);

	test("can save only a change it can read, with the size clamped", () => {
		const draft = terminalDraftOf(saved);
		expect(terminalDraftModel(draft, saved)).toEqual({ appearance: saved, canSave: false, fontError: null, sizeError: null });
		expect(terminalDraftModel({ ...draft, cursor: "bar" }, saved)).toEqual({ appearance: { ...saved, cursor: "bar" }, canSave: true, fontError: null, sizeError: null });
		expect(terminalDraftModel({ ...draft, fontSize: "40" }, saved).appearance).toEqual({ ...saved, fontSize: 24 });
		expect(terminalDraftModel({ ...draft, fontSize: "" }, saved)).toMatchObject({ canSave: false, fontError: null, sizeError: "The text size is a number from 10 to 24." });
		expect(terminalDraftModel({ ...draft, fontSize: "12px" }, saved)).toMatchObject({ appearance: null, canSave: false });
		expect(terminalDraftModel({ ...draft, fontFamily: "Fira, serif" }, saved)).toMatchObject({ canSave: false, sizeError: null });
		expect(terminalDraftModel({ ...draft, fontFamily: "Fira, serif" }, saved).fontError).toStartWith("Type one font's name");
		// Both fields wrong: each has its own problem.
		expect(terminalDraftModel({ ...draft, fontFamily: "Fira, serif", fontSize: "big" }, saved)).toMatchObject({ appearance: null, canSave: false, sizeError: "The text size is a number from 10 to 24." });
		expect(terminalDraftModel({ ...draft, fontFamily: "Fira, serif", fontSize: "big" }, saved).fontError).not.toBeNull();
	});

	test("says when a font is not installed, and that Geist Mono is used instead", () => {
		expect(missingFontNote("Iosevka", true)).toBeNull();
		expect(missingFontNote("", false)).toBeNull();
		expect(missingFontNote(" Nope ", false)).toBe('Nope is not installed on this computer, so terminals use Geist Mono. Check the name as your system lists it, such as "JetBrainsMono Nerd Font".');
		const markup = view({ draft: { ...terminalDraftOf(saved), fontFamily: "Nope" }, fontInstalled: false });
		expect(markup).toContain("Nope is not installed on this computer, so terminals use Geist Mono.");
	});

	test("draws the font, the size, and both cursors", () => {
		const markup = view({});
		expect(markup).toContain('placeholder="Geist Mono"');
		expect(markup).toContain('value="13"');
		expect(markup).toContain("Block");
		expect(markup).toContain("Bar");
		expect(markup).toContain("A thin line before the cell.");
		expect(markup).toContain('aria-disabled="true">Save</button>');
		const wrong = view({ draft: { ...terminalDraftOf(saved), fontSize: "big" } });
		expect(wrong).toContain('aria-invalid="true"');
		expect(wrong).toContain("The text size is a number from 10 to 24.");
	});

	test("sets Appearance, then New sessions, as labelled groups, each in a panel, with the fields in that order", () => {
		const markup = view({});
		const groups = [...markup.matchAll(/<div role="group" class="settings-group" aria-labelledby="([^"]+)" aria-describedby="([^"]+)"><div class="settings-group-head"><h4 id="\1" class="settings-group-title">([^<]+)<\/h4><p id="\2" class="settings-group-text">([^<]+)<\/p>/g)]
			.map(match => [match[3], match[4]]);
		expect(groups).toEqual([["Appearance", TERMINAL_APPEARANCE_TEXT], ["New sessions", NEW_SESSIONS_TEXT]]);
		expect(markup.match(/class="settings-rows"/g)).toHaveLength(2);
		// The keyboard reaches the fields in the order they are drawn: no CSS moves them.
		const at = (pattern: string) => markup.indexOf(pattern);
		const order = [at(">Appearance</h4>"), at(">Font</label>"), at(">Text size</label>"), at('name="terminal-cursor"'), at(">New sessions</h4>"), at('name="session-naming"'), at('type="submit"')];
		expect(order.every(index => index > -1)).toBe(true);
		expect(order).toEqual([...order].sort((one, other) => one - other));
	});

	test("tells what is wrong with a field under that field, in place of its hint", () => {
		const fieldOf = (markup: string, label: string) => {
			const start = markup.indexOf(`>${label}</label>`);
			return markup.slice(start, markup.indexOf("</div>", start));
		};
		const describedNote = (field: string) => {
			const id = /aria-describedby="([^"]+)"/.exec(field)?.[1];
			const note = new RegExp(`<span id="${id}" class="([^"]+)"( role="alert")?>([^<]*)</span>`).exec(field);
			return note === null ? null : { className: note[1], alert: note[2] !== undefined, text: note[3] };
		};
		const fine = view({});
		expect(describedNote(fieldOf(fine, "Font"))).toEqual({ className: "field-hint", alert: false, text: TERMINAL_FONT_HINT.replace("'", "&#x27;") });
		expect(describedNote(fieldOf(fine, "Text size"))).toEqual({ className: "field-hint", alert: false, text: TERMINAL_SIZE_HINT });

		const badFont = view({ draft: { ...terminalDraftOf(saved), fontFamily: "Fira, serif" } });
		const font = fieldOf(badFont, "Font");
		expect(font).toContain('aria-invalid="true"');
		expect(describedNote(font)).toEqual({ className: "field-hint error", alert: true, text: "Type one font&#x27;s name, without quotes, commas, or semicolons. The app adds the fallback fonts itself." });
		expect(font).not.toContain("Prompt icons");
		expect(fieldOf(badFont, "Text size")).toContain('aria-invalid="false"');

		const badSize = view({ draft: { ...terminalDraftOf(saved), fontSize: "big" } });
		const size = fieldOf(badSize, "Text size");
		expect(size).toContain('aria-invalid="true"');
		expect(describedNote(size)).toEqual({ className: "field-hint error", alert: true, text: "The text size is a number from 10 to 24." });
		expect(describedNote(fieldOf(badSize, "Font"))?.text).toBe(TERMINAL_FONT_HINT.replace("'", "&#x27;"));

		// Both wrong at once: each is told under its own field.
		const both = view({ draft: { ...terminalDraftOf(saved), fontFamily: "Fira, serif", fontSize: "big" } });
		expect(describedNote(fieldOf(both, "Font"))).toMatchObject({ className: "field-hint error", alert: true });
		expect(describedNote(fieldOf(both, "Text size"))).toEqual({ className: "field-hint error", alert: true, text: "The text size is a number from 10 to 24." });
		expect(fieldOf(both, "Text size")).toContain('aria-invalid="true"');

		// A font that is not installed is a note, not an alert, and Save still works.
		const missing = describedNote(fieldOf(view({ draft: { ...terminalDraftOf(saved), fontFamily: "Nope" }, fontInstalled: false }), "Font"));
		expect(missing).toMatchObject({ className: "field-hint error", alert: false });
		expect(missing?.text).toStartWith("Nope is not installed on this computer");
		for (const markup of [badFont, badSize]) expect(markup).not.toContain("These settings cannot be saved");
	});

	test("says each description and hint in one or two sentences", () => {
		const draft = terminalDraftOf(saved);
		const texts = [
			TERMINAL_SECTION_DESCRIPTION, TERMINAL_APPEARANCE_TEXT, NEW_SESSIONS_TEXT, TERMINAL_FONT_HINT, TERMINAL_SIZE_HINT,
			missingFontNote("Nope", false)!,
			terminalDraftModel({ ...draft, fontFamily: "Fira, serif" }, saved).fontError!,
			terminalDraftModel({ ...draft, fontFamily: "x".repeat(201) }, saved).fontError!,
			terminalDraftModel({ ...draft, fontSize: "big" }, saved).sizeError!,
			...Object.values(TERMINAL_CURSOR_HINTS), ...Object.values(SESSION_NAMING_HINTS),
		];
		for (const text of texts) {
			expect(text.endsWith(".")).toBe(true);
			expect(text.match(/[.!?](\s|$)/g)?.length ?? 0).toBeGreaterThanOrEqual(1);
			expect(text.match(/[.!?](\s|$)/g)?.length ?? 0).toBeLessThanOrEqual(2);
		}
	});

	test("offers the three namings for new sessions, plain checked by default, and can save a changed one alone", () => {
		const markup = view({});
		expect(markup).toContain("Name new sessions after");
		expect(markup).toContain("Terminal or the agent");
		expect(markup).toContain("Branch");
		expect(markup).toContain("Issue key");
		expect(markup).toContain('checked="" value="plain"');
		expect(markup).toContain('aria-disabled="true">Save</button>');
		const changed = view({ naming: "issue" });
		expect(changed).toContain('checked="" value="issue"');
		expect(changed).not.toContain('aria-disabled="true">Save</button>');
		// A field that cannot be read still stops the Save.
		expect(view({ naming: "issue", draft: { ...terminalDraftOf(saved), fontSize: "big" } })).toContain('aria-disabled="true">Save</button>');
	});

	test("saves the naming with the section's Save, and new sessions take it", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		expect(store.getState().preferences.sessionNames).toBe("plain");
		await store.savePreferences({ terminal: store.getState().preferences.terminal, sessionNames: "branch" });
		expect(store.getState().preferences.sessionNames).toBe("branch");
		expect((await engine.loadPreferences()).sessionNames).toBe("branch");
		const [repository] = sampleRepositories;
		const listed = repository!.worktrees.find(candidate => candidate.branch !== null && !candidate.primary)!;
		await store.openTerminal({ repository: repository!.path, worktree: listed.path, cols: 80, rows: 24 });
		expect((await engine.listTerminals()).map(session => session.name)).toEqual([listed.branch!]);
	});

	test("is a section of the Settings dialog", async () => {
		const store = createAppStore(createMockEngine(), () => () => {});
		store.start();
		await settle();
		store.openDialog({ kind: "settings", section: "terminal" });
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain(">Terminal</button>");
		expect(markup).toContain(TERMINAL_SECTION_DESCRIPTION.replace("'", "&#x27;"));
	});
});

describe("Settings, Terminal, when Timber quits", () => {
	const saved = defaultTerminalAppearance();
	const keep = (more: Partial<KeepSessionsView> = {}): KeepSessionsView => ({ checked: false, unavailable: null, background: 0, stopped: null, stopping: false, onChange: () => {}, onStop: () => {}, ...more });
	const view = (props: Partial<TerminalSectionViewProps>) => renderToStaticMarkup(
		<TerminalSectionView draft={terminalDraftOf(saved)} saved={saved} naming="plain" savedNaming="plain" save={{ state: "idle" }} fontInstalled onEdit={() => {}} onNaming={() => {}} onSave={() => {}} {...props} />,
	);

	test("shows the group only where the engine can keep sessions, after New sessions", () => {
		expect(view({})).not.toContain("When Timber quits");
		const html = view({ keep: keep() });
		expect(html.indexOf(">New sessions</h4>")).toBeLessThan(html.indexOf(">When Timber quits</h4>"));
		expect(html).toContain(KEEP_SESSIONS_LABEL);
		expect(html).toContain(KEEP_SESSIONS_HINT);
		expect(html).not.toContain("Stop all");
	});

	test("says how many sessions run in the background, with Stop all, whenever there are some", () => {
		const html = view({ keep: keep({ checked: true, background: 2, stopped: "Stopped 2 sessions." }) });
		expect(html).toContain("2 sessions running in the background");
		expect(html).toContain(">Stop all</button>");
		expect(html).toContain("Stopped 2 sessions.");
		expect(view({ keep: keep({ background: 1 }) })).toContain("1 session running in the background");
	});

	test("where sessions cannot be kept, the reason replaces the hint and the switch is off", () => {
		const html = view({ keep: keep({ unavailable: "Built for Linux on x64 only so far." }) });
		expect(html).toContain("Built for Linux on x64 only so far.");
		expect(html).not.toContain(KEEP_SESSIONS_HINT);
		expect(html).toMatch(/<input type="checkbox"[^>]*disabled=""/);
	});

	test("the switch alone makes the section savable", () => {
		expect(view({ keep: keep() })).toContain('aria-disabled="true">Save');
		expect(view({ keep: keep(), keepChanged: true })).toContain('aria-disabled="false">Save');
	});

	test("Record what terminals print is a switch, shown as chosen, and either switch that differs is something to save (issue 900)", () => {
		const record = (checked: boolean) => view({ record: { checked, onChange: () => {} } });
		expect(record(false)).toContain(RECORD_TERMINALS_LABEL);
		expect(record(true).split(RECORD_TERMINALS_LABEL)[0]).toMatch(/<input type="checkbox"[^>]*checked=""[^>]*>[^>]*>$/);
		expect(record(false).split(RECORD_TERMINALS_LABEL)[0]).not.toMatch(/<input type="checkbox"[^>]*checked=""[^>]*>[^>]*>$/);
		expect(view({})).not.toContain(RECORD_TERMINALS_LABEL);
		const off = { keepSessions: false, recordTerminals: false, terminalCtrlCopyPaste: false, terminalProgramCopy: false, terminalFind: false, terminalGraphemes: false };
		expect(switchesDiffer(off, off)).toBe(false);
		expect(switchesDiffer({ ...off, recordTerminals: true }, off)).toBe(true);
		expect(switchesDiffer({ ...off, keepSessions: true }, off)).toBe(true);
		expect(switchesDiffer({ ...off, terminalCtrlCopyPaste: true }, off)).toBe(true);
		expect(switchesDiffer({ ...off, terminalProgramCopy: true }, off)).toBe(true);
		expect(switchesDiffer({ ...off, terminalFind: true }, off)).toBe(true);
		expect(switchesDiffer({ ...off, terminalGraphemes: true }, off)).toBe(true);
	});

	test("Count emoji as agents do is a switch, shown as chosen (issue 1124)", () => {
		const group = (checked: boolean) => view({ emoji: { checked, onChange: () => {} } });
		const box = (html: string) => /<input type="checkbox"[^>]*>/.exec(html)![0];
		expect(view({})).not.toContain(EMOJI_WIDTH_LABEL);
		expect(group(false)).toContain(EMOJI_WIDTH_HINT);
		expect(box(group(false))).not.toContain("checked");
		expect(box(group(true))).toContain('checked=""');
	});

	test("Find text in a terminal is a switch, shown as chosen, whose hint names the key (issue 1126)", () => {
		const group = (checked: boolean) => view({ find: { checked, keys: "Ctrl+Shift+L", onChange: () => {} } });
		const box = (html: string) => /<input type="checkbox"[^>]*>/.exec(html)![0];
		expect(view({})).not.toContain(TERMINAL_FIND_LABEL);
		expect(group(false)).toContain(terminalFindHint("Ctrl+Shift+L"));
		expect(box(group(false))).not.toContain("checked");
		expect(box(group(true))).toContain('checked=""');
	});

	test("Copy and paste with Ctrl+C and Ctrl+V is a switch, shown as chosen, and off with the reason on macOS (issue 901)", () => {
		const group = (checked: boolean, mac = false) => view({ copyPaste: { mac, ctrlKeys: checked, onCtrlKeys: () => {}, programs: false, onPrograms: () => {} } });
		const box = (html: string) => /<input type="checkbox"[^>]*>/.exec(html)![0];
		expect(view({})).not.toContain(CTRL_COPY_PASTE_LABEL);
		expect(group(false)).toContain(CTRL_COPY_PASTE_HINT);
		expect(box(group(false))).not.toContain("checked");
		expect(box(group(true))).toContain('checked=""');
		expect(group(true, true)).toContain(CTRL_COPY_PASTE_MAC);
		expect(box(group(true, true))).toContain('disabled=""');
		expect(box(group(true, true))).not.toContain("checked");
	});

	test("Let programs copy to the clipboard is a switch, shown as chosen, on macOS too (issue 1125)", () => {
		const group = (checked: boolean, mac = false) => view({ copyPaste: { mac, ctrlKeys: false, onCtrlKeys: () => {}, programs: checked, onPrograms: () => {} } });
		const box = (html: string) => [...html.matchAll(/<input type="checkbox"[^>]*>/g)][1]![0];
		expect(view({})).not.toContain(PROGRAM_COPY_LABEL);
		expect(group(false)).toContain(PROGRAM_COPY_HINT);
		expect(box(group(false))).not.toContain("checked");
		expect(box(group(true, true))).toContain('checked=""');
		expect(box(group(true, true))).not.toContain("disabled");
	});

	test("the words", () => {
		expect(describeBackgroundSessions(0)).toBeNull();
		expect(describeStopResult({ outcome: "stopped", count: 1 })).toBe("Stopped 1 session.");
		expect(describeStopResult({ outcome: "stopped", count: 3 })).toBe("Stopped 3 sessions.");
		expect(describeStopResult({ outcome: "failed", message: "Too slow." })).toBe("Could not stop them: Too slow.");
		expect(backgroundCount(2, { available: true, reason: null, kept: 2, foreign: 3 })).toBe(5);
		expect(backgroundCount(2, null)).toBe(2);
	});
});
