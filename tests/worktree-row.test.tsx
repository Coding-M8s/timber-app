import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Marker, WorktreeRow, pickableReview } from "../src/mainview/components/WorktreeRow";
import { browserSampleRepositories } from "../src/mainview/engine/mock";
import { describeRowMarkers } from "../src/mainview/format";
import { describeRowSyncControls, syncMenuEntries } from "../src/mainview/sync-action-format";
import type { ReactElement } from "react";
import type { Worktree } from "../src/shared/model";
import type { PullRequestEntry } from "../src/shared/pull-requests";
import type { IssueEntry } from "../src/mainview/store/state";

const clean: Worktree = {
	id: "/work/app/.git\0verified\0/work/app-worktrees/feat-x",
	path: "/work/app-worktrees/feat-x",
	canonicalPath: "/work/app-worktrees/feat-x",
	branch: "feat/x",
	head: "1234567890abcdef1234567890abcdef12345678",
	primary: false,
	detached: false,
	locked: false,
	prunable: false,
	pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] },
	base: null,
	issue: null,
	sync: { kind: "tracking", upstream: "origin/feat/x", ahead: 0, behind: 0 },
	baseCounts: null,
};
const busy: Worktree = {
	...clean,
	locked: true,
	changes: { kind: "known", modified: ["a.ts", "b.ts", "c.ts"], untracked: ["new.ts"] },
	base: null,
	issue: null,
	sync: { kind: "tracking", upstream: "origin/feat/x", ahead: 2, behind: 14 },
};

const render = (worktree: Worktree, selected = false) => renderToStaticMarkup(<WorktreeRow worktree={worktree} selected={selected} onSelect={() => {}} />);

/** Every marker in the markup: its class, tooltip, and text, with any drawing left out. The progress mark is not a marker. */
function markersIn(markup: string): { className: string; title: string; text: string }[] {
	return [...markup.matchAll(/<span class="([^"]*)" title="([^"]*)" aria-hidden="true">(.*?)<\/span>/g)]
		.map(match => ({ className: match[1]!, title: match[2]!, text: match[3]!.replace(/<svg.*?<\/svg>/g, "") }))
		.filter(marker => !marker.className.startsWith("row-progress"));
}

/** The text the row's `aria-describedby` points at, or null when it has none. */
function descriptionOf(markup: string): string | null {
	const id = /<button[^>]* aria-describedby="([^"]+)"/.exec(markup)?.[1];
	if (id === undefined) return null;
	return new RegExp(`<span id="${id}" class="row-description" hidden="">([^<]*)</span>`).exec(markup)?.[1] ?? null;
}

