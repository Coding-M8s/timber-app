import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { landingActions, landingPage } from "../src/mainview/components/Landing";
import { LandingDiff } from "../src/mainview/components/LandingDiff";
import { resolvedLabels } from "../src/mainview/components/LandingReview";
import { squareAfterKey } from "../src/mainview/components/LandingCards";
import { LandingSettingsView, keptChecks, sameLandingDraft } from "../src/mainview/components/settings/LandingSettings";
import { describePickSquares, meeting, pickSquares } from "../src/mainview/components/LandingPick";
import { startPlanned } from "../src/mainview/components/use-landing-pick";
import { titleBarNames } from "../src/mainview/components/TitleBar";
import { createMockEngine } from "../src/mainview/engine/mock";
import { applyLandingSample, landingSampleBranches, landingSampleRepository } from "../src/mainview/engine/mock-landing-sample";
import { landingShown, onScreen } from "../src/mainview/on-screen";
import { settingsSearch } from "../src/mainview/settings-search-format";
import { createAppStore } from "../src/mainview/store/store";
import { describeEnded, endedStates, legendOf, toneOf } from "../src/mainview/landing-states";
import { FINISH_ASKING, FINISH_LABEL, FINISH_MERGED_LINE, describeMerged } from "../src/mainview/landing-finish";
import { LANDING_TEXT } from "../src/mainview/landing-format";
import { type Landing, type LandingPlan, landingPullRequestCommand } from "../src/shared/landing";
import { landingMergeSide } from "../src/shared/landing-merge-side";
import { manualClock } from "./support/clock";
import { barePullRequest } from "./support/pull-request";

/**
 * The Landing screen (issue 1538) over the mock engine: the Settings switch,
 * the sidebar row, the store, and List and Cards drawn from one landing.
 */

const REPOSITORY = landingSampleRepository.path;
const settle = async () => {
	for (let round = 0; round < 20; round++) await Bun.sleep(0);
};

async function started(shown = true) {
	const engine = createMockEngine([landingSampleRepository]);
	applyLandingSample(engine);
	const store = createAppStore(engine, manualClock().schedule);
	store.start();
	await settle();
	if (!shown) await store.savePreferences({ showLanding: false });
	const draw = () => renderToStaticMarkup(<App store={store} />);
	const landing = () => store.getState().landings[REPOSITORY]!;
	return { engine, store, draw, landing };
}

async function planned(app: Awaited<ReturnType<typeof started>>, check = "bun test") {
	const answer = await app.store.planLanding({ repository: REPOSITORY, branches: landingSampleBranches });
	if (answer.outcome !== "planned") throw new Error(answer.message);
	const { branches, main, branch, command } = answer.plan;
	app.store.openLanding(REPOSITORY);
	const begun = await app.store.startLanding({ repository: REPOSITORY, branches, main, branch, command, check });
	if (begun.outcome !== "done") throw new Error(begun.message);
}

const settled = async (app: Awaited<ReturnType<typeof started>>) => {
	await app.engine.landingSettled(REPOSITORY);
	await settle();
};

const actionNames = (landing: Landing, view?: "review" | "approve") => landingActions(landing, landingPage(landing, view && { id: landing.id, view }), { change: () => {}, show: () => {} }).map(action => action.label);

