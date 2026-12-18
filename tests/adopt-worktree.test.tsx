import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WorktreeMenuView } from "../src/mainview/components/WorktreeMenu";
import { WorktreeRow } from "../src/mainview/components/WorktreeRow";
import { AdoptWorktreeDialogView, type AdoptWorktreeDialogViewProps } from "../src/mainview/components/AdoptWorktreeDialog";
import { adoptionPlan, runAdoption } from "../src/mainview/components/adopt-worktree-parts";
import {
	ADOPT_LABEL, NOT_FROM_TIMBER_FLAG, NOT_FROM_TIMBER_SENTENCE, adoptFollowUps, adoptIssueSelector, describeAdopted,
} from "../src/mainview/adopt-format";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { describeRow, describeRowMarkers } from "../src/mainview/format";
import { paletteEntries } from "../src/mainview/palette";
import { initialState } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { describeWorktreeMenu, worktreeMenuChoice, worktreeMenuItems } from "../src/mainview/worktree-menu-format";
import type { Worktree } from "../src/shared/model";
import { typedBase } from "../src/shared/rebase-command";
import { notFromTimber } from "../src/shared/worktree-origin";

const PATH = "/work/api-server-worktrees/feat-x";
const handMade: Worktree = {
	id: "id:hand", path: PATH, canonicalPath: PATH, branch: "feat/x", head: null, primary: false, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: { kind: "unassigned" }, issue: null, sync: null, baseCounts: null,
};
const fromTimber: Worktree = { ...handMade, base: { kind: "assigned", ref: "refs/remotes/origin/main" } };
const primary: Worktree = { ...handMade, primary: true };

const API = "/work/api-server";
/** The mock's worktree added with plain Git: Timber saved no base for it. */
const HAND_MADE = sampleRepositories[1]!.worktrees[1]!;

describe("Which worktrees are marked as not from Timber (issue 324)", () => {
	test("a linked worktree with no saved base is marked", () => {
		expect(notFromTimber(handMade)).toBe(true);
	});

	test("the primary checkout, a worktree with a saved base, and one whose record does not say are not", () => {
		expect(notFromTimber(primary)).toBe(false);
		expect(notFromTimber(fromTimber)).toBe(false);
		expect(notFromTimber({ ...handMade, base: { kind: "commit", commit: "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432" } })).toBe(false);
		expect(notFromTimber({ ...handMade, base: { kind: "invalid", reason: "stale" } })).toBe(false);
		// A Timber from before the field says nothing, which is not "no base".
		expect(notFromTimber({ ...handMade, base: null })).toBe(false);
	});

	test("the mock has a hand-made worktree, and its other worktrees made with Timber are not marked", () => {
		expect(HAND_MADE.branch).toBe("feat/rate-limit-headers");
		expect(notFromTimber(HAND_MADE)).toBe(true);
		expect(sampleRepositories[0]!.worktrees.filter(notFromTimber)).toEqual([]);
	});
});

describe("The not from Timber flag on the row", () => {
	test("is the first of the row's flags, with its sentence as the tooltip and in the row's description", () => {
		const markers = describeRowMarkers(handMade, null, { kind: "running" });
		const flags = markers.filter(marker => marker.place === "state");
		expect(flags[0]).toEqual({ kind: "not-from-timber", place: "state", text: "not from Timber", tooltip: NOT_FROM_TIMBER_SENTENCE });
		expect(flags.map(marker => marker.kind)).toEqual(["not-from-timber", "removing"]);
		expect(describeRow(markers)).toContain(NOT_FROM_TIMBER_SENTENCE);
		expect(NOT_FROM_TIMBER_FLAG).toBe("not from Timber");
		expect(NOT_FROM_TIMBER_SENTENCE).toBe("This worktree was not created with Timber, so it has no saved base. Rebase and Changes against base cannot run until it has one. Choose Set up with Timber to add it.");
	});

	test("reads Worktree, then the flag, as a quiet row-flag hidden from screen readers, before the other flags", () => {
		const markup = renderToStaticMarkup(<WorktreeRow worktree={{ ...handMade, locked: true }} selected={false} onSelect={() => {}} />);
		const flag = `<span class="row-flag" title="${NOT_FROM_TIMBER_SENTENCE}" aria-hidden="true">not from Timber</span>`;
		expect(markup).toContain(flag);
		expect(markup.indexOf("Worktree")).toBeLessThan(markup.indexOf(flag));
		expect(markup.indexOf(flag)).toBeLessThan(markup.indexOf(">locked<"));
		expect(renderToStaticMarkup(<WorktreeRow worktree={fromTimber} selected={false} onSelect={() => {}} />)).not.toContain("not from Timber");
	});

	test("is not on a worktree from Timber or on the primary checkout", () => {
		for (const worktree of [fromTimber, primary]) expect(describeRowMarkers(worktree).map(marker => marker.kind)).not.toContain("not-from-timber");
	});
});