/** What is left for the accessible name: the row's text without hidden parts. */
function nameOf(markup: string): string {
	return markup
		.replace(/<span [^>]*aria-hidden="true">.*?<\/span>/g, "")
		.replace(/<span [^>]*hidden="">.*?<\/span>/g, "")
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

describe("WorktreeRow", () => {
	test("a tagged row is washed in its tag's color, and says its tag in its tooltip and description, never by color alone", () => {
		const markup = renderToStaticMarkup(<WorktreeRow worktree={clean} selected={false} onSelect={() => {}} tag={{ id: "review", name: "Review", color: 2 }} />);
		expect(markup).toStartWith('<div class="row-item" data-worktree-path="/work/app-worktrees/feat-x" data-tag="review" style="--tag:var(--tag-2)">');
		expect(markup).toContain('title="/work/app-worktrees/feat-x. Tag: Review"');
		expect(descriptionOf(markup)).toBe("Tag: Review.");
		// The color is no marker: nothing on the row reads as a status.
		expect(markersIn(markup)).toEqual([]);
	});

	test("a clean worktree that is level with its upstream shows its name and kind, and nothing else", () => {
		const markup = render(clean);
		expect(markersIn(markup)).toEqual([]);
		// Only its tag is described: Work, as every worktree with no other tag is.
		expect(descriptionOf(markup)).toBe("Tag: Work.");
		expect(markup).not.toContain("row-flags");
		expect(nameOf(markup)).toBe("feat/x Worktree");
		expect(markup).toContain('title="/work/app-worktrees/feat-x. Tag: Work"');
	});

	test("the tooltip adds the saved base to the path, and nothing when Timber reported none", () => {
		expect(render({ ...clean, base: { kind: "assigned", ref: "refs/remotes/origin/main" } })).toContain('title="/work/app-worktrees/feat-x (Base origin/main). Tag: Work"');
		expect(render({ ...clean, base: { kind: "unassigned" } })).toContain('title="/work/app-worktrees/feat-x (No saved base). Tag: Work"');
		expect(render({ ...clean, base: null })).toContain('title="/work/app-worktrees/feat-x. Tag: Work"');
	});

	test("saved base metadata Timber cannot use is a marker on the row, and in what the row tells assistive technology", () => {
		const markup = render({ ...clean, base: { kind: "invalid", reason: "unreadable" } });
		expect(markup).toContain('title="/work/app-worktrees/feat-x (Base unknown). Tag: Work"');
		expect(markersIn(markup)).toEqual([
			{ className: "row-flag", title: "Timber found a saved base for this worktree but cannot use it: it could not be read. The base is not known, and the app does not guess one.", text: "base unknown" },
		]);
		expect(markup).toContain("does not guess one. Tag: Work.</span>");
	});

	test("every marker shows its short text and carries its sentence as a tooltip", () => {
		const markup = render(busy);
		expect(markersIn(markup)).toEqual([
			{ className: "sync behind", title: "14 commits to pull from origin/feat/x, as of the last fetch.", text: "14" },
			{ className: "sync ahead", title: "2 commits to push to origin/feat/x, as of the last fetch.", text: "2" },
			{ className: "row-flag", title: "Locked: Git will not prune, move, or remove this worktree until it is unlocked.", text: "locked" },
			{ className: "count modified", title: "3 files with uncommitted changes: modified, added, deleted, or renamed.", text: "3M" },
			{ className: "count untracked", title: "1 untracked file: new, and not added to Git.", text: "1U" },
		]);
	});

	test("assistive technology gets the name from the branch and every marker's sentence as the description", () => {
		const markup = render(busy);
		expect(nameOf(markup)).toBe("feat/x Worktree");
		// The kind is on the second line, beside the button, so the button names it itself.
		expect(markup).toContain('<button type="button" class="row" aria-current="false" aria-label="feat/x Worktree"');
		expect(descriptionOf(markup)).toBe([
			"14 commits to pull from origin/feat/x, as of the last fetch.",
			"2 commits to push to origin/feat/x, as of the last fetch.",
			"Locked: Git will not prune, move, or remove this worktree until it is unlocked.",
			"3 files with uncommitted changes: modified, added, deleted, or renamed.",
			"1 untracked file: new, and not added to Git.",
			"Tag: Work.",
		].join(" "));
	});

	test("the row's button holds its first line, with nothing interactive inside it, and the second line sits beside it", () => {
		const markup = render(busy, true);
		expect(markup).toStartWith('<div class="row-item selected" data-worktree-path="/work/app-worktrees/feat-x" data-tag="work" style="--tag:var(--tag-1)"><button type="button" class="row selected" aria-current="true" aria-label="feat/x Worktree"');
		const button = /<button type="button" class="row selected"[\s\S]*?<\/button>/.exec(markup)?.[0] ?? "";
		expect(button).toContain('class="row-name"');
		expect(button).toContain('class="sync behind"');
		expect(button).not.toContain("row-meta");
		// The second line has the row's tooltip too.
		expect(markup).toContain('</button><div class="row-line row-meta" title="/work/app-worktrees/feat-x. Tag: Work">');
		expect(markup.match(/<button/g)?.length).toBe(1);
		expect(markup).not.toMatch(/<a |<input|<select|tabindex|role=/);
	});

	test("commits to pull and to push differ by the arrow drawn, not by color alone", () => {
		const markup = render(busy);
		const down = "M4.5 1.5v7M1.5 5.5l3 3 3-3";
		const up = "M4.5 8.5v-7M1.5 4.5l3-3 3 3";
		expect(markup).toMatch(new RegExp(`class="sync behind"[^>]*><svg aria-hidden="true"[^>]*><path d="${down}"></path></svg>14<`));
		expect(markup).toMatch(new RegExp(`class="sync ahead"[^>]*><svg aria-hidden="true"[^>]*><path d="${up}"></path></svg>2<`));
	});

	test("sync states that are words are shown as words beside the branch", () => {
		const shown = (worktree: Worktree) => markersIn(render(worktree)).map(marker => `${marker.className}: ${marker.text}`);
		expect(shown({ ...clean, sync: { kind: "unpublished" } })).toEqual(["sync-note: local only"]);
		expect(shown({ ...clean, sync: { kind: "gone", upstream: "origin/feat/x" } })).toEqual(["sync-note: upstream gone"]);
		expect(shown({ ...clean, sync: null })).toEqual(["sync-note: sync unknown"]);
	});

	test("a branch whose upstream state is unknown says so in the row and in its description", () => {
		const markup = render({ ...clean, sync: null });
		expect(descriptionOf(markup)).toBe("Git could not say how this branch stands against its upstream. It may have commits to push or to pull. Tag: Work.");
	});

	test("a detached HEAD, a locked, and a prunable worktree are marked in words", () => {
		const markup = render({ ...clean, branch: null, detached: true, sync: null, locked: true, prunable: true });
		expect(markersIn(markup).map(marker => marker.text)).toEqual(["detached HEAD", "locked", "prunable"]);
		expect(nameOf(markup)).toBe("detached at 1234567 Worktree");
		expect(descriptionOf(markup)).toStartWith("No branch is checked out here. The folder is at commit 1234567. Locked:");
	});

	test("an unknown status is said, with Timber's reason, and no change count stands in for it", () => {
		const unread: Worktree = { ...clean, canonicalPath: null, changes: { kind: "unknown", reason: "Cannot inspect worktree; check directory access" } };
		const markup = render(unread);
		expect(markersIn(markup)).toEqual([{
			className: "row-flag",
			title: "Timber could not read this worktree, so it may hold changes. Timber says: Cannot inspect worktree; check directory access.",
			text: "status unknown",
		}]);
		expect(markup).not.toContain('class="count');

		const missing = render({ ...unread, pathExists: false, prunable: true, changes: { kind: "unknown", reason: "Worktree path is missing" } });
		expect(markersIn(missing).map(marker => marker.text)).toEqual(["folder missing"]);
		expect(descriptionOf(missing)).toBe("The folder is missing: /work/app-worktrees/feat-x. Its status is unknown. Tag: Work.");
	});

	test("every sample row draws exactly its markers, each with a tooltip, and describes them all", () => {
		for (const worktree of browserSampleRepositories.flatMap(repository => repository.worktrees)) {
			const markers = describeRowMarkers(worktree);
			const markup = render(worktree);
			expect(markersIn(markup).map(marker => marker.text)).toEqual(markers.map(marker => marker.text));
			expect(markersIn(markup).every(marker => marker.title.length > 0)).toBe(true);
			expect(descriptionOf(markup)).toBe([...markers.map(marker => marker.tooltip), "Tag: Work."].join(" "));
		}
	});
});

test("the row draws how far it is from its base as a quiet word flag on its second line, with the sentence as its tooltip", () => {
	const based: Worktree = { ...clean, base: { kind: "assigned", ref: "refs/remotes/origin/main" }, baseCounts: { kind: "counted", ahead: 4, behind: 1 } };
	const markup = renderToStaticMarkup(<WorktreeRow worktree={based} selected={false} onSelect={() => {}} />);
	const meta = markup.slice(markup.indexOf('class="row-line row-meta"'));
	expect(meta).toContain('<span class="row-flag base-counts" title="4 commits ahead of origin/main and 1 behind, as of the last fetch." aria-hidden="true">4 ahead, 1 behind base</span>');
	expect(markup).toContain("4 commits ahead of origin/main and 1 behind, as of the last fetch. Tag: Work.</span>");
});

describe("what leads the second line (issue 477)", () => {
	const github: Worktree = { ...clean, issue: { kind: "linked", tracker: "github", key: "230", url: "https://github.com/example/app/issues/230" } };
	const jira: Worktree = { ...clean, issue: { kind: "linked", tracker: "jira", key: "ENG-12", url: "https://example.atlassian.net/browse/ENG-12" } };
	const pull = (outcome: "found" | "none" | "failed" = "found"): PullRequestEntry => outcome === "found"
		? { path: clean.path, branch: "feat/x", outcome, pullRequest: { number: 241, url: "https://github.com/example/app/pull/241", title: "Make x", state: "open", baseBranch: "main", checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] }, review: "none", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: null } }
		: outcome === "none" ? { path: clean.path, branch: "feat/x", outcome } : { path: clean.path, branch: "feat/x", outcome, reason: "offline", diagnostic: "offline" };
	const open = () => {};
	const draw = (worktree: Worktree, entry: PullRequestEntry | null = null, issue?: IssueEntry) =>
		renderToStaticMarkup(<WorktreeRow worktree={worktree} selected={false} onSelect={() => {}} pullRequest={entry} onOpenLink={open} issue={issue} />);
	/** The row's second line as text. */
	const lineOf = (markup: string) => (/<div class="row-line row-meta"[\s\S]*$/.exec(markup)?.[0] ?? "").replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
	const leadOf = (markup: string) => /<(?:span|button) [^>]*class="row-sub[^"]*"[^>]*>(.*?)<\/(?:span|button)>/.exec(markup)?.[0] ?? "";

	test("an issue with no pull request leads it as a button that opens it, by number or key", () => {
		expect(leadOf(draw(github))).toBe('<button type="button" class="row-sub row-issue-link row-lead-link" aria-label="Open GitHub issue #230 in the browser" title="Open GitHub issue #230 in the browser.">Issue #230<svg aria-hidden="true" width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 1.5h4v4M6.5 1.5 1.5 6.5"></path></svg></button>');
		expect(lineOf(draw(jira))).toBe("Issue ENG-12");
		expect(draw(jira)).toContain('aria-label="Open Jira issue ENG-12 in the browser"');
	});

	test("an issue the tracker could not be asked about still leads, as the saved link can be used", () => {
		const offline: IssueEntry = { tracker: "jira", key: "ENG-12", lookup: { ok: true, outcome: "failed", reason: "offline", diagnostic: "Jira could not be reached." } };
		expect(lineOf(draw(jira, null, offline))).toBe("Issue ENG-12");
		// The tooltip keeps the issue as before.
		expect(draw(jira, null, offline)).toContain("(ENG-12, offline)");
	});

	test("a pull request wins over the issue, which stays in the tooltip", () => {
		const markup = draw(github, pull());
		expect(lineOf(markup)).toBe("PR #241");
		expect(markup).not.toContain("row-issue-link");
		expect(markup).toContain("(#230)");
	});

	test("a pull request that is not there or could not be read leaves the issue to lead", () => {
		expect(lineOf(draw(github, pull("none")))).toBe("Issue #230");
		expect(lineOf(draw(github, pull("failed")))).toBe("Issue #230");
	});

	test("a row with neither, or with an issue link that cannot be used, reads Worktree as before", () => {
		expect(lineOf(draw(clean))).toBe("Worktree");
		expect(lineOf(draw({ ...clean, issue: { kind: "none" } }))).toBe("Worktree");
		const unusable = draw({ ...clean, issue: { kind: "invalid", reason: "malformed" } });
		expect(leadOf(unusable)).toBe('<span class="row-sub">Worktree</span>');
		expect(unusable).toContain("(Issue unknown)");
	});

	test("the primary checkout reads Primary checkout, with or without an issue", () => {
		const primary: Worktree = { ...github, primary: true };
		expect(leadOf(draw(primary))).toBe('<span class="row-sub">Primary checkout</span>');
		expect(leadOf(draw(primary, pull()))).toBe('<span class="row-sub">Primary checkout</span>');
	});

	test("the row's accessible name keeps the kind of checkout", () => {
		expect(draw(github, pull())).toContain('aria-label="feat/x Worktree"');
		expect(draw(github)).toContain('aria-label="feat/x Worktree"');
	});

	test("without a way to open links, the words show plain", () => {
		const markup = renderToStaticMarkup(<WorktreeRow worktree={github} selected={false} onSelect={() => {}} />);
		expect(leadOf(markup)).toBe('<span class="row-sub">Issue #230</span>');
		expect(markup.match(/<button/g)?.length).toBe(1);
	});
});

