import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PULL_SECTION_TEXT, PullSectionView, type PullSectionViewProps, changedConfirmSettings, skipDescription } from "../src/mainview/components/settings/PullSection";
import { createMockEngine, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { settingsSearch } from "../src/mainview/settings-search-format";
import { SETTINGS_SECTION_LABELS } from "../src/mainview/shell";
import { createAppStore } from "../src/mainview/store/store";
import { defaultSyncConfirmSetting } from "../src/shared/sync-confirm-setting";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

const repositories = [{ path: "/work/app", name: "app" }, { path: "/home/me/app", name: "app" }];

const asking = { pull: defaultSyncConfirmSetting(), push: defaultSyncConfirmSetting() };

const view = (props: Partial<PullSectionViewProps> = {}) => renderToStaticMarkup(
	<PullSectionView
		draft={asking}
		saved={asking}
		repositories={repositories}
		save={{ state: "idle" }}
		onEdit={() => {}}
		onSave={() => {}}
		{...props}
	/>,
);

/** The switches in the order drawn: whether each is on, whether it is disabled, and its text. */
const switches = (markup: string) => [...markup.matchAll(/<label class="check"><input type="checkbox" role="switch"([^>]*)\/><span(?: id="[^"]*")? class="check-text">(.*?)<\/label>/g)]
	.map(match => ({ on: match[1]!.includes("checked=\"\""), disabled: match[1]!.includes("disabled=\"\""), text: match[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() }));

/** The group titles in the order drawn. */
const groups = (markup: string) => [...markup.matchAll(/<h4[^>]*class="settings-group-title"[^>]*>(.*?)<\/h4>/g)].map(match => match[1]);

describe("the Pull and push section of Settings", () => {
	test("has Confirmation, with both Asks on by default, then a card per repository with a switch for Pull and one for Push, off by default", () => {
		const markup = view();
		expect(markup).toContain(">Pull and push</h3>");
		expect(groups(markup)).toEqual(["Confirmation", "Skip for these repositories"]);
		expect(markup).toContain(PULL_SECTION_TEXT.confirmation);
		expect(switches(markup)).toEqual([
			{ on: true, disabled: false, text: "Ask before pulling" },
			{ on: true, disabled: false, text: "Ask before pushing" },
			{ on: false, disabled: false, text: "Pull" },
			{ on: false, disabled: false, text: "Push" },
			{ on: false, disabled: false, text: "Pull" },
			{ on: false, disabled: false, text: "Push" },
		]);
		// Each hint is under its switch and describes it, not part of its name.
		const hints = [...markup.matchAll(/<span id="([^"]+)" class="field-hint">([^<]*)<\/span>/g)];
		expect(hints.map(hint => hint[2])).toEqual([PULL_SECTION_TEXT.askHint.pull, PULL_SECTION_TEXT.askHint.push]);
		for (const hint of hints) expect(markup).toContain(`aria-describedby="${hint[1]}"`);
		expect(markup).toContain(PULL_SECTION_TEXT.skipOn);
		expect(markup).toContain("<ul class=\"settings-cards pull-cards\" aria-label=\"Repositories\">");
		expect(markup.match(/<li class="settings-card">/g)).toHaveLength(2);
		// Nothing differs from what is saved, so Save is marked off.
		expect(markup).toContain("aria-disabled=\"true\"");
	});

	test("says what the section changes and where it is kept, and nothing says Push always asks", () => {
		const markup = view();
		expect(markup).toContain(`<p class="settings-section-text">${PULL_SECTION_TEXT.description.replace("'", "&#x27;")}</p>`);
		expect(PULL_SECTION_TEXT.description.split(". ")).toHaveLength(1);
		expect(markup).not.toContain("Push always shows its dialog.");
	});

	test("while one Ask is off, only that action's switches are disabled, each keeps what it is set to, and the line says why", () => {
		const pull = { ask: true, skip: ["/work/app"] };
		const push = { ask: false, skip: ["/home/me/app"] };
		const markup = view({ draft: { pull, push } });
		expect(switches(markup).slice(2)).toEqual([
			{ on: true, disabled: false, text: "Pull" },
			{ on: false, disabled: true, text: "Push" },
			{ on: false, disabled: false, text: "Pull" },
			{ on: true, disabled: true, text: "Push" },
		]);
		// Turning Ask off is a change, so Save is offered with the switches disabled.
		expect(markup).not.toContain("aria-disabled=\"true\"");
		const { skipOn, skipOff } = PULL_SECTION_TEXT;
		const off = { ask: false, skip: [] };
		const on = defaultSyncConfirmSetting();
		expect([{ pull: on, push: on }, { pull: off, push: on }, { pull: on, push: off }, { pull: off, push: off }].map(skipDescription)).toEqual([skipOn, skipOff.pull, skipOff.push, skipOff.both]);
	});

	test("saves only the setting that changed, so a Push choice never writes Pull's", () => {
		const push = { ask: true, skip: ["/work/app"] };
		expect(changedConfirmSettings({ ...asking, push }, asking)).toEqual({ push });
		expect(changedConfirmSettings(asking, asking)).toEqual({});
	});

	test("says when there are no repositories, in the group, with no list and no line about them, with Ask on or off", () => {
		const off = { ask: false, skip: [] };
		expect(view({ repositories: [], draft: { pull: off, push: off } })).not.toContain(PULL_SECTION_TEXT.skipOff.both);
		const markup = view({ repositories: [] });
		expect(markup).not.toContain(PULL_SECTION_TEXT.skipOn);
		expect(groups(markup)).toEqual(["Confirmation", "Skip for these repositories"]);
		expect(markup).toContain(`<p class="dialog-note">${PULL_SECTION_TEXT.none}</p>`);
		expect(markup).not.toContain("settings-cards");
	});

	test("the Settings search finds the section by its name and by Ask before pushing", () => {
		expect(SETTINGS_SECTION_LABELS.pull).toBe("Pull and push");
		const found = settingsSearch("ask before pushing");
		expect(JSON.stringify(found)).toContain("Ask before pushing");
	});
});

describe("the Pull and Push settings through the store", () => {
	test("saves Ask before pulling, keeps it for the next start, and a switch turned off brings the dialog back", async () => {
		const engine = createMockEngine(structuredClone(sampleRepositories), sampleTimberStatuses.ready);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		expect(store.getState().preferences.pull).toEqual({ ask: true, skip: [] });
		expect(await store.savePreferences({ pull: { ask: false, skip: [] } })).toMatchObject({ outcome: "saved" });
		const again = createAppStore(engine, () => () => {});
		again.start();
		await settle();
		expect(again.getState().preferences.pull).toEqual({ ask: false, skip: [] });

		const main = again.getState().repositories[0]!.worktrees.find(worktree => worktree.primary)!;
		const request = { kind: "sync-action" as const, action: "pull" as const, repository: "/work/timber", worktree: main.id };
		await again.savePreferences({ pull: { ask: true, skip: ["/work/timber"] } });
		await again.savePreferences({ pull: { ask: true, skip: [] } });
		again.openDialog(request);
		expect(again.getState().dialog).toEqual(request);
	});

	test("saves Ask before pushing for the next start, and changes nothing of Pull's", async () => {
		const engine = createMockEngine(structuredClone(sampleRepositories), sampleTimberStatuses.ready);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		const pull = { ask: true, skip: ["/work/timber"] };
		await store.savePreferences({ pull });
		expect(await store.savePreferences({ push: { ask: false, skip: ["/work/timber"] } })).toMatchObject({ outcome: "saved" });
		const again = createAppStore(engine, () => () => {});
		again.start();
		await settle();
		expect(again.getState().preferences).toMatchObject({ pull, push: { ask: false, skip: ["/work/timber"] } });
	});
});
