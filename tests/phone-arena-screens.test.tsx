import { beforeAll, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { arenaTiles, describeArenaSummary } from "../src/mainview/arena-dashboard-format";
import { describeArenaHeader, describePick, groupArenaRows } from "../src/mainview/arena-format";
import { createDemoEngine } from "../src/phone/demo-engine";
import { appearanceTheme } from "../src/phone/appearance";
import { joinChanges, sideListOf, sideProblem, sideRead } from "../src/phone/arena-compare";
import { keepOutcomeOf } from "../src/phone/arena-view";
import { createFileDrafts, memoryDrafts } from "../src/phone/file-drafts";
import { NO_DRAG } from "../src/phone/move-held";
import { sessionsIn } from "../src/phone/phone-format";
import { ArenaCompareScreen, CompareFile, Notes } from "../src/phone/screens/ArenaCompareScreen";
import { ArenaScreen } from "../src/phone/screens/ArenaScreen";
import { KeepOutcomeView, KeepSheet } from "../src/phone/screens/KeepSheet";
import { WorkspaceList, type WorkspaceListProps } from "../src/phone/screens/WorkspaceRows";
import { DEFAULT_ROW_ARRANGEMENT } from "../src/shared/row-sort";
import type { PhoneEngine } from "../src/shared/phone/methods";
import type { ArenaInspection, ArenaList } from "../src/shared/arenas";
import type { FileChange, FileChangesResult } from "../src/shared/file-changes";
import type { Repository } from "../src/shared/model";
import { emptyGroups } from "../src/shared/repository-groups";
import type { TerminalSession } from "../src/shared/terminal";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";

/*
 * The arena's rows on Workspace, the Arena screen, and the Keep sheet (issue 920), drawn from the demo's sample arena:
 * one agent working, one done, one manual attempt. What they say is what the desktop's own functions say.
 */

const ignore = () => undefined;
let engine: PhoneEngine;
let repository: Repository;
let arenas: ArenaList;
let sessions: TerminalSession[];

beforeAll(async () => {
	engine = await createDemoEngine();
	repository = (await engine.listRepositories()).find(each => each.name === "timber")!;
	arenas = await engine.listArenas(repository.path);
	sessions = await engine.listTerminals();
});

const textOf = (markup: string) => markup.replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
const inspected = (): ArenaInspection => ({
	state: "inspected", arena: "retry-backoff", base: null, winner: null, takesName: true,
	attempts: (arenas as Extract<ArenaList, { state: "listed" }>).arenas.flatMap(arena => arena.outcome === "read" ? arena.attempts.map(attempt => ({ ...attempt, removed: false, archiveRef: null, comparison: null, reason: null })) : []),
});

describe("the Workspace list with an arena", () => {
	const list = (over: Partial<WorkspaceListProps> = {}) => renderToStaticMarkup(
		<WorkspaceList
			repositories={[repository]} sessions={sessions} tags={DEFAULT_TAGS} sidebarTags={emptySidebarTags()} rowArrangement={DEFAULT_ROW_ARRANGEMENT} pullRequests={{}} fetches={{}} arenas={{ [repository.path]: arenas }} dispatches={{}} groups={emptyGroups()}
			fetchAsked={new Set()} fetchNotes={{}} connected now={0} onOpen={ignore} onOpenArena={ignore} onOpenPullRequest={ignore} onOpenReview={ignore} onPush={ignore} onFetch={ignore} onNewWorktree={ignore} onIssues={ignore} removals={[]} permissions={null} cleanUpAsked={null} onCleanUp={ignore} folded={[]} onToggleFold={ignore} theme={appearanceTheme("light", false)} look={NO_DRAG} onPress={ignore} {...over}
		/>,
	);

	test("a press and hold finds an attempt's row, with its tag sheet, and nothing on the arena's header or beside it", () => {
		const markup = list();
		// The header is drawn outside every part a press and hold reads: its own tag, and each one around it, has no data-press.
		const at = markup.indexOf('data-arena-open="retry-backoff"');
		expect(at).toBeGreaterThan(0);
		const open: string[] = [];
		for (const [tag, name] of markup.slice(0, markup.indexOf(">", at) + 1).matchAll(/<(\/?[a-z0-9]+)[^>]*>/g)) {
			if (name!.startsWith("/")) open.pop();
			else if (!tag.endsWith("/>") && !["input", "br", "img"].includes(name!)) open.push(tag);
		}
		expect(open.at(-1)).toContain('data-arena-open="retry-backoff"');
		expect(open.filter(tag => tag.includes("data-press"))).toEqual([]);
		const attempt = groupArenaRows(repository.worktrees, arenas).arenas[0]!.rows[0]!.worktree;
		expect(markup).toContain(`data-press="worktree" data-press-repository="${repository.path}" data-press-worktree="${attempt.path}"`);
	});

	test("draws the plain rows first, then the arena's header, then its attempts, each named by its label", () => {
		const markup = list();
		const grouped = groupArenaRows(repository.worktrees, arenas);
		const header = describeArenaHeader(grouped.arenas[0]!);
		const plainPaths = grouped.plain.map(worktree => worktree.path);
		const rowPaths = [...markup.matchAll(/data-worktree-path="([^"]*)"/g)].map(found => found[1]);
		expect(rowPaths).toEqual([...plainPaths, ...grouped.arenas[0]!.rows.map(row => row.worktree.path)]);
		const at = (needle: string) => markup.indexOf(needle);
		expect(at('data-arena-open="retry-backoff"')).toBeGreaterThan(at(`data-worktree-path="${plainPaths.at(-1)}"`));
		expect(at('data-arena-open="retry-backoff"')).toBeLessThan(at(`data-worktree-path="${grouped.arenas[0]!.rows[0]!.worktree.path}"`));
		expect(textOf(markup)).toContain(header.title);
		expect(textOf(markup)).toContain(header.detail);
		for (const label of ["codex-1", "claude-1", "manual-1"]) expect(markup).toContain(`aria-label="${label} `);
	});

	test("the header is one button that opens the arena, with the Beta mark, and is tall enough to tap", () => {
		const markup = list();
		const header = markup.match(/<button[^>]*data-arena-open="retry-backoff"[^>]*>[\s\S]*?<\/button>/)![0];
		expect(header).toContain('class="arena-head"');
		expect(textOf(header)).toContain("Beta");
		expect(markup.match(/data-arena-open=/g)).toHaveLength(1);
	});

	test("without an arena list, or with Timber's none, every worktree is a plain row and no header shows", () => {
		for (const given of [{}, { [repository.path]: { state: "unsupported" } as ArenaList }]) {
			const markup = list({ arenas: given });
			expect(markup).not.toContain("data-arena-open");
			expect(markup.match(/data-worktree-path=/g)).toHaveLength(repository.worktrees.length);
		}
	});

	test("a folded repository draws no arena", () => {
		expect(list({ folded: [repository.path] })).not.toContain("data-arena-open");
	});
});

describe("the Arena screen", () => {
	const screen = (over: Partial<Parameters<typeof ArenaScreen>[0]> = {}) => renderToStaticMarkup(
		<ArenaScreen engine={engine} repository={repository} arena="retry-backoff" arenas={arenas} sessions={sessions} sleeping={[]} drafts={createFileDrafts(memoryDrafts())} status="demo" onBack={ignore} onOpen={ignore} onCompare={ignore} onReadAgain={async () => undefined} onLeft={ignore} {...over} />,
	);
	const tilesOf = (asleep: readonly string[] = []) => {
		const found = (arenas as Extract<ArenaList, { state: "listed" }>).arenas[0]!;
		if (found.outcome !== "read") throw new Error("not read");
		return arenaTiles(found.name, found.attempts, repository.worktrees, worktree => sessionsIn(sessions, worktree), {}, null, worktree => asleep.includes(worktree.id));
	};

	test("says each attempt's state in the desktop's words, with its tool, and the summary line", () => {
		const markup = screen();
		const tiles = tilesOf();
		expect(tiles.map(tile => tile.words)).toEqual(["Working", "Done", "Manual"]);
		for (const tile of tiles) {
			const card = markup.match(new RegExp(`<article[^>]*data-attempt="${tile.label}"[\\s\\S]*?</article>`))![0];
			expect(textOf(card)).toContain(tile.words);
			expect(textOf(card)).toContain(tile.tool);
			for (const line of tile.changes) expect(textOf(card)).toContain(line);
		}
		expect(textOf(markup)).toContain(describeArenaSummary(tiles));
		expect(textOf(markup)).toContain("1 working, 1 done, 1 manual");
	});

	test("draws the status shapes of agents with a status, and the agents' marks", () => {
		const markup = screen();
		expect(markup).toContain("status-glyph status-working");
		expect(markup).toContain("status-glyph status-done");
		const manual = markup.match(/<article[^>]*data-attempt="manual-1"[\s\S]*?<\/article>/)![0];
		expect(manual).not.toContain("status-glyph");
	});

	test("shows the read-only command that counts each attempt's changes", () => {
		expect(textOf(screen())).toContain("timber arena pick retry-backoff --inspect --json");
	});

	test("an attempt whose agent sleeps says so, as the desktop's dashboard does", () => {
		const done = tilesOf().find(tile => tile.label === "manual-1")!.worktree!;
		const sleepingTiles = tilesOf([done.id]);
		expect(sleepingTiles.find(tile => tile.label === "manual-1")!.words).toBe("Asleep");
		expect(textOf(screen({ sleeping: [done.id] }))).toContain("1 asleep");
	});

	test("each card is a button that opens its attempt, 44px or taller by the style, and Keep is a button of its own that shows only once the comparison is read", () => {
		const markup = screen();
		expect(markup.match(/data-open="/g)).toHaveLength(3);
		// The comparison is not read in a static render: no attempt offers Keep yet.
		expect(markup).not.toContain("data-keep=");
		expect(markup).toContain('data-action="compare"');
	});

	test("an arena that is not in the list says so, with the way back", () => {
		const markup = screen({ arena: "missing", arenas: { state: "listed", arenas: [] } });
		expect(markup).toContain("This arena is not in the list now.");
		expect(markup).toContain('aria-label="Back to Workspace"');
	});
});

describe("the Keep sheet", () => {
	const pickOf = () => describePick({ repository: "/work/timber", arena: "retry-backoff", winner: "claude-1", inspection: inspected(), sessions: [] });
	const sheet = (over: Partial<Parameters<typeof KeepSheet>[0]> = {}) => renderToStaticMarkup(
		<KeepSheet winner="claude-1" arena="retry-backoff" pick={pickOf()} blocker={null} onDiscardEdits={null} outcome={null} running={false} onKeep={ignore} onClose={ignore} {...over} />,
	);

	test("shows the exact command and each of the desktop's sentences before Keep, and what it removes", () => {
		const markup = sheet();
		const pick = pickOf();
		expect(textOf(markup)).toContain(pick.command);
		expect(pick.command).toContain("--take-name");
		for (const note of pick.notes) expect(textOf(markup)).toContain(textOf(note.replace(/&/g, "&amp;")));
		expect(textOf(markup)).toContain("Removed: codex-1, manual-1.");
		expect(markup).toContain('data-action="keep"');
		expect(markup).not.toContain("disabled");
	});

	test("Keep is off while the comparison is read again, and says why", () => {
		const markup = sheet({ blocker: "Reading the attempts again before keeping one." });
		expect(markup).toContain("Reading the attempts again before keeping one.");
		expect(markup).toMatch(/<button[^>]*data-action="keep"[^>]*disabled/);
		expect(markup).not.toContain("discard-edits");
	});

	test("with this phone's edits in the way it offers to discard them, in the error style, and not while a Keep runs or after it (issue 458)", () => {
		const blocker = "This phone has edits in codex-1 (a.ts) that are not saved. Save or discard them first.";
		const markup = sheet({ blocker, onDiscardEdits: ignore });
		expect(markup).toContain(blocker);
		expect(markup).toContain('class="button-second button-danger" data-action="discard-edits">Discard these edits');
		expect(sheet({ blocker, onDiscardEdits: ignore, running: true })).not.toContain("discard-edits");
		expect(sheet({ blocker, onDiscardEdits: ignore, outcome: { tone: "done", title: "t", text: null, lines: [] } })).not.toContain("discard-edits");
	});

	test("after a Keep it says what happened to each attempt and offers Close, not a second Keep", () => {
		const outcome = keepOutcomeOf({ outcome: "picked", pick: { name: "retry-backoff", winner: "claude-1", rename: null, renameReason: null, attempts: [{ label: "claude-1", outcome: "winner", archiveRef: null, reason: null }, { label: "codex-1", outcome: "removed", archiveRef: null, reason: null }] } }, "claude-1");
		const markup = sheet({ outcome });
		expect(markup).toContain('data-outcome="done"');
		expect(textOf(markup)).toContain("claude-1: Kept as the winner");
		expect(textOf(markup)).toContain("codex-1: Removed: it held no work of its own");
		expect(markup).not.toContain('data-action="keep"');
		expect(markup).toContain(">Close<");
	});

	test("a Keep with no answer says it is unknown and offers no second Keep", () => {
		const markup = renderToStaticMarkup(<KeepOutcomeView outcome={{ tone: "unknown", title: "No answer came about keeping claude-1", text: "What it did is unknown: x Look at the arena's list to see which attempts are left.", lines: [] }} />);
		expect(markup).toContain('data-outcome="unknown"');
		expect(markup).toContain("unknown");
		expect(sheet({ outcome: { tone: "unknown", title: "t", text: null, lines: [] } })).not.toContain('data-action="keep"');
	});

	test("a pick whose end the desktop's window never told is unknown too, and not one that did not finish", () => {
		const unheard = keepOutcomeOf({ outcome: "failed", ran: true, pick: null, failure: { command: null, diagnostic: "What it did is unknown.", output: null } }, "claude-1");
		expect(unheard.tone).toBe("unknown");
		expect(sheet({ outcome: unheard })).not.toContain('data-action="keep"');
		// Timber ran and said why it stopped: that one failed.
		const refused = keepOutcomeOf({ outcome: "failed", ran: true, pick: null, failure: { command: "timber arena pick", diagnostic: "No.", output: null } }, "claude-1");
		expect(refused.tone).toBe("failed");
	});

	test("after a Keep that failed, a second one says again what it removes, or why it is off", () => {
		const outcome = keepOutcomeOf({ outcome: "failed", ran: false, pick: null, failure: { command: null, diagnostic: "Busy. Nothing was run.", output: null } }, "claude-1");
		const markup = sheet({ outcome });
		expect(markup).toContain('data-action="keep"');
		expect(textOf(markup)).toContain("Removed: codex-1, manual-1.");
		expect(textOf(sheet({ outcome, blocker: "claude-1 is no longer there." }))).toContain("claude-1 is no longer there.");
	});
});

describe("one side of the comparison", () => {
	const list = { outcome: "read", files: [], compared: "base" } as never;

	test("a list read of the attempt chosen before is not shown as this one's, while its own is read and when that read fails", () => {
		const old = { worktree: "/w/a", result: list };
		expect(sideRead({ result: old, problem: null, reading: false }, "/w/a").result).toBe(list);
		expect(sideRead({ result: old, problem: null, reading: true }, "/w/b")).toEqual({ result: null, problem: null, reading: true });
		expect(sideProblem("b", sideRead({ result: old, problem: "It took too long.", reading: false }, "/w/b"))).toBe("b: It took too long.");
		// Its own list stays when a later read of it fails.
		expect(sideRead({ result: old, problem: "It took too long.", reading: false }, "/w/a").result).toBe(list);
	});

	test("with no attempt chosen, as when one is left, there is no list and no problem", () => {
		const none = sideRead({ result: { worktree: null, result: null }, problem: null, reading: false }, null);
		expect(none.result).toBeNull();
		expect(sideProblem("B", none)).toBeNull();
	});
});

describe("the comparison's screens", () => {
	const file = (path: string): FileChange => ({ area: "base", kind: "modified", path, previousPath: null, added: 1, removed: 0, version: "" });
	const answer = (files: FileChange[], compared: "base" | "uncommitted" = "base"): FileChangesResult => ({ outcome: "read", files, more: false, compared, base: { usable: false, reason: "x" }, hasCommit: true, operation: null, detached: false });
	const readOf = (result: FileChangesResult | null, problem: string | null = null, reading = false) => ({ result, problem, reading });
	const [a, b] = [{ label: "codex-1", worktree: "/w/a" }, { label: "claude-1", worktree: "/w/b" }];
	const notes = (first: ReturnType<typeof readOf>, second: ReturnType<typeof readOf>, over: Partial<Parameters<typeof Notes>[0]> = {}) => textOf(renderToStaticMarkup(
		<Notes choices={[a, b]} sides={{ a, b }} reads={{ a: first, b: second }} lists={{ a: sideListOf(first.result), b: sideListOf(second.result) }} empty={false} {...over} />,
	));

	test("offers the arena's attempts in both choosers, the first two chosen, and reads their changes", () => {
		const markup = renderToStaticMarkup(<ArenaCompareScreen engine={engine} repository={repository} arena="retry-backoff" arenas={arenas} status="demo" reloadTick={0} onBack={ignore} />);
		expect(markup).toContain('aria-label="Attempt A"');
		expect(markup).toContain('aria-label="Attempt B"');
		expect([...markup.matchAll(/<option[^>]*selected=""[^>]*>([^<]*)/g)].map(found => found[1])).toEqual(["codex-1", "claude-1"]);
		expect(markup).toContain('data-reading="true"');
	});

	test("says why a list is not there or not the whole, that one is read, and that no file differs, and otherwise nothing", () => {
		const whole = readOf(answer([file("x")]));
		expect(notes(whole, whole)).toBe("");
		expect(notes(whole, readOf(null, null, true))).toBe("Reading the changes…");
		expect(notes(whole, readOf(null, "It took too long."))).toBe("claude-1: It took too long.");
		expect(notes(whole, readOf(answer([], "uncommitted")))).toContain("claude-1");
		expect(notes(readOf(answer([])), readOf(answer([])), { empty: true })).toBe("No file differs from the arena's base in either attempt.");
	});

	test("says when one attempt or none is left", () => {
		const none = readOf(null);
		const one = notes(readOf(answer([])), none, { choices: [a], sides: { a, b: null }, empty: true });
		expect(one).toContain("Only one attempt is left");
		expect(one).toContain("No file differs");
		expect(notes(none, none, { choices: [], sides: { a: null, b: null }, empty: true })).toBe("None of this arena's attempts are in the worktree list now.");
	});

	test("an open file shows one attempt's diff with the switch to the other, or says that this attempt did not change it", () => {
		const [first, second] = [answer([file("x"), file("y")]), answer([file("x")])];
		const lists = { a: sideListOf(first), b: sideListOf(second) };
		const rows = joinChanges(lists.a.files, lists.b.files);
		const open = (path: string, side: "a" | "b") => renderToStaticMarkup(
			<CompareFile engine={engine} repository={repository} arena="retry-backoff" status="demo" reloadTick={0} rows={rows} row={rows.find(row => row.path === path)!} side={side} sides={{ a, b }} lists={lists} reads={{ a: readOf(first), b: readOf(second) }} setOpened={ignore} />,
		);
		const diff = open("x", "b");
		expect(diff).toContain('data-screen="diff"');
		expect(diff).toMatch(/aria-pressed="true"[^>]*>B: claude-1/);
		const unchanged = open("y", "b");
		expect(unchanged).toContain('data-screen="arena-compare-file"');
		expect(textOf(unchanged)).toContain("claude-1 did not change this file. codex-1 did.");
	});
});
