import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PULL_SECTION_TEXT, PullSectionView, type PullSectionViewProps } from "../src/mainview/components/settings/PullSection";
import { createMockEngine, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { defaultPullConfirmSetting } from "../src/shared/pull-confirm-setting";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

const repositories = [{ path: "/work/app", name: "app" }, { path: "/home/me/app", name: "app" }];

const view = (props: Partial<PullSectionViewProps> = {}) => renderToStaticMarkup(
	<PullSectionView
		draft={defaultPullConfirmSetting()}
		saved={defaultPullConfirmSetting()}
		repositories={repositories}
		save={{ state: "idle" }}
		onEdit={() => {}}
		onSave={() => {}}
		{...props}
	/>,
);

/** The switches in the order drawn: whether each is on, whether it is disabled, and its text. */
const switches = (markup: string) => [...markup.matchAll(/<label class="check"><input type="checkbox" role="switch"([^>]*)\/><span class="check-text">(.*?)<\/label>/g)]
	.map(match => ({ on: match[1]!.includes("checked=\"\""), disabled: match[1]!.includes("disabled=\"\""), text: match[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() }));

/** The group titles in the order drawn. */
const groups = (markup: string) => [...markup.matchAll(/<h4[^>]*class="settings-group-title"[^>]*>(.*?)<\/h4>/g)].map(match => match[1]);

describe("the Pull section of Settings", () => {
	test("has Confirmation, with Ask before pulling on by default, then Skip for these repositories, a card per repository, off by default, told apart by path", () => {
		const markup = view();
		expect(markup).toContain(">Pull</h3>");
		expect(groups(markup)).toEqual(["Confirmation", "Skip for these repositories"]);
		expect(markup).toContain(PULL_SECTION_TEXT.confirmation);
		expect(switches(markup)).toEqual([
			{ on: true, disabled: false, text: "Ask before pulling" },
			{ on: false, disabled: false, text: "app /work/app" },
			{ on: false, disabled: false, text: "app /home/me/app" },
		]);
		// The Ask hint is under the switch and describes it, not part of its name.
		const hint = markup.match(/<span id="([^"]+)" class="field-hint">([^<]*)<\/span>/)!;
		expect(hint[2]).toBe(PULL_SECTION_TEXT.askHint);
		expect(markup).toContain(`aria-describedby="${hint[1]}"`);
		// The group's line is the hint for the cards, and each repository is a card in the list.
		expect(markup).toContain(PULL_SECTION_TEXT.skipOn);
		expect(markup).toContain("<ul class=\"settings-cards pull-cards\" aria-label=\"Repositories\">");
		expect(markup.match(/<li class="settings-card">/g)).toHaveLength(2);
		expect(markup).not.toContain("Skip pull confirmation");
		// Nothing differs from what is saved, so Save is marked off.
		expect(markup).toContain("aria-disabled=\"true\"");
	});

	test("says what the section changes and where it is kept, without repeating a hint", () => {
		const markup = view();
		expect(markup).toContain(`<p class="settings-section-text">${PULL_SECTION_TEXT.description.replace("'", "&#x27;")}</p>`);
		for (const sentence of [PULL_SECTION_TEXT.confirmation, PULL_SECTION_TEXT.askHint, PULL_SECTION_TEXT.skipOn]) expect(PULL_SECTION_TEXT.description).not.toContain(sentence);
		expect(markup.split("Push always shows its dialog.")).toHaveLength(2);
		// One sentence, which neither names the switch nor says what it does.
		expect(PULL_SECTION_TEXT.description.split(". ")).toHaveLength(1);
		expect(PULL_SECTION_TEXT.description).not.toMatch(/Ask|at once|dialog/);
	});

	test("disables every repository's card while Ask before pulling is off, keeps what each is set to, and says why", () => {
		const draft = { ask: false, skip: ["/work/app"] };
		const markup = view({ draft });
		expect(switches(markup)).toEqual([
			{ on: false, disabled: false, text: "Ask before pulling" },
			{ on: true, disabled: true, text: "app /work/app" },
			{ on: false, disabled: true, text: "app /home/me/app" },
		]);
		expect(markup).toContain(PULL_SECTION_TEXT.skipOff);
		expect(markup).not.toContain(PULL_SECTION_TEXT.skipOn);
		// Turning Ask off is a change, so Save is offered with the cards disabled.
		expect(markup).not.toContain("aria-disabled=\"true\"");
	});

	test("says when there are no repositories, in the group, with no list and no line about them, with Ask on or off", () => {
		expect(view({ repositories: [], draft: { ask: false, skip: [] } })).not.toContain(PULL_SECTION_TEXT.skipOff);
		const markup = view({ repositories: [] });
		expect(markup).not.toContain(PULL_SECTION_TEXT.skipOn);
		expect(groups(markup)).toEqual(["Confirmation", "Skip for these repositories"]);
		expect(markup).toContain(`<p class="dialog-note">${PULL_SECTION_TEXT.none}</p>`);
		expect(markup).not.toContain("settings-cards");
	});
});

describe("the Pull setting through the store", () => {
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
});