describe("a snoozed row (issue 533)", () => {
	const snoozed = renderToStaticMarkup(<WorktreeRow worktree={busy} selected={false} onSelect={() => {}} snooze={{ snoozed: true, note: null }} />);

	test("says only its name and snoozed, with a moon, and is described as Snoozed.", () => {
		expect(snoozed).toContain("row-item snoozed");
		expect(snoozed).toContain("<span class=\"row-sub row-snoozed\"><svg");
		expect(snoozed).toContain("</svg>snoozed</span>");
		expect(snoozed).toContain(">Snoozed.</span>");
		expect(markersIn(snoozed)).toEqual([]);
	});

	test("shows a new review round's chip after snoozed, as an awake row draws it, says it too, and nothing else (issue 1488)", () => {
		const reviewed: Worktree = { ...busy, review: { round: 3, by: "alice" }, newReview: { round: 3, by: "alice" } };
		const draw = (asleep: boolean) => renderToStaticMarkup(<WorktreeRow worktree={reviewed} selected={false} onSelect={() => {}} onShowReview={() => {}} snooze={{ snoozed: asleep, note: null }} />);
		const chipOf = (markup: string) => /<span class="row-review-pick">.*?<\/span><\/span>/.exec(markup)![0];
		const markup = draw(true);
		expect(chipOf(markup)).toBe(chipOf(draw(false)));
		expect(markup).toContain(`</svg>snoozed</span>${chipOf(markup)}</div>`);
		expect(descriptionOf(markup)).toBe("Snoozed. New review round 3 by alice.");
		// Without the chip and its sentence, the row is the one with no new review.
		const plain = renderToStaticMarkup(<WorktreeRow worktree={busy} selected={false} onSelect={() => {}} onShowReview={() => {}} snooze={{ snoozed: true, note: null }} />);
		expect(markup.replace(chipOf(markup), "").replace(" New review round 3 by alice.", "")).toBe(plain);
	});

	test("an awake row with a Snooze entry looks as it did", () => {
		expect(renderToStaticMarkup(<WorktreeRow worktree={busy} selected={false} onSelect={() => {}} snooze={{ snoozed: false, note: null }} />)).toBe(render(busy));
	});
});

