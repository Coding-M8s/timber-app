import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_ROW_ARRANGEMENT } from "../src/shared/row-sort";
import type { AddHostRepositoryResult, HostFoldersResult } from "../src/shared/host-folders";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { OVERRIDDEN_WORDS, REMOVE_NOTE, addProblem, childPath, isListed, moreWords, removeOff, removeProblem, removeTitle, removeWarning, runningCount, samePath, withListed } from "../src/phone/repository-words";
import { CLEAN_UP_NOT_CONNECTED } from "../src/phone/clean-up";
import { type HostListing, createAdder, asksAgain, createHostAsker, listingOf } from "../src/phone/use-host-folders";
import { AddRepositoryBody, type AddRepositoryBodyProps } from "../src/phone/screens/AddRepositoryScreen";
import { ColorSheet, REMOVE_NOT_LOADED } from "../src/phone/screens/ColorSheet";
import { RemoveConfirmSheet, RemoveRepositoryHost } from "../src/phone/screens/RemoveRepositorySheet";
import type { PressedPart } from "../src/phone/press";
import { PERMISSION_REFUSED } from "../src/shared/phone/settings";
import { emptyGroups } from "../src/shared/repository-groups";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";
import type { PhoneEngine } from "../src/shared/phone/methods";
import type { TerminalSession } from "../src/shared/terminal";

/**
 * Add repository and Remove repository on the phone (issue 914): the pure words and paths, the screen's body as it first
 * draws in each state, the asker that drops a late answer, the adder, and the last row of a repository's sheet with the
 * sheet that asks first.
 * What happens over time in a page is in ./phone-repositories-browser.test.ts.
 */

const ignore = () => {};
const repository = sampleRepositories[0]!;
const listed = (path: string, folders: { name: string; repository: boolean }[], rest: Partial<Extract<HostFoldersResult, { outcome: "listed" }>> = {}): HostFoldersResult => ({ outcome: "listed", path, parent: null, folders, more: 0, ...rest });
const session = (repositoryPath: string, kind: "running" | "exited"): TerminalSession => ({ repository: repositoryPath, state: kind === "running" ? { kind: "running" } : { kind: "exited", code: 0 } }) as unknown as TerminalSession;

