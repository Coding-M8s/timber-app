import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ContainersList } from "../src/mainview/components/ContainersList";
import { ContainersPanel } from "../src/phone/screens/ContainersPanel";
import type { ContainersState } from "../src/phone/use-containers";
import type { PhoneEngine } from "../src/shared/phone/methods";
import { mockContainer, sampleContainers } from "../src/mainview/engine/mock-ports";
import { createDemoEngine } from "../src/phone/demo-engine";
import { endingsOver, type Picked, UNKNOWN_EXPECTED, actionSheet, menuRows, phoneContainersModel, pickedContainers } from "../src/phone/containers-plan";
import { containerMenu } from "../src/mainview/containers-format";
import { type ContainersDesktop, type ContainersResult, placeContainers } from "../src/shared/containers";
import type { Worktree } from "../src/shared/model";
import { MAX_ACTED_CONTAINERS, TOO_MANY_CONTAINERS, containerActionPermission, readContainerActionParams, readContainersParams } from "../src/shared/phone/container-params";
import { PERMISSION_REFUSED } from "../src/shared/phone/settings";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { phoneTable } from "./support/engine-parts";

/*
 * Containers on a phone (issue 1621): what a phone may send, what the desktop
 * tells it besides, and what the window's list and words become there.
 */

const REPOSITORY = "/work/timber";
const worktree = (path: string, branch: string): Worktree => ({
	id: path, path, canonicalPath: path, branch, head: "abc", primary: path === REPOSITORY, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
});
const WORKTREES = [worktree(REPOSITORY, "main"), worktree(`${REPOSITORY}-worktrees/feat`, "feat")];
const containers = [
	mockContainer(REPOSITORY, "web", [[8080, 80]]),
	mockContainer(REPOSITORY, "database", [[5432, 5432]], { state: "exited", stopped: 2 }),
	mockContainer(null, "redisinsight", [[5540, 5540]]),
	mockContainer(null, "kept", [[6000, 6000]]),
	mockContainer("/gone", "old", [[6001, 6001]], { state: "exited", stopped: 3 }),
];
const read = (desktop: ContainersDesktop | null = { expected: ["kept"], windows: false }): ContainersResult => ({
	outcome: "read",
	...placeContainers(containers, WORKTREES, [], () => false),
	unread: [],
	...(desktop === null ? {} : { desktop }),
});
const model = (result: ContainersResult) => {
	const made = phoneContainersModel(result, { worktrees: WORKTREES, now: Date.now(), acting: {}, problems: {} });
	if (made.kind !== "listed") throw new Error(made.kind);
	return made;
};
const named = (picked: Picked, result: ContainersResult) => {
	const choice = pickedContainers(picked, result);
	return choice.ok ? choice.containers.map(container => container.name).sort() : choice.message;
};
const unlinked = (action: "stop" | "remove"): Picked => ({ action, target: { kind: "unlinked" } });
const idOf = (name: string) => containers.find(container => container.name.includes(name))!.id;

describe("what a phone may send", () => {
	const ids = [idOf("web")];

	test("a repository, one of four actions, and ids as Docker gives them, so never a name, an option, or a volume flag", () => {
		expect(readContainersParams({ repository: REPOSITORY })).toEqual({ repository: REPOSITORY });
		expect(readContainerActionParams({ repository: REPOSITORY, action: "remove", ids })).toEqual({ repository: REPOSITORY, action: "remove", ids });
		for (const refused of [
			{ repository: REPOSITORY, action: "rm", ids },
			{ repository: REPOSITORY, action: "remove", ids: [] },
			{ repository: REPOSITORY, action: "remove", ids: ["-v"] },
			{ repository: REPOSITORY, action: "remove", ids: [...ids, "--volumes"] },
			{ repository: REPOSITORY, action: "remove", ids: ["timber-web-1"] },
			{ repository: REPOSITORY, action: "remove", ids, volumes: true },
			{ repository: REPOSITORY, action: "stop", ids: Array.from({ length: MAX_ACTED_CONTAINERS + 1 }, () => ids[0]) },
		]) expect(() => readContainerActionParams(refused)).toThrow();
	});

	test("only Remove needs the removal permission", () => {
		expect(["start", "stop", "restart", "remove"].map(action => containerActionPermission({ repository: REPOSITORY, action, ids }))).toEqual([null, null, null, "removal"]);
		expect(PHONE_METHODS.actOnContainers.permissionOf).toBe(containerActionPermission);
	});
});