describe("a new review round on the row (issue 731)", () => {
	const reviewed: Worktree = { ...clean, review: { round: 3, by: "alice" }, newReview: { round: 3, by: "alice" } };

	test("is an outlined chip with a magnifier and the round, right after what the worktree is for, with its sentence as tooltip", () => {
		const markup = render(reviewed);
		const chip = /<span class="row-new-review" title="([^"]*)" aria-hidden="true">(<svg.*?<\/svg>)(.*?)<\/span>/.exec(markup);
		expect(chip?.[1]).toBe("New review round 3 by alice.");
		expect(chip?.[2]).toContain("<circle");
		expect(chip?.[3]).toBe("review 3");
		// After the lead, before anything else on the second line, and not a button.
		const line = /<div class="row-line row-meta"[^>]*>(.*)<\/div>/.exec(markup)![1]!;
		expect(line.indexOf("row-new-review")).toBeGreaterThan(line.indexOf("Worktree"));
		expect(markup).not.toMatch(/<button[^>]*row-new-review/);
	});

	test("says its sentence to assistive technology with the row, and is left out once seen", () => {
		expect(descriptionOf(render(reviewed))).toContain("New review round 3 by alice.");
		expect(describeRowMarkers({ ...reviewed, newReview: { round: 2, by: null } }).find(marker => marker.kind === "new-review")).toEqual({
			kind: "new-review", place: "review", text: "review 2", tooltip: "New review round 2.",
		});
		const { newReview: _seen, ...rest } = reviewed;
		const seen = render(rest);
		expect(seen).not.toContain("row-new-review");
		expect(descriptionOf(seen) ?? "").not.toContain("review");
	});
});