/** Cards has one grid with each branch once, under the line that sums up the steps, and List gives the landed ones the same numbers. */
async function sameInBoth(app: Awaited<ReturnType<typeof started>>) {
	const states = endedStates(app.landing());
	const list = app.draw();
	await app.store.savePreferences({ landingView: "cards" });
	const cards = app.draw();
	await app.store.savePreferences({ landingView: "list" });
	expect(cards).toContain(describeEnded(app.landing()));
	expect(cards).not.toContain("data-step");
	const squares = [...cards.matchAll(/<button[^>]*class="landing-tile [^>]*aria-label="((?:\d+\. )?[^:"]+): /g)].map(match => match[1]);
	expect(squares).toEqual(states.map(({ number, branch }) => `${number === null ? "" : `${number}. `}${branch}`));
	const rows = [...list.matchAll(/crew-plan-number">(\d+)<\/span><button[^>]*>([^<]+)</g)].map(match => `${match[1]}. ${match[2]}`);
	expect(rows).toEqual(states.filter(({ kind }) => kind === "landed").map(({ number, branch }) => `${number}. ${branch}`));
	const legend = cards.slice(cards.indexOf('class="landing-legend"'));
	expect(legend.slice(0, legend.indexOf("</ul>")).match(/<li/g)!.length).toBe(legendOf(states).length);
}

describe("the Landing row and screen", () => {
	test("turned off: no row, and opening it does nothing", async () => {
		const app = await started(false);
		app.store.openLanding(REPOSITORY);
		expect(landingShown(onScreen(app.store.getState()))).toBeNull();
		expect(app.draw()).not.toContain("landing-row");
	});

	test("on at first, the row opens Pick, and turning it off shows the worktree again", async () => {
		const app = await started();
		expect(app.draw()).toContain("landing-row");
		app.store.openLanding(REPOSITORY);
		await settle();
		expect(titleBarNames(app.store.getState()).branch).toBe("Mass-merge");
		const markup = app.draw();
		expect(markup).toContain("Finished worktrees");
		expect(markup).toContain("It has uncommitted changes");
		expect(markup).toContain("Check command");
		await app.store.savePreferences({ showLanding: false });
		expect(landingShown(onScreen(app.store.getState()))).toBeNull();
	});

	test("Cards draws Pick as checkboxes with a legend in words", async () => {
		const app = await started();
		app.store.openLanding(REPOSITORY);
		await app.store.savePreferences({ landingView: "cards" });
		await settle();
		const markup = app.draw();
		expect(markup).toContain('role="checkbox"');
		expect(markup).toContain("Not ticked");
		expect(markup).toContain("Press a card to tick or untick it.");
		expect(markup).toMatch(/<ul class="landing-legend"[^>]*><li /);
		expect(markup.split('class="landing-board"').length - 1).toBe(1);
	});

	test("Pick's one grid has the planned numbers and the conflict's file on the ticked tiles, without those that cannot be merged", () => {
		const row = (branch: string) => ({ branch, worktree: landingSampleRepository.worktrees[0]!, title: `Title of ${branch}`, words: "", ready: true });
		const choices = { finished: ["a", "b", "c"].map(row), cannot: [{ ...row("d"), reason: "Its HEAD is detached" }] };
		const plan = { order: ["b", "a"], conflicts: [{ branch: "a", with: "b", files: ["x.ts"] }] } as unknown as LandingPlan;
		const squares = pickSquares({ choices, ticked: ["a", "b"], plan });
		expect(squares.map(({ branch, number, kind, ring }) => [branch, number, kind, ring])).toEqual([["a", 2, "ticked", "meets"], ["b", 1, "ticked", "meets"], ["c", null, "unticked", null]]);
		expect(squares.map(square => [toneOf(square), square.detail])).toEqual([["meets", "x.ts"], ["meets", "x.ts"], ["unticked", ""]]);
		expect(squares[0]!.note).toBe("Title of a. Git cannot merge it with b in x.ts.");
		expect(legendOf(squares).map(entry => entry.words)).toEqual(["2 meet a conflict", "1 not ticked"]);
		expect(describePickSquares({ choices, ticked: ["a", "b"], plan })).toBe("2 of 3 ticked. Press a card to tick or untick it.");
		expect(describePickSquares({ choices, ticked: [], plan: null })).toBe("0 of 3 ticked. Press a card to tick or untick it.");
	});

	test("on Run each branch has one tile, with its name, its state in words and the whole name on hover", async () => {
		const app = await started();
		app.engine.holdLanding(true);
		await planned(app);
		for (let stage = 0; stage < 4; stage++) await app.engine.stepLanding(REPOSITORY);
		await app.store.savePreferences({ landingView: "cards" });
		const markup = app.draw();
		const names = [...markup.matchAll(/<span class="landing-branch">([^<]+)<\/span>/g)].map(match => match[1]);
		expect([...names].sort()).toEqual([...landingSampleBranches].sort());
		const tiles = [...markup.matchAll(/<button[^>]*class="landing-tile [\s\S]*?<\/button>/g)].map(match => match[0]);
		expect(tiles.length).toBe(names.length);
		for (const [at, tile] of tiles.entries()) {
			expect(tile).toContain(`title="${names[at]}"`);
			expect(tile).toMatch(/<span class="landing-state">.*?<span>[A-Z][^<]+<\/span><\/span>/);
		}
		expect(markup).toContain('class="landing-rail"');
		expect(markup).not.toContain("landing-phases");
		await app.store.savePreferences({ landingView: "list" });
		expect(app.draw()).toContain("landing-phases");
	});

	test("finishing is offered only once the list says the landing's pull request is merged (issue 1552)", async () => {
		const app = await started();
		await planned(app);
		await settled(app);
		const ready = app.landing();
		const approved = await app.store.approveLanding({ repository: REPOSITORY, id: ready.id, commit: ready.commit!, title: "T", body: "B", command: landingPullRequestCommand(ready, "T", "B") });
		expect(approved.outcome).toBe("done");
		const { pullRequest, worktree, branch } = app.landing();
		// The list as the host would have it for the landing's worktree, in the state asked for.
		const list = async (state: "open" | "merged") => {
			app.engine.readPullRequests = async () => ({ ok: true, worktrees: [{ path: worktree!, branch, outcome: "found", pullRequest: barePullRequest(pullRequest!.number, state) }] });
			app.engine.announcePullRequestsChange(REPOSITORY);
			await settle();
			return app.draw();
		};
		const open = await list("open");
		expect(open).toContain(LANDING_TEXT.mainUnchanged);
		expect(open).not.toContain(FINISH_LABEL);
		const merged = await list("merged");
		expect(merged).toContain(describeMerged(pullRequest!.number));
		expect(merged).toContain(FINISH_MERGED_LINE);
		expect(merged).toContain(`${FINISH_LABEL}\u2026`);
		expect(merged).not.toContain(LANDING_TEXT.mainUnchanged);
		// Pressing it opens the dialog, which asks what finishing would do before it shows any branch.
		app.store.openDialog({ kind: "finish-landing", repository: REPOSITORY, id: app.landing().id });
		expect(app.draw()).toContain(FINISH_ASKING);
	});

	test("run, ready, review, approve and opened, the same branches in List and Cards", async () => {
		const app = await started();
		app.engine.holdLanding(true);
		await planned(app);
		expect(actionNames(app.landing())).toEqual(["Stop"]);
		expect(app.draw()).toContain("Picked");
		for (let stage = 0; stage < 40 && app.landing().phase !== "ready"; stage++) await app.engine.stepLanding(REPOSITORY);
		app.engine.holdLanding(false);
		await settled(app);
		const ready = app.landing();
		expect(ready.phase).toBe("ready");
		expect(actionNames(ready)).toEqual(["Again", "Forget", "Review\u2026"]);
		expect(app.draw()).toContain("Set aside");
		await app.store.savePreferences({ landingView: "cards" });
		const cards = app.draw();
		for (const branch of ready.order) expect(cards).toContain(`: ${branch}: `.slice(2));
		for (const step of ["all", "order", "merge", "test", "search", "approve", "pull"]) expect(cards).toContain(`data-step="${step}"`);
		await app.store.savePreferences({ landingView: "list" });

		app.store.showLandingView(REPOSITORY, ready.id, "review");
		expect(app.draw()).toContain("Resolved conflicts");
		for (const view of ["review", "approve"] as const) {
			app.store.showLandingView(REPOSITORY, ready.id, view);
			await sameInBoth(app);
		}
		app.store.showLandingView(REPOSITORY, ready.id, "approve");
		expect(app.draw()).toContain("Command that will run");
		expect(app.draw()).toContain(`Approve ${ready.landed.length} branches`);
		await app.store.approveLanding({ repository: REPOSITORY, id: ready.id, commit: ready.commit!, title: "T", body: "B", command: "not the command" })
			.then(answer => expect(answer.outcome).toBe("refused"));
		app.engine.moveLandingMain(REPOSITORY);
		const request = { repository: REPOSITORY, id: ready.id, commit: ready.commit!, title: "T", body: "B", command: landingPullRequestCommand(ready, "T", "B") };
		expect((await app.store.approveLanding(request)).outcome).toBe("moved");
		const names = (refused: boolean) => landingActions(ready, "approve", { change: () => {}, show: () => {}, refused }).map(action => action.label);
		expect([names(false), names(true)]).toEqual([["Back to review"], ["Again", "Back to review"]]);
		await app.store.changeLanding({ repository: REPOSITORY, id: ready.id, action: "again" });
		await settled(app);
		const again = app.landing();
		expect(again.id).not.toBe(ready.id);
		// The place was the old landing's.
		expect(landingPage(again, app.store.getState().landingPlaces[REPOSITORY])).toBe("run");
		expect((await app.store.approveLanding({ ...request, id: again.id, commit: again.commit!, command: landingPullRequestCommand(again, "T", "B") })).outcome).toBe("done");
		await settle();
		expect(app.draw()).toContain("Open pull request");
		expect(actionNames(app.landing())).toEqual(["New mass-merge"]);
		await sameInBoth(app);
		await app.store.changeLanding({ repository: REPOSITORY, id: again.id, action: "forget" });
		await settle();
		expect(app.draw()).toContain("Finished worktrees");
	});

	test("stopped offers Continue, Again and Forget, and says what Forget keeps", async () => {
		const app = await started();
		app.engine.holdLanding(true);
		await planned(app);
		for (let stage = 0; stage < 4; stage++) await app.engine.stepLanding(REPOSITORY);
		await app.store.changeLanding({ repository: REPOSITORY, id: app.landing().id, action: "stop" });
		await settled(app);
		expect(app.landing().phase).toBe("stopped");
		expect(actionNames(app.landing())).toEqual(["Continue", "Again", "Forget"]);
		if (app.landing().worktree !== null) expect(app.draw()).toContain("Done removes them");
	});

	test("with no check there is no approval, and it says why", async () => {
		const app = await started();
		await planned(app, "");
		await settled(app);
		const landing = app.landing();
		app.store.showLandingView(REPOSITORY, landing.id, "review");
		expect(app.draw()).toContain("cannot be approved");
		expect(landingActions(landing, "review", { change: () => {}, show: () => {} }).at(-1)).toMatchObject({ name: "approve", disabled: true });
	});

	test("a landing that becomes ready while another screen shows says so", async () => {
		const app = await started();
		await planned(app);
		app.store.select(landingSampleRepository.worktrees[0]!.id);
		await settled(app);
		expect(app.store.getState().toasts.map(toast => toast.text).join()).toContain("is ready for your approval");
		expect(app.draw()).toContain("Mass-merge is ready for your approval");
	});
});

/** The fill of each branch's tile in Cards, or of its row in List, by branch. */
function fills(markup: string, view: "list" | "cards"): Record<string, string> {
	if (view === "cards") return Object.fromEntries([...markup.matchAll(/<button[^>]*class="landing-tile [^"]*" style="--landing-fill:([^;]+);[^"]*" title="([^"]+)"/g)].map(match => [match[2]!, match[1]!]));
	return Object.fromEntries([...markup.matchAll(/<li[^>]*style="--landing-fill:([^;]+);[^"]*"[^>]*>([\s\S]*?)<\/li>/g)].flatMap(match => {
		const branch = landingSampleBranches.find(name => match[2]!.includes(`>${name}<`));
		return branch === undefined ? [] : [[branch, match[1]!]];
	}));
}

async function sameColors(app: Awaited<ReturnType<typeof started>>) {
	await app.store.savePreferences({ landingView: "list" });
	const rows = fills(app.draw(), "list");
	await app.store.savePreferences({ landingView: "cards" });
	const tiles = fills(app.draw(), "cards");
	expect(Object.keys(tiles).length).toBeGreaterThan(1);
	expect(rows).toEqual(tiles);
}

describe("the colors in List and Cards", () => {
	test("a row and its tile have one color on Pick, through the run, and after it", async () => {
		const app = await started();
		app.store.openLanding(REPOSITORY);
		await settle();
		await sameColors(app);
		app.engine.holdLanding(true);
		await planned(app);
		for (let stage = 0; stage < 40 && app.landing().phase !== "ready"; stage++) {
			await app.engine.stepLanding(REPOSITORY);
			await settle();
			if (app.landing().order.length > 0) await sameColors(app);
		}
		app.engine.holdLanding(false);
		await settled(app);
		for (const view of ["review", "approve"] as const) {
			app.store.showLandingView(REPOSITORY, app.landing().id, view);
			await sameColors(app);
		}
	});

	test("a picked color changes the tile, the row's bar, the legend and a done step, and Reset brings the default back", async () => {
		const app = await started();
		await planned(app);
		await settled(app);
		const branch = app.landing().landed.find(entry => entry.merged.length === 0)!.branch;
		const drawn = async () => {
			await app.store.savePreferences({ landingView: "list" });
			const row = fills(app.draw(), "list")[branch];
			await app.store.savePreferences({ landingView: "cards" });
			const cards = app.draw();
			return {
				row,
				tile: fills(cards, "cards")[branch],
				legend: cards.slice(cards.indexOf('class="landing-legend"')).match(/<li style="--landing-fill:([^;]+);/)?.[1],
				step: cards.match(/<li class="done" style="--landing-fill:([^;]+);[^"]*" data-step="all"/)?.[1],
			};
		};
		const all = (color: string) => ({ row: color, tile: color, legend: color, step: color });
		expect(await drawn()).toEqual(all("#73c991"));
		await app.store.savePreferences({ landingColors: { good: "#123456" } });
		expect(await drawn()).toEqual(all("#123456"));
		await app.store.setLandingColors({});
		expect(await drawn()).toEqual(all("#73c991"));
		expect(app.store.getState().landingColorsPending).toBeNull();
	});
});

describe("starting what Pick planned", () => {
	async function plannedApp() {
		const app = await started();
		const answer = await app.store.planLanding({ repository: REPOSITORY, branches: landingSampleBranches });
		if (answer.outcome !== "planned") throw new Error(answer.message);
		return { ...app, plan: answer.plan };
	}
	const checks = (app: Awaited<ReturnType<typeof plannedApp>>) => app.store.getState().preferences.landingChecks;

	test("keeps the check, what was ticked and the conflicts, and starts", async () => {
		const app = await plannedApp();
		expect(await startPlanned(app.store, REPOSITORY, { plan: app.plan, ticked: landingSampleBranches, check: " bun test " })).toBeNull();
		expect(checks(app)).toEqual({ [REPOSITORY]: "bun test" });
		expect(app.store.landingDraft(REPOSITORY).started).toEqual({ conflicts: app.plan.conflicts, branches: landingSampleBranches });
		await settled(app);
		expect(app.landing().check).toBe("bun test");
	});

	test("an emptied check is no longer kept", async () => {
		const app = await plannedApp();
		await app.store.savePreferences({ landingChecks: { [REPOSITORY]: "bun test", "/other": "make" } });
		await startPlanned(app.store, REPOSITORY, { plan: app.plan, ticked: landingSampleBranches, check: "" });
		expect(checks(app)).toEqual({ "/other": "make" });
	});

	test("says why a start was refused", async () => {
		const app = await plannedApp();
		const refused = await startPlanned(app.store, REPOSITORY, { plan: { ...app.plan, command: "another command" }, ticked: landingSampleBranches, check: "" });
		expect(refused).toBeString();
		expect(app.landing()).toBeNull();
	});

	test("counts the branches that meet a conflict with main or an earlier branch", () => {
		const conflict = (branch: string, other: string | null) => ({ branch, with: other, files: ["a"] });
		expect(meeting({ order: ["a", "b", "c", "d"], conflicts: [conflict("a", "b"), conflict("c", null), conflict("d", "gone")] })).toBe(2);
	});
});

describe("small parts", () => {
	test("the arrow keys move among the tiles by as many as a row has", () => {
		expect([squareAfterKey(0, 12, "ArrowRight", 5), squareAfterKey(0, 12, "ArrowDown", 5), squareAfterKey(1, 12, "ArrowUp", 5), squareAfterKey(3, 12, "End", 5), squareAfterKey(3, 12, "a", 5), squareAfterKey(0, 12, "ArrowDown", 10)]).toEqual([1, 5, 1, 11, null, 10]);
	});

	test("two resolved files of one name are told apart by their branch", () => {
		const file = (path: string) => ({ path, rules: [], objects: { base: null, ours: null, theirs: null, result: null } });
		expect(resolvedLabels([{ branch: "a", file: file("x/i.ts") }, { branch: "b", file: file("y/i.ts") }, { branch: "b", file: file("g.md") }])).toEqual(["i.ts (a)", "i.ts (b)", "g.md"]);
	});

	test("a side shows how many unchanged lines are behind its rows", () => {
		const lines = Array.from({ length: 12 }, (_, at) => `const line${at + 1} = ${at + 1};`);
		const text = `${lines.join("\n")}\n`;
		const patch = `diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -8,2 +8,3 @@\n ${lines[7]}\n+${lines[8]}\n ${lines[9]}\n`;
		const markup = renderToStaticMarkup(<LandingDiff title="Theirs: b" path="a.ts" side={landingMergeSide(patch, text)} />);
		expect(markup).toContain("Show 7 unchanged lines");
		expect(markup).toContain("Show 2 unchanged lines");
	});

	test("Settings draws the group, disabled while off, with the suggestion that differs", () => {
		const draft = { shown: false, view: "list" as const, checks: { "/a": "bun test" } };
		const repositories = [{ path: "/a", name: "a" }, { path: "/b", name: "b" }];
		const markup = renderToStaticMarkup(<LandingSettingsView draft={draft} repositories={repositories} suggestions={{ "/a": "bun test", "/b": "go test ./..." }} onEdit={() => {}} />);
		expect(markup).toContain("Show Mass-merge");
		expect(markup).toContain('<fieldset class="settings-choice" disabled="">');
		expect(markup).toContain("Use go test ./..., from this repository");
		expect(markup).not.toContain("Use bun test, from this repository");
		expect(keptChecks({ "/a": " bun test ", "/b": "  " })).toEqual({ "/a": "bun test" });
		expect(sameLandingDraft(draft, { ...draft, checks: { "/a": "bun test", "/b": "" } })).toBe(true);
		expect(sameLandingDraft(draft, { ...draft, view: "cards" })).toBe(false);
	});

	test("Settings search finds the switch", () => {
		expect(JSON.stringify(settingsSearch("Show Mass-merge"))).toContain("orchestration");
		for (const typed of ["Colors", "Reset colors"]) expect(JSON.stringify(settingsSearch(typed))).toContain("Colors");
	});
});
