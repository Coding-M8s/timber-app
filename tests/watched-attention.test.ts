import { describe, expect, test } from "bun:test";
import { createWatching } from "../src/bun/watching";
import { createMockEngine } from "../src/mainview/engine/mock";
import { type Attention, attentionKey, openedSession, sameAttention, watchedAttention } from "../src/shared/attention";

describe("what the background refresh goes by (issue 452)", () => {
	const selected = { repository: "/work/sample", worktree: "/work/sample", id: "id:/work/sample" };
	const hidden: Attention = { visible: false, focused: false, selected, session: "s1" };

	test("a paired phone counts as watching while the window is hidden, and focus and selection stay the window's", () => {
		expect(watchedAttention(hidden, true)).toEqual({ ...hidden, visible: true });
		expect(watchedAttention(hidden, false)).toBe(hidden);
	});

	test("attention is the same only with the same busy worktrees, in the same order, none and left out alike (issue 559)", () => {
		const base: Attention = { visible: true, focused: true, selected: null, session: null };
		const one = { repository: "/work/a", worktree: "/work/a-worktrees/x", id: "x" };
		const two = { repository: "/work/a", worktree: "/work/a-worktrees/y", id: "y" };
		expect(sameAttention(base, { ...base, busy: [] })).toBe(true);
		expect(sameAttention({ ...base, busy: [one, two] }, { ...base, busy: [{ ...one }, { ...two }] })).toBe(true);
		expect(sameAttention({ ...base, busy: [one] }, base)).toBe(false);
		expect(sameAttention({ ...base, busy: [one, two] }, { ...base, busy: [two, one] })).toBe(false);
	});

	test("a window that shows is shown whether or not a phone is paired", () => {
		const shown: Attention = { ...hidden, visible: true, focused: true };
		expect(watchedAttention(shown, true)).toBe(shown);
		expect(watchedAttention(shown, false)).toBe(shown);
	});
});

describe("who watches, as the main process wires it (src/bun/watching.ts)", () => {
	test("the window hidden, a phone pairing makes the refresh and fetching run, and its going stops them", () => {
		const attended: boolean[] = [];
		const visible: boolean[] = [];
		const watching = createWatching({ attend: next => attended.push(next.visible), setVisible: shown => visible.push(shown) });
		const hidden: Attention = { visible: false, focused: false, selected: null, session: null };
		watching.window(hidden);
		watching.phone(true);
		watching.window({ ...hidden, focused: false });
		watching.phone(false);
		watching.window({ ...hidden, visible: true, focused: true });
		expect(attended).toEqual([false, true, true, false, true]);
		expect(visible).toEqual(attended);
	});
});

describe("the mock's saved tags", () => {
	test("are the preferences' tags, Work first", async () => {
		const engine = createMockEngine();
		expect(await engine.listTags()).toEqual((await engine.loadPreferences()).tags);
		expect((await engine.listTags())[0]!.id).toBe("work");
	});
});

describe("the session the desktop just showed (issue 827)", () => {
	const shown: Attention = { visible: true, focused: true, selected: null, session: "a" };

	test("a session newly shown in a visible, focused window", () => {
		expect(openedSession({ ...shown, session: null }, shown)).toBe("a");
		expect(openedSession({ ...shown, session: "b" }, shown)).toBe("a");
	});

	test("regaining focus or showing again counts, as does the first report", () => {
		expect(openedSession({ ...shown, focused: false }, shown)).toBe("a");
		expect(openedSession({ ...shown, visible: false }, shown)).toBe("a");
		expect(openedSession({ ...shown, visible: false, focused: false }, shown)).toBe("a");
	});

	test("nothing when the same session was already shown, or the change is about busy worktrees only", () => {
		expect(openedSession(shown, shown)).toBeNull();
		const busy = [{ repository: "/work/a", worktree: "/work/a-worktrees/x", id: "x" }];
		expect(openedSession(shown, { ...shown, busy })).toBeNull();
		expect(openedSession({ ...shown, selected: busy[0]! }, { ...shown, busy })).toBeNull();
	});

	test("nothing when the window is hidden or has no focus, or shows no session", () => {
		expect(openedSession({ ...shown, session: null }, { ...shown, focused: false })).toBeNull();
		expect(openedSession({ ...shown, session: null }, { ...shown, visible: false })).toBeNull();
		expect(openedSession(shown, { ...shown, session: null })).toBeNull();
	});
});

test("a session under a board comes forward only once the board closes (issue 1514)", () => {
	const shown = { visible: true, focused: true, selected: null, session: "s" };
	const covered = { ...shown, cover: { kind: "orchestration" as const, repository: "/work/timber" } };
	expect(openedSession({ ...shown, focused: false }, covered)).toBeNull();
	expect(openedSession(covered, shown)).toBe("s");
	expect(attentionKey(covered)).not.toBe(attentionKey(shown));
});