describe("a click on the new review round's chip (issue 745)", () => {
	const reviewed: Worktree = { ...clean, review: { round: 3, by: "alice" }, newReview: { round: 3, by: "alice" } };
	const chip = describeRowMarkers(reviewed).find(marker => marker.kind === "new-review")!;
	const withClick = renderToStaticMarkup(<WorktreeRow worktree={reviewed} selected={false} onSelect={() => {}} onShowReview={() => {}} />);

	test("wraps the chip as it was drawn, with no focus, role, or button of its own, and leaves the tooltip and description alone", () => {
		const plain = render(reviewed);
		const drawn = /<span class="row-new-review".*?<\/span>/.exec(plain)![0];
		expect(withClick).toContain(`<span class="row-review-pick">${drawn}</span>`);
		expect(drawn).not.toMatch(/tabindex|role=/);
		expect(withClick).not.toMatch(/<button[^>]*row-new-review/);
		expect(descriptionOf(withClick)).toBe(descriptionOf(plain));
		// Without a way to show the review, nothing wraps it, and a click on it selects the row as before.
		expect(plain).not.toContain("row-review-pick");
	});

	test("shows the review and keeps the click from the rest of the line, which would select the row", () => {
		const heard: string[] = [];
		const [picked] = pickableReview([<Marker key="new-review" marker={chip} />], () => heard.push("review")) as ReactElement<{ onClick: (event: unknown) => void }>[];
		picked!.props.onClick({ stopPropagation: () => heard.push("stopped") });
		expect(heard).toEqual(["stopped", "review"]);
	});

	test("without a way to show the review, the chips are left as they are", () => {
		const chips = [<Marker key="new-review" marker={chip} />];
		expect(pickableReview(chips, undefined)).toBe(chips);
	});
});