describe("what a phone's read is told besides", () => {
	const table = (answer: ContainersResult) => phoneTable({
		readContainers: async (_request, by) => (by === "phone" ? answer : { outcome: "hidden" }),
		expectedContainers: async () => ["kept"],
		windows: true,
	});

	test("the Expected names and whether the desktop runs Windows, on an answer of its own", async () => {
		const answer = read(null);
		expect(await table(answer).readContainers({ repository: REPOSITORY })).toEqual({ ...answer, desktop: { expected: ["kept"], windows: true } } as ContainersResult);
		// The window may be answered with the same read, so it is left as it was.
		expect("desktop" in answer).toBe(false);
	});

	test("nothing more when nothing was read", async () => {
		const answer: ContainersResult = { outcome: "unavailable", problem: "stopped", message: "Docker is not running." };
		expect(await table(answer).readContainers({ repository: REPOSITORY })).toEqual(answer);
	});
});

describe("the list on a phone", () => {
	test("no port opens or copies, as its default address is the desktop's own", () => {
		const { groups } = model(read());
		const web = groups[0]!.rows.find(row => row.running)!;
		expect(web.ports.map(port => port.address)).toEqual([null]);
		expect(containerMenu(web, groups[0]!.path).map(entry => entry.label)).toEqual(["Stop", "Restart", "Copy container name", "Remove"]);
		const html = renderToStaticMarkup(<ContainersList model={model(read())} onOpen={() => {}} onMenu={() => {}} onRun={() => {}} menuOf={null} onDismiss={() => {}} headingMore />);
		expect(html).toContain('<span class="containers-port" title="Port 8080">8080</span>');
		// No mark is made or taken back from a phone, and a heading has ⋯ besides its one press.
		expect(html).toContain("<h4>Expected</h4>");
		expect(html).not.toContain(">Expected</button>");
		expect(html).not.toContain(">Undo</button>");
		expect(html).toContain(`aria-label="Actions for timber"`);
	});

	test("an action on all unlinked containers leaves out those marked Expected on the desktop", () => {
		expect(named(unlinked("stop"), read())).toEqual(["redisinsight"]);
		expect(named(unlinked("stop"), read({ expected: [], windows: false }))).toEqual(["kept", "redisinsight"]);
		expect(named(unlinked("remove"), read({ expected: [containers[4]!.name], windows: false }))).toBe("No stopped container is left to remove. A running one is stopped first.");
	});

	test("none of them is taken on a Windows desktop, or when the desktop did not say what is Expected", () => {
		expect(model(read({ expected: [], windows: true })).menu.every(entry => entry.disabled === true)).toBe(true);
		expect(named(unlinked("stop"), read({ expected: [], windows: true }))).toContain("Not on Windows yet");
		expect(model(read(null)).menu).toEqual([]);
		expect(named(unlinked("stop"), read(null))).toBe(UNKNOWN_EXPECTED);
	});

	test("a menu's rows say why they are off, Remove too while the permission is", () => {
		const { groups } = model(read());
		const [database, web] = ["database", "web"].map(name => groups[0]!.rows.find(row => row.title === name)!);
		expect(menuRows(containerMenu(web!, REPOSITORY), true).find(row => row.id === "Remove")!.blocker).toBe("Stop it first");
		expect(menuRows(containerMenu(database!, REPOSITORY), true).map(row => row.blocker)).toEqual([null, null, null]);
		expect(menuRows(containerMenu(database!, REPOSITORY), false).map(row => [row.id, row.blocker])).toEqual([["Start", null], ["Copy container name", null], ["Remove…", PERMISSION_REFUSED.removal]]);
	});

	test("the sheet shows the window's words and the exact command before anything runs", () => {
		const id = idOf("database");
		const picked: Picked = { action: "remove", target: { kind: "container", id } };
		const sheet = actionSheet(picked, pickedContainers(picked, read()), WORKTREES, true);
		expect(sheet).toMatchObject({
			title: `Remove ${containers[1]!.name}`,
			notes: ["Volumes are kept: no action here removes one. What a container wrote outside a volume is lost."],
			command: `docker rm ${id}`,
			blocker: null,
			runLabel: "Remove 1 container",
			danger: true,
		});
		expect(actionSheet(picked, pickedContainers(picked, read()), WORKTREES, false).blocker).toBe(PERMISSION_REFUSED.removal);
		expect(actionSheet(picked, null, WORKTREES, true)).toMatchObject({ command: null, blocker: "Reading the containers" });
		const many: Picked = { action: "stop", containers: Array.from({ length: MAX_ACTED_CONTAINERS + 1 }, (_, at) => ({ id: at.toString(16).padStart(12, "0"), name: `c${at}`, group: REPOSITORY })) };
		expect(actionSheet(many, pickedContainers(many, undefined), WORKTREES, true)).toMatchObject({ title: "Stop the containers of timber", blocker: TOO_MANY_CONTAINERS });
	});
});