describe("paths and words", () => {
	test("a child's path is the listed path, a slash, and the name, and two paths are one folder when only a slash at the end differs", () => {
		expect(childPath("/home/ana", "app")).toBe("/home/ana/app");
		expect(childPath("/home/ana/", "app")).toBe("/home/ana/app");
		expect(childPath("/", "home")).toBe("/home");
		expect(samePath("/home/ana/app", "/home/ana/app/")).toBe(true);
		expect(samePath("/home/ana/app", "/home/ana/apps")).toBe(false);
		expect(isListed([{ path: "/home/ana/app" }], "/home/ana/app/")).toBe(true);
		expect(isListed([{ path: "/home/ana/app" }], "/home/ana")).toBe(false);
		expect(isListed(null, "/home/ana/app")).toBe(false);
	});

	test("a repository is put in a list that was read, once, and a list not read stays unread", () => {
		const other = { ...repository, path: "/x/other", name: "other" };
		expect(withListed([repository], other)).toEqual([repository, other]);
		expect(withListed([repository, other], other)).toEqual([repository, other]);
		expect(withListed(null, other)).toBeNull();
	});

	test("every add that did not add says why in plain words, and an added one says nothing", () => {
		const said = (result: AddHostRepositoryResult) => addProblem(result, "notes");
		expect(said({ outcome: "added", repository })).toBeNull();
		expect(said({ outcome: "already-listed", repository: "/x" })).toBe("notes is already in your list.");
		expect(said({ outcome: "not-a-repository", folder: "/x" })).toContain("notes is not the main folder of a Git repository");
		expect(said({ outcome: "cancelled" })).toBe("Nothing was added.");
		expect(said({ outcome: "overridden" })).toBe(OVERRIDDEN_WORDS);
		expect(OVERRIDDEN_WORDS).toContain("TIMBER_APP_REPOS");
		for (const outcome of ["failed", "outside", "missing"] as const) expect(said({ outcome, message: `because ${outcome}` })).toBe(`because ${outcome}`);
	});

	test("a removal that did not remove says why, and the title, the note, and the warning are the words of the issue", () => {
		expect(removeProblem({ outcome: "removed" })).toBeNull();
		expect(removeProblem({ outcome: "overridden" })).toBe(OVERRIDDEN_WORDS);
		expect(removeProblem({ outcome: "failed", message: "This is off on the desktop." })).toBe("This is off on the desktop.");
		expect(removeTitle("timber")).toBe("Remove timber?");
		expect(REMOVE_NOTE).toBe("Only Timber's list changes. No file is deleted.");
		expect(removeWarning(0)).toBeNull();
		expect(removeWarning(1)).toBe("1 session runs here. Removing the repository ends it.");
		expect(removeWarning(3)).toBe("3 sessions run here. Removing the repository ends them.");
		expect(moreWords(1)).toBe("1 more folder is not shown.");
		expect(moreWords(12)).toBe("12 more folders are not shown.");
	});

	test("only running sessions of that repository count", () => {
		const sessions = [session("/a", "running"), session("/a", "exited"), session("/a", "running"), session("/b", "running")];
		expect([runningCount(sessions, "/a"), runningCount(sessions, "/b"), runningCount(sessions, "/c")]).toEqual([2, 1, 0]);
	});

	test("removing is off while the desktop cannot be asked or does not allow it, and not while that is unknown", () => {
		const allowed = { conflicts: false, edit: false, repositories: true, issues: false, removal: false };
		expect(removeOff(allowed, true)).toBeNull();
		expect(removeOff(null, true)).toBeNull();
		expect(removeOff({ ...allowed, repositories: false }, true)).toBe(PERMISSION_REFUSED.repositories);
		expect(removeOff(allowed, false)).toContain("Not connected to Timber");
	});

	test("a folder is asked for again once the phone is back or allowed again, unless a listing shows", () => {
		const on = { status: "connected", allowed: true } as const;
		const away = { status: "not-connected", allowed: true } as const;
		const off = { status: "connected", allowed: false } as const;
		for (const phase of ["loading", "failed"] as const) {
			expect([asksAgain(away, on, phase), asksAgain(off, on, phase)]).toEqual([true, true]);
			expect([asksAgain(on, away, phase), asksAgain(on, off, phase), asksAgain(on, on, phase), asksAgain({ ...on, allowed: null }, on, phase)]).toEqual([false, false, false, false]);
		}
		expect([asksAgain(away, on, "listed"), asksAgain(off, on, "listed")]).toEqual([false, false]);
	});

	test("a listing result becomes a state: a listing, or why there is none", () => {
		expect(listingOf(listed("/h", []))).toMatchObject({ phase: "listed" });
		for (const outcome of ["outside", "missing", "failed"] as const) expect(listingOf({ outcome, message: "m" })).toEqual({ phase: "failed", message: "m" });
	});
});