test("the row draws files in conflict as a red merge conflicts flag on its second line, before detached HEAD, and says it in its description (issue 839)", () => {
	const rebasing: Worktree = { ...clean, branch: null, detached: true, head: "4f9c2ab81d3e56f7a0b1c2d3e4f5a6b7c8d9e0f1", sync: null, changes: { kind: "known", modified: ["a.txt"], untracked: [] }, conflicts: { files: 1, operation: "rebase" } };
	const sentence = "A rebase stopped on conflicts in 1 file. Resolve it in Changes, then go on with git rebase --continue, or undo the rebase with git rebase --abort.";
	const markup = renderToStaticMarkup(<WorktreeRow worktree={rebasing} selected={false} onSelect={() => {}} />);
	const meta = markup.slice(markup.indexOf('class="row-line row-meta"'));
	const flag = `<span class="row-flag failing" title="${sentence}" aria-hidden="true">merge conflicts</span>`;
	expect(meta).toContain(flag);
	expect(meta.indexOf(flag)).toBeLessThan(meta.indexOf(">detached HEAD<"));
	expect(markup).toContain(`${sentence} No branch is checked out here.`);
	expect(render(clean)).not.toContain("merge conflicts");
});

test("a worktree mid-rebase is named by its branch and flagged rebasing, and offers what a detached one does (issue 1544)", () => {
	const detached: Worktree = { ...clean, branch: null, detached: true, head: "4f9c2ab81d3e56f7a0b1c2d3e4f5a6b7c8d9e0f1", sync: null };
	const rebasing: Worktree = { ...detached, rebasing: "feat/x" };
	const markup = render(rebasing);
	expect(markup).toContain("feat/x");
	expect(markup).not.toContain("detached");
	expect(markersIn(markup).map(marker => marker.text)).toEqual(["rebasing"]);
	expect(describeRowSyncControls(rebasing)).toEqual(describeRowSyncControls(detached));
	expect(syncMenuEntries(rebasing)).toEqual(syncMenuEntries(detached));
});
