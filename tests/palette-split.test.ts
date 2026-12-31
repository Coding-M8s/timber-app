import { describe, expect, test } from "bun:test";
import { BEING_REMOVED_REASON } from "../src/mainview/done-format";
import { FOLDER_MISSING_FOR_SESSION } from "../src/mainview/folder-actions-format";
import { OPENING_IN_EDITOR, STARTING_SESSION, actionEntry, chopHint, editorBlockedReason, editorHint, sessionBlockedReason, syncBlockedReason, syncHint } from "../src/mainview/palette";
import { fuzzy, scatteredMatch, wholeMatch } from "../src/mainview/fuzzy";
import { PULLING_REASON } from "../src/mainview/sync-action-format";
import type { Repository } from "../src/shared/model";

const repository = { path: "/work/app", name: "app" } as Repository;

describe("actionEntry", () => {
	test("lists the entry under its owner, with its label among its keywords", () => {
		const entry = actionEntry({ section: "repository", icon: "fetch", repository }, "fetch", "Fetch now", "Fetches app.", null, { kind: "fetch", repository: "/work/app" }, ["pull"]);
		expect(entry).toEqual({
			id: "action:fetch", kind: "action", section: "repository", icon: "fetch", label: "Fetch now", detail: "", repository: "/work/app", repositoryName: "app",
			hint: "Fetches app.", keywords: ["Fetch now", "pull"], disabledReason: null, action: { kind: "fetch", repository: "/work/app" },
		});
		expect("shortcut" in entry).toBe(false);
	});

	test("an entry about the whole app has no repository, and keeps a shortcut and detail when given", () => {
		const entry = actionEntry({ section: "app", icon: "next", repository: null }, "next", "Next", "", "None.", { kind: "next-waiting" }, [], "2 waiting", "Ctrl+Shift+J");
		expect(entry).toMatchObject({ repository: null, repositoryName: "", detail: "2 waiting", shortcut: "Ctrl+Shift+J", keywords: ["Next"], disabledReason: "None." });
	});
});

describe("sessionBlockedReason", () => {
	test("a missing folder comes first, then a session already starting", () => {
		expect(sessionBlockedReason(false, true)).toBe(FOLDER_MISSING_FOR_SESSION);
		expect(sessionBlockedReason(true, true)).toBe(STARTING_SESSION);
		expect(sessionBlockedReason(true, false)).toBeNull();
		expect(sessionBlockedReason(true, false, true)).toBe(BEING_REMOVED_REASON);
		expect(sessionBlockedReason(true, true, true)).toBe(STARTING_SESSION);
	});
});

describe("chopHint", () => {
	test("a command runs, by its title or by its name", () => {
		expect(chopHint({ name: "test", title: "" }, "run", "/w")).toBe("Runs test in /w.");
		expect(chopHint({ name: "test", title: "Runs the tests." }, "run", "/w")).toBe("Runs the tests. Runs in /w.");
	});

	test("a prompt goes to an agent, or is copied with none saved", () => {
		expect(chopHint({ name: "review", title: "" }, "send", "/w")).toBe("review. Goes to an agent in /w.");
		expect(chopHint({ name: "review", title: "Review it." }, "copy", "/w")).toBe("Review it. No agent is saved, so this copies the prompt.");
	});
});

describe("syncHint", () => {
	test("an entry with a dialog says what it shows; Pull without one pulls at once", () => {
		expect(syncHint({ action: "push", label: "Push", opensDialog: true, command: null }, "main")).toBe("Opens Push for main, which shows the Timber command before it runs.");
		expect(syncHint({ action: "pull", label: "Pull", opensDialog: false, command: null }, "main")).toBe("Pulls into main now, without asking first. The dialog opens only when Git refuses or it fails.");
	});

	test("Push without a dialog says the command it runs", () => {
		expect(syncHint({ action: "push", label: "Push", opensDialog: false, command: "timber publish -- /work/app" }, "main"))
			.toBe("Pushes main now, without asking first. The dialog opens only when Timber refuses or it fails. Runs timber publish -- /work/app");
	});
});

describe("syncBlockedReason", () => {
	test("a removal comes first, then a pull under way", () => {
		expect(syncBlockedReason(true, PULLING_REASON)).toBe(BEING_REMOVED_REASON);
		expect(syncBlockedReason(false, PULLING_REASON)).toBe(PULLING_REASON);
		expect(syncBlockedReason(false, null)).toBeNull();
	});
});

describe("editorHint and editorBlockedReason", () => {
	test("the hint names the editor's command when one is set", () => {
		expect(editorHint({ command: null }, "main")).toBe("Opens main in your editor.");
		expect(editorHint({ command: "code" }, "main")).toBe("Opens main in your editor with code.");
	});

	test("an editor that cannot open says why, or that it is opening", () => {
		expect(editorBlockedReason({ available: true, reason: null } as never)).toBeNull();
		expect(editorBlockedReason({ available: false, reason: "No editor." } as never)).toBe("No editor.");
		expect(editorBlockedReason({ available: false, reason: null } as never)).toBe(OPENING_IN_EDITOR);
	});
});

describe("wholeMatch", () => {
	test("a match at the start beats one at a word start, which beats one inside a word", () => {
		const start = wholeMatch("fetch now", "fet", 0);
		const word = wholeMatch("now fetch", "fet", 4);
		const inside = wholeMatch("refetch", "fet", 2);
		expect(start.positions).toEqual([0, 1, 2]);
		expect(start.score).toBeGreaterThan(word.score);
		expect(word.score).toBeGreaterThan(inside.score);
	});

	test("the whole text matched scores more", () => {
		expect(wholeMatch("done", "done", 0).score).toBeGreaterThan(wholeMatch("doner", "done", 0).score);
	});
});

describe("scatteredMatch", () => {
	test("finds the letters in order, or null when one is missing", () => {
		expect(scatteredMatch("New Worktree", "new worktree", "nw")!.positions).toEqual([0, 2]);
		expect(scatteredMatch("New Worktree", "new worktree", "nx")).toBeNull();
	});

	test("letters that begin words, follow each other, or start the text score more", () => {
		const words = scatteredMatch("Open Terminal", "open terminal", "ot")!.score;
		const inside = scatteredMatch("xpoxtx", "xpoxtx", "ot")!.score;
		expect(words).toBeGreaterThan(inside);
		expect(scatteredMatch("abxc", "abxc", "abc")!.score).toBeGreaterThan(scatteredMatch("axbxc", "axbxc", "abc")!.score);
	});

	test("fuzzy picks a whole match over a scattered one", () => {
		expect(fuzzy("Rebase", "base")!.positions).toEqual([2, 3, 4, 5]);
		expect(fuzzy("Rebase", "rbs")!.positions).toEqual([0, 2, 4]);
	});
});
