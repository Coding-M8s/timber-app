import { describe, expect, test } from "bun:test";
import {
	WATCH_AGENT_ASK, WATCH_FINDINGS_LIMIT, WATCH_MESSAGE_LIMIT, type WatchSeen, destinationsOf, freshFindings, readKeptIds, readWatch, readWatchOutput, readWatchRecords,
	reportedOf, watchAgentPrompt, watchInput, watchMessages, watchText, withRemembered,
} from "../src/shared/watch";

// Built so this file never holds a token kind literally, as src/shared/slack.ts does.
const BOT_TOKEN = `${["xo", "xb-"].join("")}1-2-secretbot`;

const times = { minutes: [0], hours: [9], days: [1], months: [1], weekdays: [1] };
const block = { timezone: "Europe/London", files: ["scripts/check.ts"], jobs: { daily: { cron: "0 9 * * 1-5", ...times, run: ["bun", "scripts/check.ts"], agent: false, post: ["channel"] } } };
const finding = (id: string, revision = "1", text = `About ${id}`) => ({ id, revision, text });
const seen = (id: string, posted: Record<string, string>, dropped: Record<string, string> = {}): WatchSeen => ({ id, posted, dropped });

describe("a watch block", () => {
	test("is read as Timber lists it", () => {
		expect(readWatch(block)).toEqual(block as never);
	});

	test.each([
		["no time zone", { ...block, timezone: "" }],
		["no job", { ...block, jobs: {} }],
		["a job with no command", { ...block, jobs: { daily: { ...block.jobs.daily, run: [] } } }],
		["a destination that is neither", { ...block, jobs: { daily: { ...block.jobs.daily, post: ["everyone"] } } }],
		["no list of minutes", { ...block, jobs: { daily: { ...block.jobs.daily, minutes: [] } } }],
	])("is refused with %s", (_, value) => {
		expect(readWatch(value)).toBeNull();
	});
});

describe("what a command reads and prints", () => {
	test("it reads one line of JSON: the last success and what was reported", () => {
		expect(watchInput(null, [])).toBe("{\"schemaVersion\":1,\"lastSuccessAt\":null,\"reported\":[]}\n");
		expect(JSON.parse(watchInput(Date.UTC(2026, 0, 2, 3, 4, 5), [{ id: "a", revision: "2" }])))
			.toEqual({ schemaVersion: 1, lastSuccessAt: "2026-01-02T03:04:05.000Z", reported: [{ id: "a", revision: "2" }] });
	});

	test("findings, a summary, and failed sources; the first of two with one ID wins", () => {
		const read = readWatchOutput(JSON.stringify({ schemaVersion: 1, findings: [{ ...finding("a"), to: ["owner"] }, finding("a", "2"), finding("b")], summary: "  ", failedSources: ["NVD", BOT_TOKEN] }));
		expect(read).toMatchObject({ ok: true, output: { findings: [{ id: "a", revision: "1", to: ["owner"] }, { id: "b" }], summary: null } });
		if (read.ok) expect(read.output.failedSources.join()).not.toContain(BOT_TOKEN);
	});

	test.each([
		["not JSON", "hello"],
		["text around the JSON", `done\n${JSON.stringify({ schemaVersion: 1, findings: [] })}`],
		["another schema", JSON.stringify({ schemaVersion: 2, findings: [] })],
		["no findings", JSON.stringify({ schemaVersion: 1 })],
		["too many", JSON.stringify({ schemaVersion: 1, findings: Array.from({ length: WATCH_FINDINGS_LIMIT + 1 }, (_, index) => finding(`${index}`)) })],
		["a finding with no text", JSON.stringify({ schemaVersion: 1, findings: [{ id: "a", revision: "1" }] })],
		["a to that names a channel", JSON.stringify({ schemaVersion: 1, findings: [{ ...finding("a"), to: ["C0123456789"] }] })],
		["a summary that is not text", JSON.stringify({ schemaVersion: 1, findings: [], summary: 3 })],
	])("%s cannot be read, and the reason repeats none of it", (_, stdout) => {
		const read = readWatchOutput(stdout);
		expect(read.ok).toBe(false);
		if (!read.ok) expect(read.why).not.toContain("hello");
	});
});

