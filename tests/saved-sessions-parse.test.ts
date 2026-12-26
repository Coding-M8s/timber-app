import { describe, expect, test } from "bun:test";
import {
	type LiveSession, type SavedSessions, SAVED_MISS_LIMIT, SAVED_SESSIONS_PER_WORKTREE, SAVED_WORKTREE_LIMIT, buildSavedSessions, createSavedCarry, isConversationId, isRestoreTag,
	parseSavedSessions, pickShown, readTyped, savedSessionOf, serializeSavedSessions,
} from "../src/shared/saved-sessions";
import { savedRequest } from "../src/shared/sleeping-sessions";

const claude = { kind: "agent", agent: "Claude Code", conversation: "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11" } as const;

describe("the saved sessions file", () => {
	test("what is written is read back the same", () => {
		const saved: SavedSessions = { selected: "w1", worktrees: { w1: { shown: 1, sessions: [{ kind: "terminal" }, claude, { kind: "terminal", name: "dev server" }] }, w2: { shown: 0, sessions: [{ kind: "agent", agent: "Aider" }] } } };
		const text = serializeSavedSessions(saved);
		expect(JSON.parse(text).version).toBe(1);
		expect(text.endsWith("\n")).toBe(true);
		expect(parseSavedSessions(text)).toEqual({ ok: true, saved });
	});

	test("a file of another format is damaged, a newer one is refused", () => {
		for (const text of ["", "{", "[]", "null", "{\"version\":0,\"worktrees\":{}}", "{\"version\":1,\"worktrees\":[]}", "{\"version\":\"1\",\"worktrees\":{}}", "{\"version\":1.5,\"worktrees\":{}}", "{\"version\":1}"]) {
			expect(parseSavedSessions(text)).toEqual({ ok: false, reason: "damaged" });
		}
		expect(parseSavedSessions("{\"version\":2,\"worktrees\":{}}")).toEqual({ ok: false, reason: "newer" });
	});

	test("what cannot be trusted is dropped piece by piece", () => {
		const read = parseSavedSessions(JSON.stringify({ version: 1, selected: 7, worktrees: {
			a: { shown: 9, sessions: [{ kind: "timber" }, { kind: "agent" }, { kind: "agent", agent: "" }, { kind: "agent", agent: " x " }, 7, { kind: "terminal", name: " \n " }, { ...claude, conversation: "--dangerously-skip-permissions" }] },
			b: { shown: 0, sessions: [] }, c: 3, d: { shown: -1, sessions: [{ kind: "terminal", name: "y".repeat(50), cwd: "/etc" }] },
			e: { sessions: "x" }, f: [],
		} }));
		expect(read).toEqual({ ok: true, saved: { worktrees: {
			a: { shown: 0, sessions: [{ kind: "terminal" }, { kind: "agent", agent: "Claude Code" }] },
			d: { shown: 0, sessions: [{ kind: "terminal", name: "y".repeat(40) }] },
		} } });
	});

	test("a multiplexer is read by its name only, never with a command, and one with no good name is dropped (issue 1115)", () => {
		const read = parseSavedSessions(JSON.stringify({ version: 1, worktrees: { a: { shown: 0, sessions: [
			{ kind: "multiplexer", multiplexer: "Zellij", command: "rm -rf /", session: "x", name: "logs", missed: 1 },
			{ kind: "multiplexer" }, { kind: "multiplexer", multiplexer: " tmux " }, { kind: "multiplexer", multiplexer: 7 },
		] } } }));
		expect(read).toEqual({ ok: true, saved: { worktrees: { a: { shown: 0, sessions: [{ kind: "multiplexer", multiplexer: "Zellij", name: "logs", missed: 1 }] } } } });
	});

	test("a running multiplexer with no known name is not saved (issue 1115)", () => {
		const live = (id: string, multiplexer: string | null): LiveSession => ({ id, worktree: "w", kind: "multiplexer", agent: null, conversation: null, name: null, multiplexer });
		expect(buildSavedSessions([live("a", null), live("b", "tmux")], {}, null).worktrees.w!.sessions).toEqual([{ kind: "multiplexer", multiplexer: "tmux" }]);
	});

	test("the shown chip follows its session when sessions before it are dropped", () => {
		const read = parseSavedSessions(JSON.stringify({ version: 1, worktrees: { a: { shown: 2, sessions: [{ kind: "timber" }, { kind: "terminal" }, claude] } } }));
		expect(read).toEqual({ ok: true, saved: { worktrees: { a: { shown: 1, sessions: [{ kind: "terminal" }, claude] } } } });
		const fractional = parseSavedSessions(JSON.stringify({ version: 1, worktrees: { a: { shown: 0.5, sessions: [{ kind: "terminal" }, claude] } } }));
		expect(fractional.ok && fractional.saved.worktrees.a!.shown).toBe(0);
	});

	test("a selected worktree is kept when it is text, with or without sessions", () => {
		expect(parseSavedSessions(JSON.stringify({ version: 1, selected: "w9", worktrees: {} }))).toEqual({ ok: true, saved: { selected: "w9", worktrees: {} } });
	});

	test("counts are capped", () => {
		const sessions = Array.from({ length: 80 }, () => ({ kind: "terminal" }));
		const worktrees = Object.fromEntries(Array.from({ length: 300 }, (_, at) => [`w${at}`, { shown: 60, sessions }]));
		const read = parseSavedSessions(JSON.stringify({ version: 1, worktrees }));
		if (!read.ok) throw new Error("not read");
		expect(Object.keys(read.saved.worktrees)).toHaveLength(SAVED_WORKTREE_LIMIT);
		expect(read.saved.worktrees.w0).toEqual({ shown: SAVED_SESSIONS_PER_WORKTREE - 1, sessions: sessions.slice(0, SAVED_SESSIONS_PER_WORKTREE) as SavedSessions["worktrees"][string]["sessions"] });
	});

	test("only a UUID is a conversation id", () => {
		expect(isConversationId("01a17995-a303-7160-8d6d-d7587e0d5d50")).toBe(true);
		expect(isConversationId("0B6F1C1E-7A52-4F0E-9D53-2F1F6F0C7A11")).toBe(true);
		for (const value of ["", "--resume", "01a17995a3037160-8d6d-d7587e0d5d50", "01a17995-a303-7160-8d6d-d7587e0d5d50 x", "01a17995-a303-7160-8d6d-d7587e0d5d50\n", 7, null]) expect(isConversationId(value)).toBe(false);
	});

	test("the running sessions become the smallest file that restores them", () => {
		const live: LiveSession[] = [
			{ id: "1", worktree: "w1", kind: "terminal", agent: null, conversation: null, name: null },
			{ id: "2", worktree: "w2", kind: "agent", agent: "Codex", conversation: null, name: "review" },
			{ id: "3", worktree: "w1", kind: "agent", agent: "Claude Code", conversation: claude.conversation, name: null },
		];
		expect(buildSavedSessions(live, { w1: "3", w2: "gone" }, "w9")).toEqual({ selected: "w9", worktrees: {
			w1: { shown: 1, sessions: [{ kind: "terminal" }, claude] },
			w2: { shown: 0, sessions: [{ kind: "agent", agent: "Codex", name: "review" }] },
		} });
		expect(buildSavedSessions([], {}, null)).toEqual({ worktrees: {} });
		expect(serializeSavedSessions(buildSavedSessions(live, {}, null))).not.toContain("null");
	});

	describe("an agent typed into a terminal", () => {
		const typed = { program: "claude", row: "Claude work", executable: "claude-work", conversation: claude.conversation } as const;
		const file = (session: unknown) => JSON.stringify({ version: 1, worktrees: { w: { shown: 0, sessions: [session] } } });
		const readOne = (session: unknown) => {
			const read = parseSavedSessions(file(session));
			if (!read.ok) throw new Error("not read");
			return read.saved.worktrees.w!.sessions;
		};

		test("is written and read back the same, with its name and without a row", () => {
			const saved: SavedSessions = { worktrees: { w: { shown: 0, sessions: [
				{ kind: "terminal", name: "claude chat", typed },
				{ kind: "terminal", typed: { program: "codex", executable: "codex", conversation: "01a17995-a303-7160-8d6d-d7587e0d5d50" } },
			] } } };
			expect(parseSavedSessions(serializeSavedSessions(saved))).toEqual({ ok: true, saved });
			expect(JSON.parse(serializeSavedSessions(saved)).worktrees.w.sessions[1].typed).not.toHaveProperty("row");
		});

		test("each part that cannot be trusted drops the typed agent and keeps the terminal", () => {
			const bad = [
				{ ...typed, program: "nope" }, { ...typed, program: 7 }, { ...typed, program: "gemini" },
				{ ...typed, conversation: "--resume" }, { ...typed, conversation: undefined },
				{ ...typed, executable: "" }, { ...typed, executable: "/usr/bin/claude" }, { ...typed, executable: "--model" }, { ...typed, executable: "claude work" },
				{ ...typed, executable: "x".repeat(65) }, { ...typed, executable: 7 },
				{ ...typed, row: 7 }, { ...typed, row: " padded " }, { ...typed, row: "" },
				[], null, "claude",
			];
			for (const value of bad) expect(readOne({ kind: "terminal", name: "keep", typed: value })).toEqual([{ kind: "terminal", name: "keep" }]);
		});

		test("a program without a way back to a conversation is dropped", () => {
			expect(readTyped({ ...typed, program: "gemini" })).toBeNull();
			expect(readTyped(typed)).toEqual(typed);
			expect(readTyped({ ...typed, extra: "/etc", conversation: typed.conversation })).toEqual(typed);
		});

		test("a folder of its own is kept only as a full path, and never beside a row", () => {
			const own = { program: "claude", executable: "claude", conversation: typed.conversation, folder: "/home/a/.claude-personal" } as const;
			expect(readTyped(own)).toEqual(own);
			expect(readTyped({ ...own, folder: "C:\\Users\\a\\.claude-personal" })).toEqual({ ...own, folder: "C:\\Users\\a\\.claude-personal" });
			const saved: SavedSessions = { worktrees: { w: { shown: 0, sessions: [{ kind: "terminal", name: "implement", typed: own }] } } };
			expect(parseSavedSessions(serializeSavedSessions(saved))).toEqual({ ok: true, saved });
			for (const folder of ["~/.claude-personal", ".claude", "", " /padded", "/two\nlines", "/x".repeat(2049), 7, null]) expect(readTyped({ ...own, folder })).toBeNull();
			expect(readTyped({ ...own, row: "Claude work" })).toBeNull();
		});

		test("the running sessions save a folder of its own only without a row", () => {
			const folder = "/home/a/.claude-personal";
			const base = { id: "1", worktree: "w1", kind: "terminal", agent: null, name: null, conversation: claude.conversation } as const;
			const live: LiveSession[] = [
				{ ...base, typed: { program: "claude", row: null, executable: "claude", folder } },
				{ ...base, id: "2", typed: { program: "claude", row: "Claude work", executable: "claude-work", folder } },
			];
			expect(buildSavedSessions(live, {}, null).worktrees.w1!.sessions).toEqual([
				{ kind: "terminal", typed: { program: "claude", executable: "claude", conversation: claude.conversation, folder } },
				{ kind: "terminal", typed },
			]);
		});

		test("an agent entry carries no typed agent", () => {
			expect(readOne({ ...claude, typed })).toEqual([claude]);
		});

		test("the running sessions save it only with its conversation", () => {
			const base = { id: "1", worktree: "w1", kind: "terminal", agent: null, name: null, typed: { program: "claude", row: "Claude work", executable: "claude-work" } } as const;
			const live: LiveSession[] = [
				{ ...base, conversation: claude.conversation },
				{ ...base, id: "2", conversation: null },
				{ ...base, id: "3", conversation: claude.conversation, typed: { program: "codex", row: null, executable: "codex" }, name: "chat" },
				{ ...base, id: "4", conversation: claude.conversation, typed: null },
				{ id: "5", worktree: "w1", kind: "terminal", agent: null, conversation: null, name: null },
			];
			expect(buildSavedSessions(live, {}, null)).toEqual({ worktrees: { w1: { shown: 0, sessions: [
				{ kind: "terminal", typed },
				{ kind: "terminal" },
				{ kind: "terminal", name: "chat", typed: { program: "codex", executable: "codex", conversation: claude.conversation } },
				{ kind: "terminal" },
				{ kind: "terminal" },
			] } } });
			expect(serializeSavedSessions(buildSavedSessions(live, {}, null))).not.toContain("null");
		});
	});

	test("200 worktrees of 5 sessions serialize in under 20 ms and under 100 KB", () => {
		const live: LiveSession[] = [];
		for (let worktree = 0; worktree < 200; worktree += 1) {
			const id = `/home/someone/work/timber/.git\u0000verified\u0000/home/someone/work/timber-worktrees/feature-${worktree}`;
			live.push(
				{ id: `${worktree}-1`, worktree: id, kind: "terminal", agent: null, conversation: null, name: null },
				{ id: `${worktree}-2`, worktree: id, kind: "terminal", agent: null, conversation: null, name: "dev server" },
				{ id: `${worktree}-3`, worktree: id, kind: "agent", agent: "Claude Code", conversation: crypto.randomUUID(), name: null },
				{ id: `${worktree}-4`, worktree: id, kind: "agent", agent: "Codex", conversation: crypto.randomUUID(), name: null },
				{ id: `${worktree}-5`, worktree: id, kind: "agent", agent: "Codex", conversation: null, name: null },
			);
		}
		// The best of five runs: one run on a loaded CI runner can lose 20 ms to
		// other test workers, while a real slowdown makes every run slow.
		let text = "";
		let took = Infinity;
		for (let run = 0; run < 5; run += 1) {
			const started = performance.now();
			text = serializeSavedSessions(buildSavedSessions(live, {}, live[0]!.worktree));
			took = Math.min(took, performance.now() - started);
		}
		console.log(`build and serialize of 200 worktrees x 5 sessions: ${took.toFixed(2)} ms, ${text.length} bytes`);
		expect(took).toBeLessThan(20);
		expect(Buffer.byteLength(text)).toBeLessThan(100 * 1024);
		const read = parseSavedSessions(text);
		expect(read.ok && Object.keys(read.saved.worktrees)).toHaveLength(200);
	});
});

