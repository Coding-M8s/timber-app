import { describe, expect, test } from "bun:test";
import { baseOf, diskStep, diskTextOf, draftAge, draftIsSaved, editProblem, editState, lineAsked, maySave, readIsNews, savingOn, startOfDraft } from "../src/phone/edit-session";
import type { PhoneEditor } from "../src/phone/file-editor";
import { followDisk, runSave } from "../src/phone/use-file-edit";
import { stampMoved } from "../src/phone/use-open-file";
import type { PhoneEngine } from "../src/shared/phone/methods";
import type { PhoneSaveResult } from "../src/shared/phone/file-saves";
import { DRAFT_KEEP_MS, type FileDraft, createFileDrafts, memoryDrafts, parseDraft } from "../src/phone/file-drafts";
import { textDigest } from "../src/shared/phone/file-saves";
import type { WorktreeFileResult } from "../src/shared/worktree-files";

const read = (text: string): WorktreeFileResult => ({ outcome: "read", path: "a.ts", content: { kind: "text", text, lines: 1 } });
const gone: WorktreeFileResult = { outcome: "missing", path: "a.ts", message: "none" };
const draftOf = (text: string, disk: string): FileDraft => ({ text, base: textDigest(disk), crlf: disk.includes("\r\n"), at: 1 });

describe("what a read of the file means while it is edited", () => {
	const base = baseOf("one\n");

	test("the same file, the edit already saved, a clean reload, a conflict, and a file that is gone", () => {
		expect(diskStep(base, "mine\n", read("one\n"))).toEqual({ kind: "same" });
		expect(diskStep(base, "mine\n", read("mine\n"))).toEqual({ kind: "saved", base: baseOf("mine\n") });
		expect(diskStep(base, "one\n", read("theirs\n"))).toEqual({ kind: "reload", start: { text: "theirs\n", base: baseOf("theirs\n") } });
		expect(diskStep(base, "mine\n", read("theirs\n"))).toEqual({ kind: "conflict", disk: "theirs\n" });
		expect(diskStep(base, "mine\n", gone)).toMatchObject({ kind: "lost" });
		expect(diskStep(base, "mine\n", { outcome: "read", path: "a.ts", content: { kind: "binary" } })).toMatchObject({ kind: "lost" });
	});

	test("a text with mixed line endings never takes the editor's place", () => {
		expect(diskStep(base, "one\n", read("a\r\nb\n"))).toMatchObject({ kind: "conflict" });
	});

	test("Windows line endings are edited as plain ones and put back", () => {
		const windowsBase = baseOf("a\r\nb\r\n");
		expect(windowsBase).toMatchObject({ text: "a\nb\n", crlf: true, digest: textDigest("a\r\nb\r\n") });
		expect(diskTextOf(windowsBase, "a\nc\n")).toBe("a\r\nc\r\n");
		expect(diskStep(windowsBase, "a\nc\n", read("a\r\nc\r\n"))).toMatchObject({ kind: "saved" });
	});
});

describe("a draft against the file as read on return", () => {
	test("is not offered when the file already holds it", () => {
		expect(draftIsSaved(draftOf("mine\n", "one\n"), read("mine\n"))).toBe(true);
		expect(draftIsSaved(draftOf("mine\n", "one\n"), read("one\n"))).toBe(false);
		expect(draftIsSaved(draftOf("mine\n", "one\n"), gone)).toBe(false);
	});

	test("starts from the file when it is unchanged, and otherwise keeps the digest it started from, so a save is refused", () => {
		expect(startOfDraft(draftOf("mine\n", "one\n"), read("one\n"))).toEqual({ text: "mine\n", base: baseOf("one\n") });
		const changed = startOfDraft(draftOf("mine\n", "one\n"), read("theirs\n"));
		expect(changed.base).toEqual({ digest: textDigest("one\n"), text: null, crlf: false });
		expect(diskStep(changed.base, changed.text, read("theirs\n"))).toMatchObject({ kind: "conflict" });
	});
});