describe("the asker and the adder", () => {
	const deferred = () => {
		let resolve!: (value: HostFoldersResult) => void;
		let reject!: (error: Error) => void;
		const promise = new Promise<HostFoldersResult>((yes, no) => {
			resolve = yes;
			reject = no;
		});
		return { promise, resolve, reject };
	};
	const settle = async () => {
		for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
	};

	test("a late answer for an older folder is dropped, and the newest folder shows", async () => {
		const answers = new Map<string | null, ReturnType<typeof deferred>>([[null, deferred()], ["/h/a", deferred()]]);
		const shown: HostListing[] = [];
		const asker = createHostAsker({ listHostFolders: ({ path }) => answers.get(path)!.promise }, state => shown.push(state));
		asker.ask(null);
		asker.ask("/h/a");
		answers.get("/h/a")!.resolve(listed("/h/a", []));
		await settle();
		answers.get(null)!.resolve(listed("/h", [{ name: "a", repository: false }]));
		await settle();
		expect(shown.map(state => state.phase)).toEqual(["loading", "loading", "listed"]);
		expect(shown[2]).toMatchObject({ listing: { path: "/h/a" } });
	});

	test("a call that throws shows its message, unless a newer ask came", async () => {
		const first = deferred();
		const shown: HostListing[] = [];
		createHostAsker({ listHostFolders: () => first.promise }, state => shown.push(state)).ask(null);
		first.reject(new Error("The desktop did not answer in time."));
		await settle();
		expect(shown).toEqual([{ phase: "loading" }, { phase: "failed", message: "The desktop did not answer in time." }]);
	});

	test("one add runs at a time, an added one hands on the repository, and every other answer or a throw says why", async () => {
		const events: string[] = [];
		let release!: (result: AddHostRepositoryResult) => void;
		let calls = 0;
		const engine = { addRepositoryFolder: () => {
			calls += 1;
			return new Promise<AddHostRepositoryResult>(done => {
				release = done;
			});
		} } as unknown as PhoneEngine;
		const adder = createAdder(engine, { onAdding: folder => events.push(`adding ${folder}`), onProblem: problem => events.push(`problem ${problem}`), onAdded: added => events.push(`added ${added.name}`) });
		const first = adder.add("/h/a", "a");
		await adder.add("/h/b", "b");
		expect(calls).toBe(1);
		release({ outcome: "added", repository });
		await first;
		expect(events).toEqual(["adding /h/a", "problem null", `added ${repository.name}`, "adding null"]);
		const refused = createAdder({ addRepositoryFolder: async () => ({ outcome: "overridden" }) } as unknown as PhoneEngine, { onAdding: ignore, onProblem: problem => events.push(`problem ${problem}`), onAdded: ignore });
		events.length = 0;
		await refused.add("/h/a", "a");
		expect(events).toEqual(["problem null", `problem ${OVERRIDDEN_WORDS}`]);
		const thrown = createAdder({ addRepositoryFolder: async () => { throw new Error("Not connected."); } } as unknown as PhoneEngine, { onAdding: ignore, onProblem: problem => events.push(`problem ${problem}`), onAdded: ignore });
		events.length = 0;
		await thrown.add("/h/a", "a");
		expect(events).toEqual(["problem null", "problem Not connected."]);
	});
});