describe("misses, tags, and the shown chip", () => {
	test("a miss count is read only from 1 up to the limit", () => {
		const read = parseSavedSessions(JSON.stringify({ version: 1, worktrees: { w: { shown: 0, sessions: [
			{ kind: "terminal", missed: 1 }, { kind: "terminal", missed: SAVED_MISS_LIMIT }, { kind: "terminal", missed: 0 }, { kind: "terminal", missed: "2" }, { kind: "agent", agent: "Codex", missed: 2 },
		] } } }));
		expect(read.ok && read.saved.worktrees.w!.sessions).toEqual([{ kind: "terminal", missed: 1 }, { kind: "terminal" }, { kind: "terminal" }, { kind: "terminal" }, { kind: "agent", agent: "Codex", missed: 2 }]);
	});

	test("the worktrees read have no prototype, so __proto__ is only a key", () => {
		const read = parseSavedSessions('{"version":1,"worktrees":{"__proto__":{"shown":0,"sessions":[{"kind":"terminal"}]},"constructor":{"shown":0,"sessions":[{"kind":"terminal"}]}}}');
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(Object.getPrototypeOf(read.saved.worktrees)).toBeNull();
		expect(Object.keys(read.saved.worktrees)).toEqual(["__proto__", "constructor"]);
		expect(Object.getPrototypeOf(buildSavedSessions([], { constructor: "x" }, null).worktrees)).toBeNull();
	});

	test("a restore tag is a worktree id and an index within the cap", () => {
		expect(isRestoreTag({ worktree: "w", index: 0 })).toBe(true);
		expect(isRestoreTag({ worktree: "w", index: SAVED_SESSIONS_PER_WORKTREE - 1 })).toBe(true);
		for (const value of [null, "w", { worktree: "", index: 0 }, { worktree: "w", index: -1 }, { worktree: "w", index: 1.5 }, { worktree: "w", index: SAVED_SESSIONS_PER_WORKTREE }, { worktree: 3, index: 0 }]) {
			expect(isRestoreTag(value)).toBe(false);
		}
	});

	test("sessions started out of order are saved in the order of their chips, with a chip that never started between them and kept as it was", () => {
		const previous: SavedSessions = { worktrees: { w: { shown: 0, sessions: [{ kind: "terminal", name: "zero" }, { kind: "agent", agent: "Codex", missed: 1 }, { kind: "terminal", name: "two" }] } } };
		const carry = createSavedCarry(previous);
		carry.settle({ worktree: "w", index: 2 });
		carry.settle({ worktree: "w", index: 0 });
		const live: LiveSession[] = [
			{ id: "a", worktree: "w", kind: "terminal", agent: null, conversation: null, name: "two", restored: { worktree: "w", index: 2 } },
			{ id: "b", worktree: "w", kind: "terminal", agent: null, conversation: null, name: null },
			{ id: "c", worktree: "w", kind: "terminal", agent: null, conversation: null, name: "zero", restored: { worktree: "w", index: 0 } },
		];
		const built = buildSavedSessions(live, { w: "b" }, null, carry);
		expect(built.worktrees.w!.sessions).toEqual([{ kind: "terminal", name: "zero" }, { kind: "agent", agent: "Codex", missed: 1 }, { kind: "terminal", name: "two" }, { kind: "terminal" }]);
		expect(built.worktrees.w!.shown).toBe(3);
	});

	test("the shown chip: the saved one, else the nearest before it, else the first that came from a saved one", () => {
		expect(pickShown([0, 1, 2], 1)).toBe(1);
		expect(pickShown([0, null, 2], 1)).toBe(0);
		expect(pickShown([null, 2, 3], 1)).toBe(1);
		expect(pickShown([3, 0, 2], 2)).toBe(2);
		expect(pickShown([null, null], 0)).toBe(-1);
		expect(pickShown([], 0)).toBe(-1);
	});
});