test("the demo lists the mock's containers, none marked Expected, and its actions change them", async () => {
	const engine = await createDemoEngine();
	const answer = await engine.readContainers({ repository: REPOSITORY });
	if (answer.outcome !== "read") throw new Error(answer.outcome);
	expect(answer.desktop).toEqual({ expected: [], windows: false });
	const listed = [...answer.worktrees.flatMap(each => each.containers), ...answer.strays];
	expect(listed.map(container => container.name).sort()).toEqual(sampleContainers.map(container => container.name).sort());
	const running = listed.find(container => container.state === "running")!;
	expect(await engine.actOnContainers({ repository: REPOSITORY, action: "stop", ids: [running.id] })).toMatchObject({ outcome: "ran", done: [running.id] });
	const after = await engine.readContainers({ repository: REPOSITORY });
	if (after.outcome !== "read") throw new Error(after.outcome);
	expect([...after.worktrees.flatMap(each => each.containers), ...after.strays].find(container => container.id === running.id)!.state).toBe("exited");
});

describe("when a row stops saying what it is doing", () => {
	const endings = [{ at: 1 }, { at: 2 }];

	test("a read asked before the action ended releases nothing", () => {
		expect(endingsOver(endings, 0, null)).toEqual([]);
		expect(endingsOver(endings, null, null)).toEqual([]);
		expect(endingsOver(endings, 0, 0)).toEqual([]);
	});

	test("a read asked after it releases what had ended by then", () => {
		expect(endingsOver(endings, 1, null)).toEqual([{ at: 1 }]);
		expect(endingsOver(endings, 2, null)).toEqual(endings);
	});

	test("so does a read asked after it that failed", () => {
		expect(endingsOver(endings, 0, 2)).toEqual(endings);
	});
});

describe("the view's panel", () => {
	const panel = (state: Partial<ContainersState["read"]>) => {
		const containers: ContainersState = {
			read: { result: null, problem: null, reading: false, ...state }, containerActions: {}, containerProblems: {},
			load: () => {}, act: () => {}, dismiss: () => {}, connected: true, scrollTop: { current: 0 },
		};
		return renderToStaticMarkup(<ContainersPanel engine={{} as PhoneEngine} repository="/work/shop" worktrees={[]} containers={containers} removal clipboard={undefined} />);
	};

	test("says it is reading until the first answer", () => {
		expect(panel({ reading: true })).toContain("Reading the containers");
	});

	test("says why a read failed, in place of the reading line", () => {
		const html = panel({ problem: "Timber did not answer in time." });
		expect(html).toContain("Timber did not answer in time.");
		expect(html).not.toContain("Reading the containers");
	});

	test("says what the desktop could not read", () => {
		const answer: ContainersResult = { outcome: "unavailable", problem: "stopped", message: "Docker is not running." };
		expect(panel({ result: { after: 0, answer } })).toContain("Docker is not running.");
	});

	test("draws the list", () => {
		const answer = read();
		expect(panel({ result: { after: 0, answer } })).toContain("data-container=");
	});
});
