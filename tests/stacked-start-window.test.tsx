import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { DispatchList } from "../src/mainview/components/DispatchDialog";
import { RebaseDialog } from "../src/mainview/components/RebaseDialog";
import { SetBaseDialog } from "../src/mainview/components/SetBaseDialog";
import { CardStackedStart } from "../src/mainview/components/card-addons/StackedStart";
import { type DispatchSources, describeDispatchFailure, dispatchCommands, dispatchRows, dispatchedIssues, withChoice } from "../src/mainview/dispatch-format";
import { describeQueued } from "../src/mainview/dispatch-queue-format";
import { createMockEngine } from "../src/mainview/engine/mock";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import type { QueueLine } from "../src/shared/dispatch";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import type { StackFrom } from "../src/shared/stacked-start";
import { linked, listedIssue, pathOf } from "./support/dispatch-scene";

/** Starting from a blocker's branch in the window (issue 1241): the dialog's choice, the queue's words, and the card over the mock engine. */

const TIMBER = "/work/timber";
const FROM: StackFrom = { key: "12", url: "https://github.com/example/timber/issues/12", branch: "GH-12", base: "refs/heads/GH-12" };
const sources = (): DispatchSources => ({
	githubRepository: "example/timber", worktrees: [linked("12")], repository: { path: TIMBER, remotes: ["origin"] }, starting: [], queue: [], free: 3,
	agents: [{ name: "Codex", command: "codex" }], locations: [{ name: "Codex", command: "codex", lookup: { state: "found", path: "/bin/codex" } }], repositoryAgent: "Codex", notOffered: [], workflows: { ok: true, workflows: [] },
});
const ISSUES = [listedIssue("51", ["12"]), listedIssue("12")];
const chosen = (stacked: boolean) => dispatchRows(ISSUES, withChoice(withChoice({}, "github:51", { ticked: true }), "github:51", { stacked }), sources());

describe("the dialog's choice", () => {
	test("is off until picked: the row waits, and the command starts from the default", () => {
		const [row] = chosen(false);
		expect(row!.offer).toEqual(FROM);
		expect(row!.note).toBe("Waits for #12");
		const sent = dispatchedIssues(chosen(false));
		expect(sent[0]).not.toHaveProperty("from");
		expect(dispatchCommands(TIMBER, sent).join("\n")).not.toContain("GH-12");
	});

	test("picked, the row starts now and the commands name the branch", () => {
		expect(chosen(true)[0]!.note).toBe("Starts now");
		const sent = dispatchedIssues(chosen(true));
		expect(sent[0]!.from).toEqual(FROM);
		expect(dispatchCommands(TIMBER, sent)).toEqual([expect.stringContaining("--base refs/heads/GH-12"), "git config branch.NEW-BRANCH.gh-merge-base GH-12"]);
	});

	test("shows for a ticked, blocked row only", () => {
		const markup = (rows: ReturnType<typeof chosen>) => renderToStaticMarkup(
			<DispatchList rows={rows} tracker="github" truncated={false} workflows={{ ok: true, workflows: [] }} agents={[]} locations={null} signIns={null} notOffered={[]} onChange={() => {}} onWorkflow={() => {}} />,
		);
		expect(markup(chosen(false))).toContain('aria-label="Start from for #51"');
		expect(markup(chosen(false))).toContain("Wait for #12");
		expect(markup(chosen(false))).toContain("GH-12 (not published yet)");
		expect(markup(dispatchRows(ISSUES, {}, sources()))).not.toContain("Start from");
	});

	test("a queued one names its branch, and only the other blocker it still waits for", () => {
		const line = (blockers: string[]): QueueLine => ({
			tracker: "github", key: "51", workflow: null, agent: "Codex", from: FROM, title: "t", url: "https://github.com/example/timber/issues/51", unread: null, now: false,
			wait: { on: "blockers", blockers: blockers.map(key => ({ key, url: `https://github.com/example/timber/issues/${key}` })) },
		});
		expect(describeQueued(line(["12"]))).toBe("Codex, from GH-12, when a place is free");
		expect(describeQueued(line(["12", "13"]))).toBe("Codex, from GH-12. Waits for #13");
		expect(describeQueued({ ...line(["12"]), now: true })).toBe("Starting in a new worktree");
	});

	test("a config that was not written is said with the reason", () => {
		expect(describeDispatchFailure({ tracker: "github", key: "51", kind: "merge-base", message: "locked.", worktree: pathOf("51") }, [])).toContain("locked.");
	});

	test("a phone cannot ask for it", () => {
		const issue = { tracker: "github", key: "51", workflow: null, agent: "Codex" };
		const dispatch = (sent: object) => PHONE_METHODS.dispatchIssues.params({ repository: TIMBER, issues: [sent] });
		expect(dispatch({ ...issue, shown: "0123456789abcdef" })).toMatchObject({ ok: true });
		expect(dispatch({ ...issue, from: FROM, shown: "0123456789abcdef" })).toMatchObject({ ok: false });
	});
});

describe("the card of a worker that started from its blocker's branch", () => {
	const settle = async () => {
		for (let round = 0; round < 60; round++) await Bun.sleep(1);
	};

	async function started() {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		await store.savePreferences({ showOrchestration: true });
		store.openOrchestration(TIMBER);
		await settle();
		const agent = store.getState().preferences.agents[0]!.name;
		const dispatch = async (issue: object) => {
			expect(await store.dispatchIssues({ repository: TIMBER, issues: [{ tracker: "github", workflow: null, agent, ...issue } as never] })).toBeNull();
			await settle();
		};
		await dispatch({ key: "42" });
		const blocker = store.getState().repositories.find(one => one.path === TIMBER)!.worktrees.find(one => one.issue?.kind === "linked" && one.issue.key === "42")!;
		const link = blocker.issue as { url: string };
		await dispatch({ key: "46", from: { key: "42", url: link.url, branch: blocker.branch, base: `refs/heads/${blocker.branch}` } });
		return { store, blocker };
	}

	test("names the branch it started from", async () => {
		const { store, blocker } = await started();
		expect(store.getState().dispatches[TIMBER]!.workers.find(one => "key" in one && one.key === "46")!.from).toMatchObject({ branch: blocker.branch });
		expect(renderToStaticMarkup(<App store={store} />)).toContain(`Started from ${blocker.branch} (#42).`);
	});

	test("its button opens Timber's dialog with the ref it names", async () => {
		const { store } = await started();
		const worktree = store.getState().repositories.find(one => one.path === TIMBER)!.worktrees[1]!.id;
		const dialog = (element: React.ReactNode) => renderToStaticMarkup(<StoreProvider store={store}>{element}</StoreProvider>);
		const request = { repository: TIMBER, worktree };
		expect(dialog(<RebaseDialog request={{ kind: "rebase-worktree", ...request, onto: "refs/remotes/origin/dev" }} />)).toContain('value="origin/dev"');
		expect(dialog(<SetBaseDialog request={{ kind: "set-base", ...request, base: "refs/remotes/origin/GH-12" }} />)).toContain('value="origin/GH-12"');
		const card = renderToStaticMarkup(<CardStackedStart card={{ lines: ["#12 was merged."], action: { kind: "rebase-worktree", label: "Rebase\u2026" } }} onAction={() => {}} />);
		expect(card).toContain("#12 was merged.");
		expect(card).toContain("Rebase\u2026</button>");
	});
});