describe("what is written stays within what is read", () => {
	test("at most 50 sessions of a worktree and 200 worktrees, running ones first", () => {
		const live: LiveSession[] = Array.from({ length: SAVED_SESSIONS_PER_WORKTREE + 5 }, (_, index) => ({ id: `s${index}`, worktree: "w", kind: "terminal", agent: null, conversation: null, name: null }));
		const carried: SavedSessions = { worktrees: Object.fromEntries(Array.from({ length: SAVED_WORKTREE_LIMIT + 5 }, (_, index) => [`c${index}`, { shown: 0, sessions: [{ kind: "terminal" as const }] }])) };
		const built = buildSavedSessions(live, { w: `s${SAVED_SESSIONS_PER_WORKTREE + 2}` }, null, createSavedCarry(carried));
		expect(built.worktrees.w!.sessions).toHaveLength(SAVED_SESSIONS_PER_WORKTREE);
		expect(built.worktrees.w!.shown).toBe(0);
		expect(Object.keys(built.worktrees)).toHaveLength(SAVED_WORKTREE_LIMIT);
		expect(Object.keys(built.worktrees)[0]).toBe("w");
	});
});

describe("sessions kept in the session host", () => {
	const KEPT = "6f1c2a3e-1111-4222-8333-444455556666";
	const live = (more: Partial<LiveSession> = {}): LiveSession => ({ id: "s1", worktree: "w1", kind: "terminal", agent: null, conversation: null, name: null, ...more });

	test("a kept session is saved with its id there, and read back the same", () => {
		const saved = buildSavedSessions([live({ kept: KEPT }), live({ id: "s2", kind: "agent", agent: "Claude Code", conversation: KEPT, kept: "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11" })], {}, null);
		expect(saved.worktrees.w1!.sessions).toEqual([{ kind: "terminal", kept: KEPT }, { kind: "agent", agent: "Claude Code", conversation: KEPT, kept: "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11" }]);
		expect(parseSavedSessions(serializeSavedSessions(saved))).toEqual({ ok: true, saved });
	});

	test("a session the app runs, or one put to sleep, is saved with none", () => {
		expect(buildSavedSessions([live({ kept: null })], {}, null).worktrees.w1!.sessions).toEqual([{ kind: "terminal" }]);
		expect(savedSessionOf(live({ kept: KEPT }))).toEqual({ kind: "terminal" });
	});

	test("only a UUID, and never beside asleep, is read as the id", () => {
		const read = (session: object) => (parseSavedSessions(JSON.stringify({ version: 1, worktrees: { w: { shown: 0, sessions: [session] } } })) as { ok: true; saved: SavedSessions }).saved.worktrees.w!.sessions[0];
		expect(read({ kind: "terminal", kept: KEPT })).toEqual({ kind: "terminal", kept: KEPT });
		expect(read({ kind: "terminal", kept: "../../etc" })).toEqual({ kind: "terminal" });
		expect(read({ kind: "terminal", kept: 7 })).toEqual({ kind: "terminal" });
		expect(read({ kind: "terminal", kept: KEPT, asleep: true })).toEqual({ kind: "terminal", asleep: true });
	});
});

