import { describe, expect, test } from "bun:test";
import { createEventHub } from "../src/bun/event-hub";
import { type RepositoryFetch } from "../src/shared/git-fetch";
import { emptySettings } from "../src/shared/settings";
import { sidebarStateOf } from "../src/shared/sidebar-state";

const fetchStatus: RepositoryFetch = { repository: "/r", fetching: true, lastFetched: null, failure: null };
const sidebar = sidebarStateOf(emptySettings());

function recorder() {
	const window: unknown[][] = [];
	const phones: unknown[][] = [];
	const warnings: string[] = [];
	const hub = createEventHub({
		window: (name, wire) => void window.push([name, wire]),
		phones: (name, data) => void phones.push([name, data]),
		warn: message => void warnings.push(message),
	});
	return { hub, window, phones, warnings };
}

describe("event hub (issue 1034)", () => {
	test("sends each event to the audience its map entry names", () => {
		const { hub, window, phones, warnings } = recorder();
		hub.tell("timberChanged", {});
		hub.tell("repositoryChanged", { path: "/r/one" });
		hub.tell("fetchChanged", fetchStatus);
		hub.tell("sidebarChanged", sidebar);
		hub.tell("pullRequestsChanged", { repository: "/r/one" });
		hub.tellPhone("pullRequestsChanged", { repository: "/r/two" });
		hub.tellPhone("agentsChanged", {});
		hub.tellWindow("botsChanged", { repository: "/r/three" });
		expect(window).toEqual([
			["timberChanged", {}],
			["repositoryChanged", { path: "/r/one" }],
			["fetchChanged", fetchStatus],
			["sidebarChanged", sidebar],
			["pullRequestsChanged", { repository: "/r/one" }],
			["botsChanged", { repository: "/r/three" }],
		]);
		expect(phones).toEqual([
			["repositoryChanged", { path: "/r/one" }],
			["fetchChanged", fetchStatus],
			["sidebarChanged", sidebar],
			["pullRequestsChanged", { repository: "/r/one" }],
			["pullRequestsChanged", { repository: "/r/two" }],
			["agentsChanged", {}],
		]);
		expect(warnings).toEqual([]);
	});

	test("a failure on the window never stops the phones, and logs no payload", () => {
		const phones: unknown[][] = [];
		const warnings: string[] = [];
		const hub = createEventHub({
			window: () => { throw new Error("no window"); },
			phones: (name, data) => void phones.push([name, data]),
			warn: message => void warnings.push(message),
		});
		expect(() => hub.tell("repositoryChanged", { path: "/secret/repo" })).not.toThrow();
		expect(phones).toEqual([["repositoryChanged", { path: "/secret/repo" }]]);
		expect(warnings).toEqual(["Could not report repositoryChanged to the window: no window"]);
	});

	test("a failure on the phones never stops the window, and logs no payload", () => {
		const window: unknown[][] = [];
		const warnings: string[] = [];
		const hub = createEventHub({
			window: (name, wire) => void window.push([name, wire]),
			phones: () => { throw new Error("socket closed"); },
			warn: message => void warnings.push(message),
		});
		expect(() => hub.tell("repositoryChanged", { path: "/secret/repo" })).not.toThrow();
		expect(() => hub.tellPhone("noticeCleared", { session: "secret-session" })).not.toThrow();
		expect(window).toEqual([["repositoryChanged", { path: "/secret/repo" }]]);
		expect(warnings).toEqual([
			"Could not pass repositoryChanged on to the phones: socket closed",
			"Could not pass noticeCleared on to the phones: socket closed",
		]);
	});
});