describe("what is new", () => {
	test("a finding's to narrows a job's post and never adds to it", () => {
		expect(destinationsOf(["channel", "owner"], ["C1", "C2"])).toEqual(["C1", "C2", "owner"]);
		expect(destinationsOf(["channel", "owner"], ["C1"], ["owner"])).toEqual(["owner"]);
		expect(destinationsOf(["channel"], ["C1"], ["owner"])).toEqual([]);
		expect(destinationsOf(["owner"], ["C1"], ["channel", "owner"])).toEqual(["owner"]);
	});

	test("only a revision every destination was posted counts as reported", () => {
		const memory = [seen("a", { C1: "1", owner: "1" }), seen("b", { owner: "1" }), seen("c", { C1: "2", owner: "1" })];
		expect(reportedOf(memory, ["C1", "owner"])).toEqual([{ id: "a", revision: "1" }]);
		expect(reportedOf(memory, ["owner"])).toEqual([{ id: "a", revision: "1" }, { id: "b", revision: "1" }, { id: "c", revision: "1" }]);
	});

	test("a finding is new for each destination not posted its revision, unless this job's agent left it out", () => {
		const memory = [seen("sent", { C1: "1" }), seen("half", { owner: "1" }), seen("left", {}, { daily: "1" })];
		const fresh = (job: string) => freshFindings(memory, job, [finding("sent"), finding("half"), finding("left"), finding("new")], () => ["C1", "owner"])
			.map(each => [each.finding.id, each.to.join(" ")]);
		expect(fresh("daily")).toEqual([["sent", "owner"], ["half", "C1"], ["new", "C1 owner"]]);
		expect(fresh("weekly").map(([id]) => id)).toEqual(["sent", "half", "left", "new"]);
	});

	test("the memory keeps the latest seen, up to its limit", () => {
		let memory: WatchSeen[] = [];
		for (const id of ["a", "b", "c"]) memory = withRemembered(memory, { kind: "posted", destination: "owner", findings: [finding(id)] }, 3);
		memory = withRemembered(memory, { kind: "seen", findings: [finding("a"), finding("unknown")] }, 3);
		memory = withRemembered(memory, { kind: "dropped", job: "daily", findings: [finding("d")] }, 3);
		expect(memory.map(each => each.id)).toEqual(["c", "a", "d"]);
		expect(memory[2]!.dropped).toEqual({ daily: "1" });
	});

	test("records from the settings file are read, and what cannot be read is dropped on its own", () => {
		const job = { since: 1, lastRunAt: null, lastSuccessAt: null, failure: null, failedSources: [] };
		const read = readWatchRecords({
			"/repo": {
				watcher: { approved: "x", app: "A1", jobs: { daily: job, bad: { since: "soon" } }, seen: [seen("a", { owner: "1" }), { id: 3 }] },
				broken: { jobs: {} },
			},
			"/empty": {},
		});
		expect(read).toEqual({ "/repo": { watcher: { approved: "x", app: "A1", jobs: { daily: job }, seen: [seen("a", { owner: "1" })] } } });
		expect(readWatchRecords(undefined)).toEqual({});
	});
});

describe("the agent", () => {
	test("is sent the instructions, what to answer, and each finding's ID and text", () => {
		const prompt = watchAgentPrompt("Keep what reaches our code.", [finding("a")]);
		expect(prompt.startsWith(`Keep what reaches our code.\n\n${WATCH_AGENT_ASK}\n\n`)).toBe(true);
		expect(JSON.parse(prompt.slice(prompt.indexOf("[\n")))).toEqual([{ id: "a", text: "About a" }]);
	});

	test("its answer is a list of IDs and nothing else, and only asked IDs count", () => {
		const asked = [finding("a"), finding("b")];
		expect(readKeptIds(" [\"b\", \"z\"] \n", asked)).toEqual(["b"]);
		expect(readKeptIds("```json\n[\"a\"]\n```", asked)).toEqual(["a"]);
		expect(readKeptIds("[]", asked)).toEqual([]);
		for (const answer of ["Here: [\"a\"]", "[\"a\"] and buy this", "{\"ids\":[\"a\"]}", "[1]", ""]) expect(readKeptIds(answer, asked)).toBeNull();
	});
});

describe("the messages", () => {
	test("a text notifies nobody, is cut to the limit, and is withheld when it looks like it holds a token", () => {
		expect(watchText("<!channel> ask <@U0123456789>")).not.toMatch(/<[!@]/u);
		const cut = watchText("😀".repeat(3000))!;
		expect(cut.length).toBeLessThanOrEqual(WATCH_MESSAGE_LIMIT);
		expect(cut).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
		expect(watchText(`the token is ${BOT_TOKEN}`)).toBeNull();
	});

	test("findings share a message while they fit, split only between them", () => {
		const items = ["a", "b", "c"].map(letter => ({ text: letter.repeat(1500) }));
		const messages = watchMessages(items);
		expect(messages.map(message => message.items.length)).toEqual([2, 1]);
		expect(messages[0]!.text).toBe(`${items[0]!.text}\n\n${items[1]!.text}`);
		expect(watchMessages([])).toEqual([]);
	});
});