describe("Set up with Timber in the row's menu", () => {
	test("leads a marked row's menu, with a separator after it, and opens its dialog", () => {
		const items = worktreeMenuItems(handMade);
		expect(items[0]).toMatchObject({ id: "adopt", label: ADOPT_LABEL, disabled: false, note: null, separatorAfter: true });
		expect(ADOPT_LABEL).toBe("Set up with Timber…");
		expect(items.filter(item => item.separatorAfter)).toHaveLength(1);
		expect(worktreeMenuChoice(API, handMade, "adopt")).toEqual({ kind: "adopt-worktree", repository: API, worktree: "id:hand" });
	});

	test("the menu draws a separator after it, and only there", () => {
		const markup = renderToStaticMarkup(<WorktreeMenuView label={describeWorktreeMenu(handMade)} items={worktreeMenuItems(handMade)} at={{ left: 10, top: 20 }} idBase="m" />);
		expect(markup.match(/role="separator"/g)).toHaveLength(1);
		expect(markup.indexOf("Set up with Timber\u2026")).toBeLessThan(markup.indexOf('role="separator"'));
		expect(renderToStaticMarkup(<WorktreeMenuView label="x" items={worktreeMenuItems(fromTimber)} at={{ left: 10, top: 20 }} idBase="m" />)).not.toContain('role="separator"');
	});

	test("is not in an unmarked row's menu, and choosing it there opens nothing", () => {
		for (const worktree of [fromTimber, primary]) {
			expect(worktreeMenuItems(worktree).map(item => item.id)).not.toContain("adopt");
			expect(worktreeMenuChoice(API, worktree, "adopt")).toBeNull();
		}
	});

	test("is off while Timber removes the worktree", () => {
		const item = worktreeMenuItems(handMade, true)[0]!;
		expect(item).toMatchObject({ id: "adopt", disabled: true });
		expect(worktreeMenuChoice(API, handMade, "adopt", true)).toBeNull();
	});
});

describe("Set up with Timber in the palette", () => {
	test("is listed for a selected marked worktree, and not for one made with Timber", async () => {
		const store = createAppStore(createMockEngine());
		store.start();
		await Bun.sleep(0);
		store.select(HAND_MADE.id);
		const entry = paletteEntries(store.getState()).find(candidate => candidate.id === "action:adopt-worktree")!;
		expect(entry).toMatchObject({ label: ADOPT_LABEL, disabledReason: null, action: { kind: "dialog", request: { kind: "adopt-worktree", repository: API, worktree: HAND_MADE.id } } });
		store.select(sampleRepositories[0]!.worktrees[1]!.id);
		expect(paletteEntries(store.getState()).map(candidate => candidate.id)).not.toContain("action:adopt-worktree");
		expect(paletteEntries(initialState).map(candidate => candidate.id)).not.toContain("action:adopt-worktree");
	});
});

describe("The issue to link, as typed", () => {
	test("nothing typed links nothing", () => {
		expect(adoptIssueSelector("  ", "github")).toEqual({ kind: "none" });
	});

	test("a whole selector is taken as it is, and a bare key goes with the tracker", () => {
		expect(adoptIssueSelector("jira:ENG-12", "github")).toEqual({ kind: "selector", selector: "jira:ENG-12" });
		expect(adoptIssueSelector("42", "github")).toEqual({ kind: "selector", selector: "github:42" });
		expect(adoptIssueSelector("#42", "github")).toEqual({ kind: "selector", selector: "github:42" });
		expect(adoptIssueSelector(" ENG-12 ", "linear")).toEqual({ kind: "selector", selector: "linear:ENG-12" });
	});

	test("a key that is not the tracker's, or a bare key with no tracker, asks for a whole selector", () => {
		expect(adoptIssueSelector("ENG-12", "github")).toEqual({ kind: "invalid", reason: "ENG-12 is not a GitHub issue. Type it as github:42, jira:ENG-12, or linear:ENG-12." });
		expect(adoptIssueSelector("42", null)).toEqual({ kind: "invalid", reason: "No default tracker is set up. Type the issue as github:42, jira:ENG-12, or linear:ENG-12." });
	});
});

