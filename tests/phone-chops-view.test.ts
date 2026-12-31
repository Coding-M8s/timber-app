import { describe, expect, test } from "bun:test";
import { PROMPT_WAITS_WARNING } from "../src/mainview/chop-format";
import { chopsPanelModel } from "../src/mainview/chops-panel-format";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { NEW_AGENT, firstPlace } from "../src/phone/agent-places";
import { CHOPS_OFF, chopNotes, chopsView, promptPlaces, readChops, runShownChop } from "../src/phone/chops-view";
import { moreButton, viewRows } from "../src/phone/worktree-views";
import type { ChopOptions, ListedChop } from "../src/shared/chops";
import type { TerminalSession } from "../src/shared/terminal";

const chop = (name: string, change: Partial<ListedChop> = {}): ListedChop => ({ name, kind: "command", text: `run ${name}`, description: "", agent: null, source: "personal-every", sound: null, ...change });
const options = (change: Partial<ChopOptions> = {}): ChopOptions => ({ use: true, arrangement: { favorites: [], rest: [] }, newAgent: { name: "Claude Code", reason: null }, ...change });
const list = (chops: ListedChop[]) => ({ outcome: "listed" as const, file: { state: "read" as const }, path: "/r/.timber/chops.json", chops, overridden: [] });
const agent = (id: string, change: Partial<TerminalSession> = {}) => ({ id, kind: "agent", name: `Agent ${id}`, repository: "/r", worktree: "w", path: "/w", state: { kind: "running" }, status: null, children: [], ...change }) as unknown as TerminalSession;
const blocked = { status: { state: "blocked" } } as unknown as Partial<TerminalSession>;

describe("the Views sheet (issue 916)", () => {
	test("lists the side panel's views the phone has, in its order and words", () => {
		expect(viewRows().map(row => [row.id, row.label])).toEqual([["files", "Files"], ["changes", "Changes"], ["chops", "Chops"], ["bots", "Bots"], ["workflows", "Workflows"], ["containers", "Containers"]]);
	});

	test("the button says More, and the name of a view that has no tab while it shows", () => {
		for (const tab of ["sessions", "changes", "files", "pull-request"] as const) expect(moreButton(tab)).toEqual({ label: "More", shown: false });
		expect(moreButton("chops")).toEqual({ label: "Chops", shown: true });
		expect(moreButton("workflows")).toEqual({ label: "Workflows", shown: true });
	});
});

describe("the Chops view (issue 916)", () => {
	test("has the groups and the order of the desktop's panel, for the same settings", async () => {
		const engine = createMockEngine(sampleRepositories);
		const timber = sampleRepositories.find(repository => repository.name === "timber")!;
		const until = async (ready: () => boolean) => {
			for (let round = 0; round < 200 && !ready(); round += 1) await Bun.sleep(10);
			expect(ready()).toBe(true);
		};
		const personal = (name: string, repository: string | null) => ({ name, kind: "command" as const, text: `run ${name}`, description: "", agent: null, repository, sound: null });
		await engine.savePreferences({ chops: [personal("Every", null), personal("Here", timber.path)], chopOrder: { [timber.path]: { favorites: ["Dev server", "Review the diff"], rest: ["Every", "Test"] } } });
		const store = createAppStore(engine);
		store.start();
		await until(() => store.getState().loaded);
		store.select(timber.worktrees[0]!.id);
		await store.readChops(timber.path);
		await until(() => chopsPanelModel(store.getState(), null, "").rows.length > 0);
		const read = await readChops(engine, timber.path);
		for (const kind of ["command", "prompt"] as const) {
			const desktop = chopsPanelModel(store.getState(), null, "");
			const phone = chopsView(read, kind);
			if (phone.shows !== "chops") throw new Error("The chops were not listed.");
			expect(phone.groups.flatMap(group => group.rows.map(row => [row.chop.name, group.heading === "Favorites"]))).toEqual(desktop.rows.filter(row => row.chop.kind === kind).map(row => [row.chop.name, row.favorite]));
			expect(Object.fromEntries(phone.kinds.map(each => [each.kind, each.count]))).toEqual(desktop.counts);
		}
		const commands = chopsView(read, "command");
		expect(commands.shows === "chops" && commands.groups.map(group => [group.heading, group.rows.map(row => row.chop.name)])).toEqual([["Favorites", ["Dev server"]], ["Other chops", ["Every", "Test", "Here"]]]);
	});

	test("with no favorite of the kind there is one group with no heading, and a row says the description or the text's first line", () => {
		const view = chopsView({ list: list([chop("A", { text: "\none\ntwo" }), chop("B", { description: "Does B" })]), options: options() } as never, "command");
		expect(view).toMatchObject({ shows: "chops", groups: [{ heading: null, rows: [{ detail: "one" }, { detail: "Does B" }] }], empty: null });
	});

	test("says why there is nothing: chops off, not listed, none yet, none of the kind, and a damaged file", () => {
		const view = (chops: ListedChop[], change: Partial<ChopOptions> = {}) => chopsView({ list: list(chops), options: options(change) }, "prompt");
		expect(view([chop("A")], { use: false })).toEqual({ shows: "note", text: CHOPS_OFF, problem: false });
		expect(chopsView({ list: { outcome: "not-listed", message: "Gone." }, options: null }, "command")).toEqual({ shows: "note", text: "Gone.", problem: true });
		expect(view([])).toMatchObject({ empty: expect.stringContaining("None yet. Make one on the desktop.") });
		expect(view([chop("A")])).toMatchObject({ empty: "No prompts yet. Make one on the desktop." });
		expect(chopsView({ list: { ...list([]), file: { state: "damaged", message: "It is not JSON." } }, options: options() }, "command")).toMatchObject({ fileProblem: expect.stringContaining("It is not JSON.") });
	});

	test("a chop from the repository says whose text it is, and a personal one does not", () => {
		expect(chopNotes(chop("A", { description: "Does A" }), "/r/chops")).toEqual(["Does A"]);
		expect(chopNotes(chop("A", { source: "repository-file" }), "/r/chops")).toEqual([expect.stringContaining("/r/chops, which anyone who can change the repository can change")]);
	});
});