describe("the drafts this phone keeps", () => {
	const place = { repository: "/r", worktree: "/w", path: "a.ts" };
	const draft = (at: number): FileDraft => ({ text: "mine", base: "d", crlf: false, at });

	test("one for each file, removed alone or all together", () => {
		const drafts = createFileDrafts(memoryDrafts());
		drafts.keep(place, draft(1));
		drafts.keep({ ...place, worktree: "/w2" }, { ...draft(1), text: "other" });
		expect(drafts.read(place)?.text).toBe("mine");
		drafts.remove(place);
		expect(drafts.read(place)).toBeNull();
		expect(drafts.read({ ...place, worktree: "/w2" })?.text).toBe("other");
		drafts.clear();
		expect(drafts.read({ ...place, worktree: "/w2" })).toBeNull();
	});

	test("an old one and one that cannot be read go when the page opens; a newer one stays", () => {
		const storage = memoryDrafts();
		const now = DRAFT_KEEP_MS * 3;
		const first = createFileDrafts(storage, () => now);
		first.keep(place, draft(now - DRAFT_KEEP_MS - 1));
		first.keep({ ...place, path: "b.ts" }, draft(now - DRAFT_KEEP_MS + 1));
		storage.set("broken", "{");
		const second = createFileDrafts(storage, () => now);
		expect(second.read(place)).toBeNull();
		expect(second.read({ ...place, path: "b.ts" })).not.toBeNull();
		expect(storage.names()).toHaveLength(1);
	});

	test("says which of a repository's worktrees have one, as kept at that moment", () => {
		const storage = memoryDrafts();
		const drafts = createFileDrafts(storage);
		expect(drafts.worktreesIn("/r")).toEqual([]);
		drafts.keep(place, draft(1));
		drafts.keep({ ...place, path: "b.ts" }, draft(1));
		drafts.keep({ ...place, worktree: "/w2" }, draft(1));
		drafts.keep({ ...place, repository: "/other", worktree: "/w3" }, draft(1));
		// Names that are not a draft's.
		for (const name of ["{", "[1]", '["/r"]', "null"]) storage.set(name, "x");
		expect(drafts.worktreesIn("/r")).toEqual(["/w", "/w2"]);
		// Another tab of this phone saved one: what is kept is asked each time.
		storage.remove(JSON.stringify(["/r", "/w2", "a.ts"]));
		expect(drafts.worktreesIn("/r")).toEqual(["/w"]);
	});

	test("the files of one worktree with a draft are told in order, and no other worktree's (issue 458)", () => {
		const storage = memoryDrafts();
		const drafts = createFileDrafts(storage);
		const { path: _path, ...worktree } = place;
		expect(drafts.filesIn(worktree)).toEqual([]);
		drafts.keep({ ...place, path: "z.ts" }, draft(1));
		drafts.keep({ ...place, path: "b.ts" }, draft(1));
		drafts.keep({ ...place, worktree: "/w2", path: "c.ts" }, draft(1));
		drafts.keep({ ...place, repository: "/other", path: "d.ts" }, draft(1));
		storage.set("not a name", "{");
		expect(drafts.filesIn(worktree)).toEqual(["b.ts", "z.ts"]);
		drafts.remove({ ...place, path: "b.ts" });
		expect(drafts.filesIn(worktree)).toEqual(["z.ts"]);
	});

	test("a phone with no room says so", () => {
		expect(createFileDrafts({ ...memoryDrafts(), set: () => false }).keep(place, draft(1))).toBe(false);
		expect(parseDraft('{"text":1}')).toBeNull();
	});
});

test("the words: the state, a draft's age, the line asked for, and a file that cannot be edited", () => {
	expect(editState({ dirty: true, saving: true, saved: false })).toBe("Saving…");
	expect(editState({ dirty: true, saving: false, saved: true })).toBe("Unsaved edits");
	expect([true, false].map(saved => editState({ dirty: false, saving: false, saved }))).toEqual(["Saved", "Editing"]);
	const minute = 60_000;
	expect([0, 1, 5, 60, 180, 24 * 60, 49 * 60].map(minutes => draftAge(0, minutes * minute))).toEqual(["just now", "1 minute ago", "5 minutes ago", "1 hour ago", "3 hours ago", "1 day ago", "2 days ago"]);
	expect(["0", "7", " 12 ", "99", "", "x", "-3"].map(text => lineAsked(text, 50))).toEqual([1, 7, 12, 50, null, null, null]);
	expect(editProblem(read("a\r\nb\n"))).toContain("cannot be edited here");
	expect([editProblem(read("a\n")), editProblem(gone), editProblem(null)]).toEqual([null, null, null]);
});