describe("the model and effort of a saved agent", () => {
	const file = (entry: object) => parseSavedSessions(JSON.stringify({ version: 1, worktrees: { a: { shown: 0, sessions: [entry] } } }));
	const kept = (entry: object) => ({ ok: true as const, saved: { worktrees: { a: { shown: 0, sessions: [entry as SavedSessions["worktrees"][string]["sessions"][number]] } } } });

	test("are read back, and one that cannot be read is left out without losing the chip", () => {
		const chosen = { ...claude, model: "haiku", effort: "high" };
		expect(file(chosen)).toEqual(kept(chosen));
		expect(file({ ...claude, model: "--yolo", effort: "high" })).toEqual(kept({ ...claude, effort: "high" }));
		expect(file({ ...claude, effort: 7 })).toEqual(kept(claude));
	});

	test("are sent again when its chip starts", () => {
		const request = savedRequest({ repository: "/repo", path: "/w" }, { worktree: "a", index: 0 }, { ...claude, model: "haiku", effort: "high" });
		expect(request).toMatchObject({ agent: "Claude Code", model: "haiku", effort: "high" });
	});

	test("are saved from a running agent", () => {
		const live = { id: "s", worktree: "a", kind: "agent", agent: "Codex", conversation: null, name: null, restored: null, model: "gpt-6.2-sol", effort: "ultra" } as LiveSession;
		expect(savedSessionOf(live)).toMatchObject({ agent: "Codex", model: "gpt-6.2-sol", effort: "ultra" });
	});
});