describe("where a prompt goes (issue 916)", () => {
	const prompt = chop("Ask", { kind: "prompt" });
	const places = (sessions: TerminalSession[], first: string | null, tapped: string | null = null, change: Partial<ChopOptions> = {}, asked = prompt) => promptPlaces(asked, sessions, "w", options(change), first, tapped);

	test("opens on the desktop's own choice: a new agent, the only one, or none when the person must choose", () => {
		expect(firstPlace([], "w")).toBe(NEW_AGENT);
		expect(firstPlace([agent("1")], "w")).toBe("1");
		expect(firstPlace([agent("1"), agent("2")], "w")).toBeNull();
		expect(firstPlace([agent("1", blocked)], "w")).toBeNull();
		expect(places([], NEW_AGENT)).toEqual({ choices: [{ id: NEW_AGENT, label: "A new Claude Code", blocked: null }], chosen: NEW_AGENT, blocker: null, warning: null });
		expect(places([agent("1"), agent("2")], null)).toMatchObject({ chosen: null, blocker: "Choose where the prompt goes." });
	});

	test("an agent that ends or starts to wait while the sheet is open is not sent to, nor replaced by another, without a tap", () => {
		expect(places([agent("1", blocked)], "1")).toMatchObject({ chosen: null, blocker: "Choose where the prompt goes." });
		expect(places([], "1")).toMatchObject({ chosen: null });
		expect(places([agent("2")], "1", "1")).toMatchObject({ chosen: null });
		expect(places([agent("1", blocked)], "1", "1")).toMatchObject({ chosen: "1", blocker: null, warning: PROMPT_WAITS_WARNING });
	});

	test("with no default agent a new one is off and says why, unless the chop names its own; a running agent still works", () => {
		const none = { newAgent: { name: null, reason: "No agent is saved in Settings, Agents." } };
		expect(places([], NEW_AGENT, null, none)).toMatchObject({ chosen: null, blocker: "No agent is saved in Settings, Agents." });
		expect(places([agent("1")], "1", null, none)).toMatchObject({ chosen: "1", blocker: null });
		expect(places([], NEW_AGENT, null, none, { ...prompt, agent: "Codex" })).toMatchObject({ chosen: NEW_AGENT, choices: [{ label: "A new Codex" }] });
	});
});

describe("running a chop as shown (issue 916)", () => {
	const place = { repository: "/r", worktree: "/w" };
	test("sends what was shown and the session, and reads every answer", async () => {
		const asked: unknown[] = [];
		const engine = (answer: unknown) => ({ runChop: async (request: unknown) => (asked.push(request), answer) }) as never;
		const prompt = chop("Ask", { kind: "prompt", agent: "Codex" });
		expect(await runShownChop(engine({ outcome: "opened", session: agent("1") }), place, chop("A"), null, "Claude Code")).toMatchObject({ outcome: "started" });
		expect(await runShownChop(engine({ outcome: "sent", session: agent("1") }), place, prompt, "1", "Claude Code")).toMatchObject({ outcome: "started" });
		expect(asked).toEqual([
			{ ...place, chop: "A", cols: 80, rows: 24, shown: { kind: "command", text: "run A", agent: null } },
			{ ...place, chop: "Ask", cols: 80, rows: 24, shown: { kind: "prompt", text: "run Ask", agent: "Codex" }, session: "1" },
		]);
		// The default agent is sent only where the sheet named it: a prompt with no agent of its own, in a new session.
		const open = chop("Open", { kind: "prompt" });
		for (const session of [null, "1"]) await runShownChop(engine({ outcome: "opened", session: agent("1") }), place, open, session, "Claude Code");
		expect(asked.slice(2)).toMatchObject([{ shown: { agent: null, newAgent: "Claude Code" } }, { session: "1", shown: { agent: null } }]);
		expect(asked[3]).not.toHaveProperty("shown.newAgent");
		expect(await runShownChop(engine({ outcome: "changed", chop: chop("A", { text: "new" }), message: "A changed." }), place, chop("A"), null, "Claude Code")).toMatchObject({ outcome: "changed", chop: { text: "new" } });
		expect(await runShownChop(engine({ outcome: "no-chop", message: "Gone." }), place, chop("A"), null, "Claude Code")).toEqual({ outcome: "not-started", message: "Gone." });
		expect(await runShownChop({ runChop: () => Promise.reject(new Error("No answer.")) }, place, chop("A"), null, "Claude Code")).toEqual({ outcome: "not-started", message: "No answer." });
	});
});