describe("when Save is on, and which reads the editor follows", () => {
	test("saving is on unless phones may not edit or the desktop is gone; not yet known counts as on", () => {
		expect([savingOn(true, true), savingOn(null, true), savingOn(false, true), savingOn(true, false)]).toEqual([true, true, false, false]);
	});

	test("Save needs the editor up, something unsaved, no save on its way, saving on, and nothing in the way", () => {
		const on = { ready: true, dirty: true, saving: false, troubled: false };
		expect(maySave(on, true)).toBe(true);
		expect(maySave(on, false)).toBe(false);
		expect([{ ready: false }, { dirty: false }, { saving: true }, { troubled: true }].map(change => maySave({ ...on, ...change }, true))).toEqual([false, false, false, false]);
	});

	test("a read is followed only with the editor up, no save on its way, and no save since it was asked for", () => {
		const at = { ready: true, saving: false, saves: 2 };
		expect(readIsNews({ saves: 2 }, at)).toBe(true);
		expect(readIsNews(null, at)).toBe(false);
		expect(readIsNews({ saves: 1 }, at)).toBe(false);
		expect(readIsNews({ saves: 2 }, { ...at, ready: false })).toBe(false);
		expect(readIsNews({ saves: 2 }, { ...at, saving: true })).toBe(false);
	});
});

describe("the File screen's look at the file's stamp", () => {
	const request = { repository: "/r", worktree: "/w", path: "a.ts" };
	const engine = (answer: () => Promise<string>) => {
		const asked: unknown[] = [];
		return { asked, engine: { readFileStamp: (at: unknown) => (asked.push(at), answer()) } };
	};

	test("another stamp than the one read means the file moved; the same one, or none, does not", async () => {
		const { asked, engine: moved } = engine(async () => "new");
		expect(await stampMoved(moved, request, { current: "old" }, true)).toBe(true);
		expect(asked).toEqual([request]);
		expect(await stampMoved(engine(async () => "old").engine, request, { current: "old" }, true)).toBe(false);
		expect(await stampMoved(engine(() => Promise.reject(new Error("gone"))).engine, request, { current: "old" }, true)).toBe(false);
	});

	test("nothing is asked while the page is hidden or before a read took a stamp", async () => {
		const { asked, engine: quiet } = engine(async () => "new");
		expect(await stampMoved(quiet, request, { current: "old" }, false)).toBe(false);
		expect(await stampMoved(quiet, request, { current: null }, true)).toBe(false);
		expect(asked).toEqual([]);
	});

	test("the stamp is compared after the answer, as a read meanwhile takes a new one", async () => {
		const stamp: { current: string | null } = { current: "old" };
		const readMeanwhile = async () => {
			stamp.current = "new";
			return "new";
		};
		expect(await stampMoved({ readFileStamp: readMeanwhile }, request, stamp, true)).toBe(false);
	});
});

/** An editor that holds a text and says what was done to it. */
function fakeEditor(text: string) {
	const done: string[] = [];
	const editor = { text: () => text, replace: (next: string) => done.push(`replace ${next}`), settle: (saved: string | null) => done.push(`settle ${saved}`) } as unknown as PhoneEditor;
	return { editor, done };
}

/** Setters that say what they were called with, in order. */
function recorder() {
	const calls: [string, unknown][] = [];
	const call = (name: string) => (value: unknown) => void calls.push([name, value]);
	return { calls, settle: call("settle"), setTrouble: call("trouble"), setProblem: call("problem"), setSaved: call("saved"), setReloaded: call("reloaded"), setSaving: call("saving") };
}

describe("what a read of the file found, shown in the editor", () => {
	test("the same file clears the trouble, a conflict and a lost file show it", () => {
		const { editor, done } = fakeEditor("mine\n");
		const seen = recorder();
		followDisk({ kind: "same" }, editor, seen);
		followDisk({ kind: "conflict", disk: "theirs\n" }, editor, seen);
		followDisk({ kind: "lost", why: "It is gone." }, editor, seen);
		expect(seen.calls).toEqual([["trouble", null], ["trouble", { kind: "conflict", disk: "theirs\n" }], ["trouble", { kind: "lost", why: "It is gone." }]]);
		expect(done).toEqual([]);
	});

	test("the edit found saved settles on it, and a clean reload replaces the text", () => {
		const { editor, done } = fakeEditor("one\n");
		const seen = recorder();
		followDisk({ kind: "saved", base: baseOf("mine\n") }, editor, seen);
		followDisk({ kind: "reload", start: { text: "theirs\n", base: baseOf("theirs\n") } }, editor, seen);
		expect(seen.calls).toEqual([["settle", baseOf("mine\n")], ["problem", null], ["saved", true], ["settle", baseOf("theirs\n")], ["reloaded", true]]);
		expect(done).toEqual(["replace theirs\n"]);
	});
});

