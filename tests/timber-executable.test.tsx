import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TimberExecutableSectionView } from "../src/mainview/components/settings/TimberExecutableSection";
import { MOCK_BUNDLED_TIMBER, createMockEngine, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { SETTINGS_SECTION_LABELS, TIMBER_SETTINGS_SECTIONS } from "../src/mainview/shell";
import { createAppStore } from "../src/mainview/store/store";
import { TIMBER_CHOICE_OPTIONS, TIMBER_EXECUTABLE_TEXT, describeTimberInUse, timberDraftModel, timberDraftOf } from "../src/mainview/timber-choice-format";
import type { TimberState } from "../src/mainview/store/state";
import type { TimberChoice } from "../src/shared/timber-choice";
import { TIMBER_PIN } from "../src/shared/timber-pin";

const bundled: TimberChoice = { kind: "bundled" };

describe("the Executable draft", () => {
	test("starts from what is saved, and can save only a change", () => {
		expect(timberDraftOf(bundled)).toEqual({ kind: "bundled", path: "" });
		expect(timberDraftOf({ kind: "file", path: "/opt/timber" })).toEqual({ kind: "file", path: "/opt/timber" });
		expect(timberDraftModel({ kind: "bundled", path: "" }, bundled)).toEqual({ choice: bundled, canSave: false, error: null });
		expect(timberDraftModel({ kind: "path", path: "/kept" }, bundled)).toEqual({ choice: { kind: "path" }, canSave: true, error: null });
	});

	test("a file needs a full path, and spaces around it are dropped", () => {
		expect(timberDraftModel({ kind: "file", path: "" }, bundled)).toEqual({ choice: null, canSave: false, error: null });
		expect(timberDraftModel({ kind: "file", path: "timber" }, bundled).error).toContain("full path");
		expect(timberDraftModel({ kind: "file", path: " /opt/timber " }, bundled)).toEqual({ choice: { kind: "file", path: "/opt/timber" }, canSave: true, error: null });
		expect(timberDraftModel({ kind: "file", path: "/opt/timber" }, { kind: "file", path: "/opt/timber" }).canSave).toBe(false);
	});

	test("says which Timber is in use and where it came from", () => {
		expect(describeTimberInUse({ known: true, status: { state: "ready", source: "bundled", path: "/app/timber", version: "0.1.4" } }))
			.toBe("Timber 0.1.4. Bundled with the app: /app/timber");
		expect(describeTimberInUse({ known: true, status: { state: "too-old", source: "setting", path: "/opt/timber", found: "0.1.3", required: "0.1.4" } }))
			.toBe("Not usable: Timber 0.1.3 is older than the required 0.1.4. Chosen in Settings: /opt/timber");
		expect(describeTimberInUse({ known: true, status: { state: "not-found", source: "path", path: null } })).toBe("Not usable: there is no timber on PATH.");
		expect(describeTimberInUse(null)).toBe("Looking for Timber.");
		expect(describeTimberInUse({ known: false, message: "no answer" })).toBe("Could not look for Timber: no answer");
	});
});

describe("the Executable section", () => {
	const view = (draft: { kind: TimberChoice["kind"]; path: string }) => renderToStaticMarkup(
		<TimberExecutableSectionView draft={draft} saved={bundled} timber={{ known: true, status: sampleTimberStatuses.ready }} save={{ state: "idle" }} onChange={() => {}} onSave={() => {}} />,
	);
	const groupTitles = (markup: string) => [...markup.matchAll(/<h4[^>]*class="settings-group-title"[^>]*>([^<]*)<\/h4>/g)].map(match => match[1]);
	const count = (markup: string, text: string) => markup.split(text).length - 1;
	const saveDisabled = (markup: string) => /<button[^>]*type="submit"[^>]*aria-disabled="true"/.test(markup);

	test("offers the three choices, naming the bundled version, and a path field only for a file", () => {
		const markup = view({ kind: "bundled", path: "" });
		expect(markup).toContain("The Timber that comes with the app");
		expect(markup).toContain(`Timber ${TIMBER_PIN.version}, the release this version of the app was tested with, or the timber on PATH where the app ships none for this platform.`);
		expect(markup).toContain("The timber on PATH");
		expect(markup).toContain("A Timber of my own");
		expect(markup).not.toContain(">Path</label>");
		expect(view({ kind: "file", path: "relative" })).toContain(">Path</label>");
	});

	test("shows the Timber in use first, as status, then the choice in one group with Path, and no legend", () => {
		for (const kind of ["bundled", "path", "file"] as const) {
			const markup = view({ kind, path: "/opt/timber" });
			expect(groupTitles(markup)).toEqual(["In use", "Which Timber"]);
			const status = markup.indexOf(`role="status">${describeTimberInUse({ known: true, status: sampleTimberStatuses.ready })}</p>`);
			expect(status).toBeGreaterThan(-1);
			expect(status).toBeLessThan(markup.indexOf('type="radio"'));
			expect(markup).toContain(TIMBER_EXECUTABLE_TEXT.choiceText);
			expect(markup).not.toContain("<legend");
			expect(markup).not.toContain("In use: ");
		}
		const file = view({ kind: "file", path: "/opt/timber" });
		const choice = file.slice(file.indexOf(">Which Timber</h4>"));
		expect(choice.indexOf('type="radio"')).toBeLessThan(choice.indexOf(">Path</label>"));
		expect(count(file, 'class="settings-rows"')).toBe(2);
	});

	test("says each hint sentence once, and every choice's hint in one sentence", () => {
		for (const kind of ["bundled", "path", "file"] as const) expect(count(view({ kind, path: "" }), "must be the newest Timber release")).toBe(1);
		const sentencesOf = (text: string) => text.split(/(?<=\.)\s+/);
		const sentences = [...TIMBER_CHOICE_OPTIONS.flatMap(option => sentencesOf(option.hint)), ...sentencesOf(TIMBER_EXECUTABLE_TEXT.pathHint), TIMBER_EXECUTABLE_TEXT.choiceText];
		expect(new Set(sentences).size).toBe(sentences.length);
		for (const option of TIMBER_CHOICE_OPTIONS) expect(sentencesOf(option.hint)).toHaveLength(1);
	});

	test("shows a Timber that is not usable, or not yet known, first, as status", () => {
		const states: TimberState[] = [
			null,
			{ known: false, message: "no answer" },
			{ known: true, status: { state: "too-old", source: "setting", path: "/opt/timber", found: "0.1.3", required: "0.1.4" } },
			{ known: true, status: { state: "not-found", source: "path", path: null } },
		];
		for (const timber of states) {
			const markup = renderToStaticMarkup(
				<TimberExecutableSectionView draft={{ kind: "bundled", path: "" }} saved={bundled} timber={timber} save={{ state: "idle" }} onChange={() => {}} onSave={() => {}} />,
			);
			const status = markup.indexOf(`role="status">${describeTimberInUse(timber)}</p>`);
			expect(status).toBeGreaterThan(markup.indexOf(">In use</h4>"));
			expect(status).toBeLessThan(markup.indexOf('type="radio"'));
		}
	});

	test("tells a path that cannot be used under its field, in place of the hint, with no box", () => {
		const markup = view({ kind: "file", path: "relative" });
		expect(markup).toMatch(/<span id="[^"]+" class="field-hint error" role="alert">Use a full path/);
		const describedBy = /aria-describedby="([^"]+)"[^>]*aria-invalid="true"/.exec(markup)?.[1];
		expect(markup).toContain(`<span id="${describedBy}" class="field-hint error"`);
		expect(markup).not.toContain(TIMBER_EXECUTABLE_TEXT.pathHint);
		expect(markup).not.toContain("sidebar-error");
		expect(markup).not.toContain("This path cannot be used");
		expect(saveDisabled(markup)).toBe(true);
	});

	test("an empty path shows the hint, no problem, and holds Save; a full path can be saved", () => {
		const empty = view({ kind: "file", path: "" });
		expect(empty).toContain(TIMBER_EXECUTABLE_TEXT.pathHint);
		expect(empty).not.toContain('role="alert"');
		expect(saveDisabled(empty)).toBe(true);
		expect(saveDisabled(view({ kind: "file", path: "/opt/timber" }))).toBe(false);
		expect(saveDisabled(view({ kind: "bundled", path: "" }))).toBe(true);
	});

	test("is the first section under Timber", () => {
		expect(TIMBER_SETTINGS_SECTIONS[0]).toBe("executable");
		expect(SETTINGS_SECTION_LABELS.executable).toBe("Executable");
	});
});

describe("choosing another Timber", () => {
	test("the store hears it at once and shows the newly chosen Timber", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		const stop = store.start();
		const settle = () => new Promise(resolve => setTimeout(resolve, 0));
		await settle();
		const status = () => { const timber = store.getState().timber; return timber?.known ? timber.status : null; };
		expect(status()).toEqual({ state: "ready", source: "bundled", path: MOCK_BUNDLED_TIMBER, version: TIMBER_PIN.version });

		expect((await store.savePreferences({ timber: { kind: "file", path: "/opt/timber/bin/timber" } })).outcome).toBe("saved");
		await settle();
		expect(status()).toMatchObject({ state: "ready", source: "setting", path: "/opt/timber/bin/timber" });

		await store.savePreferences({ timber: { kind: "path" } });
		await settle();
		expect(status()).toEqual(sampleTimberStatuses.ready);
		stop();
	});
});