describe("The commands Set up with Timber shows", () => {
	test("links the issue with timber open on the worktree's path, then runs setup when asked", () => {
		expect(adoptFollowUps(PATH, null, null)).toEqual([]);
		expect(adoptFollowUps(PATH, "github:42", { workflow: "web" })).toEqual([
			{ note: "Then links the worktree to the issue:", command: `timber open --issue github:42 --no-setup --result-file <temporary file> --no-editor --no-agent -- ${PATH}` },
			{ note: "Then runs setup in a terminal in the worktree, without waiting for it:", command: `timber open --setup --workflow web --no-editor --no-agent -- ${PATH}` },
		]);
		expect(adoptFollowUps(PATH, null, { workflow: null })).toEqual([
			{ note: "Then runs setup in a terminal in the worktree, without waiting for it:", command: `timber open --setup --no-editor --no-agent -- ${PATH}` },
		]);
	});

	test("the toast says what was done", () => {
		expect(describeAdopted("feat/x", null, false)).toBe("feat/x is set up with Timber: its base is saved.");
		expect(describeAdopted("feat/x", "github:42", true)).toBe("feat/x is set up with Timber: its base is saved, it is linked to github:42, and setup started.");
	});
});

describe("The plan Set up with Timber runs from its fields", () => {
	const none = { kind: "none" } as const;

	test("names the worktree, the base as typed, the issue, and setup with its workflow only when ticked", () => {
		expect(adoptionPlan(API, handMade, { base: "origin/main", issue: { kind: "selector", selector: "github:42" }, setup: true, workflow: "web" })).toEqual({
			repository: API, worktree: { id: "id:hand", path: PATH, branch: "feat/x" }, label: "feat/x", base: "origin/main", issue: "github:42", setup: { workflow: "web" },
		});
		expect(adoptionPlan(API, handMade, { base: "origin/main", issue: none, setup: false, workflow: "web" })).toMatchObject({ issue: null, setup: null });
	});

	test("is nothing for a worktree that left the list, or an issue that cannot be linked", () => {
		expect(adoptionPlan(API, null, { base: "origin/main", issue: none, setup: false, workflow: null })).toBeNull();
		expect(adoptionPlan(API, handMade, { base: "origin/main", issue: { kind: "invalid", reason: "x" }, setup: false, workflow: null })).toBeNull();
	});
});

describe("Running Set up with Timber on the mock engine", () => {
	async function started() {
		const store = createAppStore(createMockEngine());
		store.start();
		await Bun.sleep(0);
		const listed = () => store.getState().repositories.find(repository => repository.path === API)!.worktrees.find(worktree => worktree.id === HAND_MADE.id)!;
		const plan = (change: Partial<Parameters<typeof runAdoption>[1]> = {}) => ({
			repository: API, worktree: { id: HAND_MADE.id, path: HAND_MADE.path, branch: HAND_MADE.branch }, label: "feat/rate-limit-headers", base: "origin/main", issue: null, setup: null, ...change,
		});
		return { store, listed, plan };
	}

	test("saves the base, and the next listing shows no flag", async () => {
		const { store, listed, plan } = await started();
		const result = await runAdoption(store, plan());
		expect(result).toEqual({ outcome: { ok: true, toast: describeAdopted("feat/rate-limit-headers", null, false) }, failed: null, baseFailureKind: null });
		expect(listed().base).toEqual({ kind: "assigned", ref: "refs/remotes/origin/main" });
		expect(notFromTimber(listed())).toBe(false);
	});

	test("links the issue with timber open on the worktree's exact path, after the base", async () => {
		const asked: string[] = [];
		const store = {
			setWorktreeBase: async () => (asked.push("base"), { outcome: "set" as const, previous: { kind: "unassigned" as const }, current: { kind: "assigned" as const, ref: "refs/remotes/origin/main" } }),
			openWorktree: async (request: unknown) => (asked.push(JSON.stringify(request)), { outcome: "succeeded" as const, worktree: { id: HAND_MADE.id, path: HAND_MADE.path, branch: HAND_MADE.branch }, created: false, setupSkipped: false }),
			startSessionsIn: () => true,
		};
		const result = await runAdoption(store, (await started()).plan({ issue: "github:42" }));
		expect(result.outcome).toEqual({ ok: true, toast: describeAdopted("feat/rate-limit-headers", "github:42", false) });
		expect(asked).toEqual(["base", JSON.stringify({ repository: API, selector: HAND_MADE.path, issue: "github:42" })]);
	});

	test("Timber's refusal of a second issue keeps its words, and the link it had stays", async () => {
		const { store, listed, plan } = await started();
		const result = await runAdoption(store, plan({ issue: "linear:API-19" }));
		expect(result.failed).toBe("issue");
		if (!result.outcome.ok) expect(result.outcome.failure.diagnostic).toContain("This worktree is already linked to linear:API-17; nothing was changed.");
		expect(listed().issue).toEqual(HAND_MADE.issue);
		expect(notFromTimber(listed())).toBe(false);
	});

	test("a refused base stops there with Timber's reason, links nothing, and the flag stays", async () => {
		const { store, listed, plan } = await started();
		const result = await runAdoption(store, plan({ base: "refs/heads/nope", issue: "github:42" }));
		expect(result.failed).toBe("base");
		expect(result.outcome.ok).toBe(false);
		if (!result.outcome.ok) expect(result.outcome.failure.command).toContain("timber base --set refs/heads/nope");
		expect(listed().issue).toEqual(HAND_MADE.issue);
		expect(notFromTimber(listed())).toBe(true);
	});

	test("an issue Timber cannot find fails after the base was saved, with Timber's words", async () => {
		const { store, listed, plan } = await started();
		const result = await runAdoption(store, plan({ issue: "github:99999" }));
		expect(result.failed).toBe("issue");
		if (!result.outcome.ok) {
			expect(result.outcome.failure.diagnostic).toBe("Could not find github:99999. Nothing was changed.");
			expect(result.outcome.failure.command).toContain("timber open --issue github:99999");
		}
		expect(listed().base).toEqual({ kind: "assigned", ref: "refs/remotes/origin/main" });
	});

	test("setup starts in a session of its own when asked, with the workflow", async () => {
		const { store, plan } = await started();
		const asked: unknown[] = [];
		const watched = { ...store, startSessionsIn: (...args: Parameters<typeof store.startSessionsIn>) => (asked.push(args), store.startSessionsIn(...args)) };
		const result = await runAdoption(watched, plan({ setup: { workflow: null } }));
		expect(result.outcome.ok).toBe(true);
		expect(asked).toEqual([[API, { id: HAND_MADE.id, path: HAND_MADE.path, branch: HAND_MADE.branch }, { setup: true, agent: null }]]);
	});
});