describe("a save from the editor", () => {
	const place = { repository: "/r", worktree: "/w", path: "a.ts" };
	const saved = async (): Promise<PhoneSaveResult> => ({ outcome: "saved", path: "a.ts" });

	function context(text: string, answer: () => Promise<PhoneSaveResult>, change: { alive?: boolean; busy?: boolean; open?: boolean } = {}) {
		const seen = recorder();
		const sent: unknown[] = [];
		const happened: string[] = [];
		const drafts = createFileDrafts(memoryDrafts());
		const engine = { saveWorktreeFile: (request: unknown) => (sent.push(request), answer()) } as unknown as PhoneEngine;
		const edit = {
			engine, place, drafts, saves: { current: 0 }, editor: { current: change.open === false ? null : fakeEditor(text).editor }, base: { current: baseOf("old\n") },
			busy: { current: change.busy ?? false }, alive: { current: change.alive ?? true }, keeper: { soon: () => {}, now: () => void happened.push("kept") },
			reread: () => void happened.push("reread"), onSaved: () => void happened.push("onSaved"), ...seen,
		};
		return { edit, seen, sent, happened, drafts };
	}

	test("a save that goes through settles the editor on it, drops its draft, and says Saved", async () => {
		const { edit, seen, sent, happened, drafts } = context("new\n", saved);
		drafts.keep(place, { text: "new\n", base: textDigest("old\n"), crlf: false, at: 1 });
		await runSave(edit);
		expect(sent).toEqual([{ ...place, text: "new\n", base: textDigest("old\n") }]);
		expect(seen.calls).toEqual([["problem", null], ["saving", true], ["saving", false], ["settle", baseOf("new\n")], ["saved", true]]);
		expect(happened).toEqual(["kept", "onSaved"]);
		expect([edit.saves.current, edit.busy.current, drafts.read(place)]).toEqual([2, false, null]);
	});

	test("a save that ends after the editor closed reads the file again", async () => {
		const { edit, seen, happened } = context("new\n", saved, { alive: false });
		await runSave(edit);
		expect(happened).toEqual(["kept", "onSaved", "reread"]);
		expect(seen.calls).toEqual([["problem", null], ["saving", true]]);
	});

	test("a file changed meanwhile shows the conflict, and a failure or a lost answer says why", async () => {
		const content = { kind: "text" as const, text: "theirs\n", lines: 1 };
		const changed = context("new\n", async () => ({ outcome: "changed", path: "a.ts", content, message: "Changed." }));
		await runSave(changed.edit);
		expect(changed.seen.calls.at(-1)).toEqual(["trouble", { kind: "conflict", disk: "theirs\n" }]);
		const failed = context("new\n", async () => ({ outcome: "failed", message: "No room." }));
		await runSave(failed.edit);
		expect(failed.seen.calls.at(-1)).toEqual(["problem", "No room. Your edits are kept on this phone."]);
		const lost = context("new\n", () => Promise.reject(new Error("The connection dropped.")));
		await runSave(lost.edit);
		expect(lost.seen.calls.at(-1)).toEqual(["problem", "The connection dropped. Your edits are kept on this phone."]);
		expect([changed.happened, failed.happened, lost.happened]).toEqual([["kept"], ["kept"], ["kept"]]);
	});

	test("a text too large is not sent, and nothing is sent with no editor or a save on its way", async () => {
		const large = context("x".repeat(1024 * 1024 + 1), saved);
		await runSave(large.edit);
		expect(large.sent).toEqual([]);
		expect(String(large.seen.calls.at(-1)?.[1])).toEndWith("Your edits are kept on this phone.");
		for (const change of [{ open: false }, { busy: true }]) {
			const idle = context("new\n", saved, change);
			await runSave(idle.edit);
			expect([idle.sent, idle.seen.calls, idle.happened]).toEqual([[], [], []]);
		}
	});
});