describe("the Add repository screen's body", () => {
	const body = (props: Partial<AddRepositoryBodyProps>) =>
		renderToStaticMarkup(<AddRepositoryBody state={{ phase: "loading" }} asked={null} repositories={[]} adding={null} problem={null} onOpen={ignore} onAdd={ignore} {...props} />);
	const state = (result: HostFoldersResult): HostListing => listingOf(result);

	test("loading says so, and nothing else", () => {
		expect(body({})).toContain("Loading…");
		expect(body({})).not.toContain("data-action");
	});

	test("a listing shows the path, no Up at home, a row for each folder, the mark and Add beside it for a repository, and Added for a listed one", () => {
		const markup = body({
			state: state(listed("/home/ana", [{ name: "app", repository: true }, { name: "docs", repository: true }, { name: "notes", repository: false }])),
			repositories: [{ ...repository, path: "/home/ana/docs" }],
		});
		expect(markup).toContain('data-host-path="/home/ana"');
		expect(markup).not.toContain('data-action="up"');
		expect(markup.match(/class="row host-folder-open"/g)).toHaveLength(3);
		expect(markup.match(/data-mark="repository">Git repository</g)).toHaveLength(2);
		expect(markup.match(/data-action="add"/g)).toHaveLength(1);
		expect(markup).toContain('aria-label="Add app"');
		expect(markup).toContain('data-added="true">Added<');
		// The Add button stands beside the row's button, not inside it.
		expect(markup).toMatch(/<\/button><button type="button" class="host-folder-add"/);
		expect(markup).not.toContain("No folders here.");
	});

	test("a folder inside the home folder has Up, a cut list says how many more, and an empty one says so", () => {
		const cut = body({ state: state(listed("/home/ana/code", [{ name: "a", repository: false }], { parent: "/home/ana", more: 4 })) });
		expect(cut).toContain('data-action="up"');
		expect(cut).toContain("4 more folders are not shown.");
		expect(body({ state: state(listed("/home/ana/code", [], { parent: "/home/ana" })) })).toContain("No folders here.");
	});

	test("an add that runs says Adding… and turns every Add off; one that did not add says why as an alert", () => {
		const markup = body({ state: state(listed("/h", [{ name: "a", repository: true }, { name: "b", repository: true }])), adding: "/h/a", problem: "Nothing was added." });
		expect(markup).toContain("Adding…");
		expect(markup.match(/class="host-folder-add" data-action="add" aria-label="Add [ab]" disabled=""/g)).toHaveLength(2);
		expect(markup).toContain('role="alert" data-problem="add">Nothing was added.');
	});

	test("off shows only where to allow it; a failure shows Try again, and Home folder when not at home", () => {
		const off = body({ state: { phase: "off", message: PERMISSION_REFUSED.repositories }, asked: "/h/a" });
		expect(off).toContain(`role="alert" data-problem="off">${PERMISSION_REFUSED.repositories}`);
		expect(off).not.toContain("data-action");
		const failed = body({ state: { phase: "failed", message: "There is no such folder." }, asked: "/h/a" });
		expect(failed).toContain('data-action="try-again"');
		expect(failed).toContain('data-action="home"');
		expect(body({ state: { phase: "failed", message: "x" }, asked: null })).not.toContain('data-action="home"');
	});
});

