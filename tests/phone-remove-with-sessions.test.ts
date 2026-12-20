import { expect, test } from "bun:test";
import type { RemoveRepositoryResult } from "../src/shared/model";
import { closeSessionsOf, removeWithSessions } from "../src/shared/phone/remove-with-sessions";

/*
 * A removal ends the sessions of what it removed (issues 458, 914, and 1080), tested once here for the desktop's
 * phone rules (src/bun/phone-handlers.ts) and the demo (src/phone/demo-engine.ts), which both end them by this module.
 */

function sessions(failing: string | null = null) {
	const closed: string[] = [];
	const listed = [
		{ id: "s1", repository: "/app", path: "/app" },
		{ id: "s2", repository: "/other", path: "/other" },
		{ id: "s3", repository: "/app", path: "/app-worktrees/x" },
		{ id: "s4", repository: "/app", path: "/app" },
	];
	return {
		closed,
		listTerminals: async () => listed,
		closeTerminal: async (id: string) => {
			if (id === failing) throw new Error("did not close");
			closed.push(id);
		},
	};
}

test("a removed repository's sessions end, only its own, and one close that fails does not stop the others", async () => {
	const terminals = sessions("s1");
	expect(await removeWithSessions({ ...terminals, removeRepository: async () => ({ outcome: "removed" }) }, "/app")).toEqual({ outcome: "removed" });
	expect(terminals.closed).toEqual(["s3", "s4"]);
});

test("no session ends when the removal did not happen, and the answer is the removal's own", async () => {
	for (const result of [{ outcome: "overridden" }, { outcome: "failed", message: "no" }] as RemoveRepositoryResult[]) {
		const terminals = sessions();
		expect(await removeWithSessions({ ...terminals, removeRepository: async () => result }, "/app")).toEqual(result);
		expect(terminals.closed).toEqual([]);
	}
});

test("a removed worktree's sessions end, and not the rest of its repository's", async () => {
	const terminals = sessions();
	await closeSessionsOf(terminals, "/app", "/app-worktrees/x");
	expect(terminals.closed).toEqual(["s3"]);
});
