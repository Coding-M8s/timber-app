import { describe, expect, test } from "bun:test";
import type { PersonalChop } from "../src/shared/chops";
import { chopAfterSave, chopRuns, chopTextMark, runningChopSession, sessionChopOf, withChopState } from "../src/shared/session-chop";
import { withRecordChange } from "../src/shared/session-status";
import type { SessionChop, TerminalSession } from "../src/shared/terminal";

/** Which chop a session runs (issue 1455), without an engine. How the main process hears a command end is in terminals.test.ts. */

const REPO = "/work/app";
const mine = (name: string, more: Partial<PersonalChop> = {}): PersonalChop => ({ name, kind: "command", text: "bun run dev", description: "", agent: null, repository: null, sound: null, ...more });
const session = (chop: SessionChop | undefined, more: Partial<TerminalSession> = {}): TerminalSession => ({
	id: "s1", kind: "terminal", name: "Dev", repository: REPO, worktree: "w1", path: `${REPO}-a`, shell: "/bin/sh", command: "sh", state: { kind: "running" }, status: null, children: [], ...(chop === undefined ? {} : { chop }), ...more,
});
const running = (chop: PersonalChop, more: Partial<TerminalSession> = {}) => session({ ...sessionChopOf(chop), state: "running" }, more);
const says = (state: "working" | "blocked" | "done") => ({ kind: "agent" as const, status: { state, kind: null, message: null, url: null, title: null, progress: null, app: null } as unknown as TerminalSession["status"] });

describe("whether a session's chop runs", () => {
	test("a command does while its session says so, and not once the session ended", () => {
		const dev = mine("Dev");
		expect(chopRuns(running(dev))).toBe(true);
		expect(chopRuns(session(sessionChopOf(dev)))).toBe(false);
		expect(chopRuns(session(undefined))).toBe(false);
		expect(chopRuns(running(dev, { state: { kind: "exited", exitCode: 0, signal: null } as TerminalSession["state"] }))).toBe(false);
	});

	test("a prompt does while the agent works on it: not before, not while it asks, and not in a later turn", () => {
		const ask = mine("Ask", { kind: "prompt" });
		const turn = (before: TerminalSession, state: Parameters<typeof says>[0]) => withRecordChange(before, { ...before, ...says(state) }, 1);
		const sent = session({ ...sessionChopOf(ask), state: "sent" }, { ...says("done") });
		expect(chopRuns(sent)).toBe(false);
		// Done from the turn before is not the end of this one.
		expect(turn(sent, "done").chop?.state).toBe("sent");
		const working = turn(sent, "working");
		expect(chopRuns(working)).toBe(true);
		const asking = turn(working, "blocked");
		expect(chopRuns(asking)).toBe(false);
		expect(chopRuns(turn(asking, "working"))).toBe(true);
		const done = turn(working, "done");
		expect(done.chop).toEqual(sessionChopOf(ask));
		expect(chopRuns(turn(done, "working"))).toBe(false);
	});

	test("setting the state it has answers the same record", () => {
		const one = running(mine("Dev"));
		expect(withChopState(one, "running")).toBe(one);
		expect(withChopState(one, null).chop).toEqual(sessionChopOf(mine("Dev")));
		const none = session(undefined);
		expect(withChopState(none, "running")).toBe(none);
	});
});

describe("which chop it is", () => {
	const dev = mine("Dev");

	test("the one of its name, whatever the case, kind, and text, in its worktree only", () => {
		const open = [running(dev)];
		expect(runningChopSession(open, "w1", { ...dev, name: "dev" })?.id).toBe("s1");
		expect(runningChopSession(open, "w2", dev)).toBeNull();
		expect(runningChopSession(open, "w1", { ...dev, name: "Other" })).toBeNull();
		// Deleted and made again with its name, or hidden by another of its name.
		expect(runningChopSession(open, "w1", { ...dev, text: "bun test" })).toBeNull();
		expect(runningChopSession(open, "w1", { ...dev, kind: "prompt" })).toBeNull();
	});

	test("of several sessions, the one opened last that still runs it", () => {
		const open = [running(dev), running(dev, { id: "s2" }), session(sessionChopOf(dev), { id: "s3" })];
		expect(runningChopSession(open, "w1", dev)?.id).toBe("s2");
	});

	test("the mark tells texts apart", () => {
		const texts = ["", "a", "b", "ab", "ba", "bun run dev", "bun run dev ", "x".repeat(10_000), `${"x".repeat(9_999)}y`];
		expect(new Set(texts.map(chopTextMark)).size).toBe(texts.length);
		expect(chopTextMark("bun run dev")).toBe(chopTextMark("bun run dev"));
	});
});

describe("after the chops were saved", () => {
	const dev = mine("Dev");
	const open = running(dev);
	const after = (saved: PersonalChop[], before = [dev], of = open) => chopAfterSave(of, before, saved);

	test("it follows a rename and an edited text, and still runs", () => {
		expect(after([mine("Serve")])).toEqual({ ...sessionChopOf(mine("Serve")), state: "running" });
		expect(after([mine("Dev", { text: "bun run dev --hot" })])).toEqual({ ...sessionChopOf(mine("Dev", { text: "bun run dev --hot" })), state: "running" });
	});

	test("nothing changes for one deleted, one saved the same, or a chop that is not the person's", () => {
		expect(after([])).toBeUndefined();
		expect(after([mine("Dev"), mine("New")])).toBeUndefined();
		expect(after([mine("Serve")], [])).toBeUndefined();
		expect(chopAfterSave(session(undefined), [dev], [])).toBeUndefined();
	});

	test("another chop with the same text that was there before is not a rename of it", () => {
		const twin = mine("Twin");
		expect(after([twin], [dev, twin])).toBeUndefined();
	});

	test("a chop renamed to a deleted one's name is not that one", () => {
		const other = mine("Other", { text: "bun test" });
		expect(after([other], [dev, other])).toBeUndefined();
		const renamed = mine("Dev", { text: "bun test" });
		expect(runningChopSession([open], "w1", renamed)).toBeNull();
		// Also when one save did both.
		expect(after([renamed], [dev, other])).toBeUndefined();
	});

	test("one for another repository is not followed, and this repository's own is before one for every repository", () => {
		const elsewhere = mine("Dev", { repository: "/work/other" });
		expect(after([{ ...elsewhere, name: "Serve" }], [elsewhere])).toBeUndefined();
		const here = mine("Dev", { repository: REPO });
		expect(after([dev, { ...here, name: "Serve" }], [dev, here])?.name).toBe("Serve");
	});
});