describe("Remove repository in a repository's sheet", () => {
	const engine = {} as PhoneEngine;
	const sheet = (part: PressedPart, connected = true, running = false) => renderToStaticMarkup(
		<ColorSheet part={part} tags={DEFAULT_TAGS} sidebarTags={emptySidebarTags()} engine={engine} connected={connected} pullRequests={undefined} onCleanUp={ignore} onRemove={ignore} onClose={ignore}
			move={{ list: { repositories: [repository], tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups: emptyGroups(), folded: [] }, running, problem: null, onMove: ignore, onDismiss: ignore }} />);
	const row = (markup: string) => /<button[^>]*data-action="remove-repository"[^>]*>/.exec(markup)?.[0] ?? null;

	test("it is the last row, after Move down, and also there for an unavailable repository", () => {
		const markup = sheet({ kind: "repository", repository });
		expect(markup.indexOf('data-action="remove-repository"')).toBeGreaterThan(markup.indexOf('data-move-step="down"'));
		expect(markup.slice(markup.indexOf('data-action="remove-repository"')).match(/<button/g)).toHaveLength(1);
		expect(row(markup)).toContain('aria-disabled="false"');
		expect(row(sheet({ kind: "repository", repository: { ...repository, available: false, worktrees: [] } }))).not.toBeNull();
	});

	test("is off and says why when its confirm sheet did not load (issue 1635)", () => {
		const markup = renderToStaticMarkup(
			<ColorSheet part={{ kind: "repository", repository }} tags={DEFAULT_TAGS} sidebarTags={emptySidebarTags()} engine={engine} connected pullRequests={undefined} onCleanUp={ignore} onRemove={ignore} removeFailed onClose={ignore}
				move={{ list: { repositories: [repository], tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups: emptyGroups(), folded: [] }, running: false, problem: null, onMove: ignore, onDismiss: ignore }} />);
		expect(row(markup)).toContain('aria-disabled="true"');
		expect(markup).toContain(REMOVE_NOT_LOADED);
	});

	const cleanUp = (markup: string) => /<button[^>]*data-action="clean-up-merged"[^>]*>/.exec(markup)?.[0] ?? null;

	test("Clean up merged is above it, only in a repository's sheet, and off with its reason without an engine", () => {
		const markup = sheet({ kind: "repository", repository });
		expect(cleanUp(markup)).not.toBeNull();
		expect(markup.indexOf('data-action="clean-up-merged"')).toBeLessThan(markup.indexOf('data-action="remove-repository"'));
		const offline = renderToStaticMarkup(
			<ColorSheet part={{ kind: "repository", repository }} tags={DEFAULT_TAGS} sidebarTags={emptySidebarTags()} engine={null} connected={false} pullRequests={undefined} onCleanUp={ignore} onRemove={ignore} onClose={ignore}
				move={{ list: { repositories: [repository], tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups: emptyGroups(), folded: [] }, running: false, problem: null, onMove: ignore, onDismiss: ignore }} />);
		expect(cleanUp(offline)).toContain('aria-disabled="true"');
		expect(offline).toContain(CLEAN_UP_NOT_CONNECTED);
		expect(cleanUp(sheet({ kind: "worktree", repository, worktree: repository.worktrees[0]! }))).toBeNull();
		expect(cleanUp(sheet({ kind: "group", group: { id: "g1", name: "Work" } }))).toBeNull();
	});

	test("a worktree's and a group's sheet have none", () => {
		expect(row(sheet({ kind: "worktree", repository, worktree: repository.worktrees[0]! }))).toBeNull();
		expect(row(sheet({ kind: "group", group: { id: "g1", name: "Work" } }))).toBeNull();
	});

	test("it waits while a move runs, and is off with the reason while the desktop cannot be asked", () => {
		expect(row(sheet({ kind: "repository", repository }, true, true))).toContain('aria-disabled="true"');
		const away = sheet({ kind: "repository", repository }, false);
		expect(row(away)).toContain('aria-disabled="true"');
		expect(away).toContain("Not connected to Timber, so nothing can be removed.");
	});

	test("the host asks first, with the path, and counts the sessions that run there", () => {
		const markup = renderToStaticMarkup(<RemoveRepositoryHost engine={engine} repository={repository} sessions={[session(repository.path, "running"), session("/b", "running")]} onClose={ignore} />);
		expect(markup).toContain('data-sheet="remove-repository"');
		expect(markup).toContain(repository.path);
		expect(markup).toContain("1 session runs here.");
	});

	const confirm = (rest: Partial<Parameters<typeof RemoveConfirmSheet>[0]> = {}) =>
		renderToStaticMarkup(<RemoveConfirmSheet repository={repository} count={0} running={false} problem={null} onRemove={ignore} onCancel={ignore} {...rest} />);

	test("the confirm sheet asks, says only the list changes, and has no warning when no session runs", () => {
		const markup = confirm();
		expect(markup).toContain(`aria-label="Remove ${repository.name}?"`);
		expect(markup).toContain("Only Timber&#x27;s list changes. No file is deleted.");
		expect(markup).not.toContain("data-warning");
		expect(markup).toContain(">Remove repository<");
	});

	test("running sessions bring a warning as an alert, one or many", () => {
		expect(confirm({ count: 1 })).toContain('role="alert" data-warning="sessions">1 session runs here. Removing the repository ends it.');
		expect(confirm({ count: 2 })).toContain("2 sessions run here. Removing the repository ends them.");
	});

	test("a refusal stays in the sheet, and while it runs both buttons wait and the first says Removing…", () => {
		expect(confirm({ problem: OVERRIDDEN_WORDS })).toContain(`role="alert" data-problem="remove-repository">${OVERRIDDEN_WORDS}`);
		const running = confirm({ running: true });
		expect(running).toContain("Removing…");
		expect(running.match(/disabled=""/g)).toHaveLength(2);
	});
});
