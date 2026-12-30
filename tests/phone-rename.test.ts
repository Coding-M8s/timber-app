import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { findSessions } from "../src/phone/phone-format";
import { RenameSheet, nameToSave, renameProblem } from "../src/phone/screens/RenameSheet";
import { writeUnknown } from "../src/phone/socket-engine";
import type { Repository, Worktree } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";

const worktree = (id: string) => ({ id, path: `/work/${id}` }) as Worktree;
const repository = (name: string, ...ids: string[]) => ({ name, path: `/work/${name}`, worktrees: ids.map(worktree) }) as Repository;
const session = (id: string, name: string, at: string) => ({ id, name, worktree: at }) as TerminalSession;

describe("finding a session by its name (issue 1493)", () => {
	const repositories = [repository("app", "a"), repository("site", "b")];
	const sessions = [session("1", "Claude: fix-login", "a"), session("2", "dev server", "b"), session("3", "dev server", "gone")];
	const found = (typed: string) => findSessions(sessions, repositories, typed)?.map(each => each.session.id);

	test("finds by letters in order, whatever the case and the spaces, best first, with where each is", () => {
		expect(found("DevServer")).toEqual(["2"]);
		expect(found(" login ")).toEqual(["1"]);
		expect(found("zzz")).toEqual([]);
		expect(findSessions(sessions, repositories, "dev")?.[0]).toMatchObject({ repository: { name: "site" }, worktree: { id: "b" } });
		expect(findSessions([session("4", "d-e-v apart", "a"), ...sessions], repositories, "dev")?.map(each => each.session.id)).toEqual(["2", "4"]);
	});

	test("finds only sessions of listed worktrees, and searches nothing for no text", () => {
		expect(found("dev")).toEqual(["2"]);
		expect(found("   ")).toBeUndefined();
	});
});

describe("what the rename sheet saves and says (issue 1493)", () => {
	test("a name with nothing left of it is never sent, also one of invisible characters", () => {
		for (const empty of ["", "   ", "\u200b"]) expect(nameToSave(empty, "Terminal")).toBeNull();
	});

	test("the name it opened with is not sent, and another is sent cleaned", () => {
		expect(nameToSave(" Terminal ", "Terminal")).toBeNull();
		expect(nameToSave("  dev   server ", "Terminal")).toBe("dev server");
		// After a save that may have run, the name it opened with is sent as any other.
		expect(nameToSave("Terminal", null)).toBe("Terminal");
	});

	test("a save that was never sent was not saved, and one that got no answer may have been", () => {
		expect(renameProblem("Not connected to Timber.")).toBe("The name was not saved: Not connected to Timber.");
		expect(renameProblem(writeUnknown("Not connected to Timber."))).toStartWith("The name may not have been saved. Timber did not say how it ended");
	});
});

describe("the rename sheet (issue 1493)", () => {
	const engine = { renameTerminal: async () => null };
	const draw = (name: string, connected: boolean) => renderToStaticMarkup(createElement(RenameSheet, { engine, session: session("1", name, "a"), connected, onClose: () => {} }));

	test("holds the session's name, with Save on while connected", () => {
		const markup = draw("dev server", true);
		expect(markup).toContain('value="dev server"');
		expect(markup).not.toContain("disabled");
	});

	test("turns Save off, with the reason, with no connection or no name", () => {
		expect(draw("dev server", false)).toContain("Not connected to Timber, so the name cannot be saved.");
		expect(draw("", true)).toContain("A name cannot be empty.");
		expect(draw("dev server", false)).toMatch(/data-action="rename" disabled=""/);
	});
});