describe("The Set up with Timber dialog", () => {
	function render(change: Partial<AdoptWorktreeDialogViewProps> = {}) {
		return renderToStaticMarkup(
			<AdoptWorktreeDialogView
				worktree={handMade}
				path={PATH}
				bases={[]}
				base={typedBase("origin/main")}
				onBase={() => {}}
				issue=""
				onIssue={() => {}}
				trackers={undefined}
				tracker={null}
				onTracker={() => {}}
				setup={false}
				onSetup={() => {}}
				workflows={undefined}
				workflow={null}
				onWorkflow={() => {}}
				submission={{ running: false, failure: null }}
				failed={null}
				baseFailureKind={null}
				onSubmit={() => {}}
				onClose={() => {}}
				{...change}
			/>,
		);
	}

	test("shows the base command first, and the issue and setup commands only when asked for", () => {
		const markup = render();
		expect(markup).toContain("Set up feat/x with Timber");
		expect(markup).toContain(`<pre class="dialog-command" aria-label="Command that will run">timber base --set origin/main --result-file &lt;temporary file&gt; -- ${PATH}</pre>`);
		expect(markup).not.toContain("timber open");
		const all = render({ issue: "github:42", setup: true });
		expect(all).toContain(`timber open --issue github:42 --no-setup --result-file &lt;temporary file&gt; --no-editor --no-agent -- ${PATH}`);
		expect(all).toContain(`timber open --setup --no-editor --no-agent -- ${PATH}`);
	});

	test("cannot run without a base, or with an issue it cannot link", () => {
		expect(render({ base: typedBase("") })).toMatch(/<button type="submit"[^>]*disabled/);
		const bad = render({ issue: "ENG-12" });
		expect(bad).toMatch(/<button type="submit"[^>]*disabled/);
		expect(bad).toContain("No default tracker is set up.");
		expect(render()).not.toMatch(/<button type="submit"[^>]*disabled/);
	});

	test("a failure stays in the dialog with Timber's message, and a failed link says the base was saved", () => {
		const failure = { command: "timber open --issue github:99999", diagnostic: "Could not find github:99999. Nothing was changed.", output: null };
		const markup = render({ issue: "github:99999", submission: { running: false, failure }, failed: "issue" });
		expect(markup).toContain("Could not find github:99999. Nothing was changed.");
		expect(markup).toContain("The base was saved. Only linking the issue failed: change or clear the Issue field, then try again.");
	});

	test("says which issue a worktree is linked to already", () => {
		expect(render({ worktree: { ...handMade, issue: { kind: "linked", tracker: "linear", key: "API-17", url: "https://linear.app/example/issue/API-17" } } }))
			.toContain("Already linked to linear:API-17. Timber refuses another issue without --replace-issue, which this dialog does not pass.");
	});

	test("a worktree that left the list runs nothing", () => {
		const gone = render({ worktree: null });
		expect(gone).toContain(`${PATH} is no longer in the list`);
		expect(gone).toMatch(/<button type="submit"[^>]*disabled/);
	});
});
