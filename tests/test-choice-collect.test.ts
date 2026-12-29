// Which past changes the test choice measurement takes from GitHub (issue
// 1505), against a pretend API with logs shaped as CI's.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testChoice } from "../scripts/test-choice";
import { collect, failedFilesIn, mergeIn, runsTheSuite } from "../scripts/test-choice/collect";

const HEAD = "7".repeat(40);
const BASE = "d".repeat(40);

const stamped = (lines: string[]) => lines.map(line => `2026-12-28T20:20:17.0694532Z ${line}`).join("\r\n");

const failing = (...files: string[]) => stamped([
	`HEAD is now at 64b33ba Merge ${HEAD} into ${BASE}`,
	...files.flatMap(file => [`##[group]${file}:`, "\u001b[31m(fail)\u001b[0m a > b [2051.56ms]", "##[endgroup]"]),
	"##[group]tests/passes.test.ts:", "(pass) c [1ms]", "##[endgroup]",
	"1 tests failed:", "(fail) a > b [2051.56ms]",
]);

describe("a CI log", () => {
	test("names the files whose part has a failure, not the summary's last file", () => {
		expect(failedFilesIn(failing("tests/b.test.tsx", "tests/a.test.ts"))).toEqual(["tests/a.test.ts", "tests/b.test.tsx"]);
		expect(failedFilesIn(stamped(["##[group]tests/load.test.ts:", "# Unhandled error between tests", "##[endgroup]"]))).toEqual(["tests/load.test.ts"]);
		expect(failedFilesIn(stamped(["(fail) outside any file", "##[group]Run bun test", "(fail) not a test file's group"]))).toEqual([]);
	});

	test("names a file whose worker crashed, which no part of the log is about", () => {
		expect(failedFilesIn(stamped(["##[endgroup]", "\u2717 tests/gone.test.ts (worker crashed: exit code 0)"]))).toEqual(["tests/gone.test.ts"]);
	});

	test("says which merge CI tested", () => {
		expect(mergeIn(failing("tests/a.test.ts"))).toEqual({ head: HEAD, base: BASE });
		expect(mergeIn("HEAD is now at 64b33ba Refresh the test timings")).toBeNull();
	});

	test("is read from the jobs that run what a choice picks from", () => {
		expect(["test", "test (2/3)", "test (6/8)", "check"].every(runsTheSuite)).toBe(true);
		expect(["desktop", "typecheck-desktop", "webkit", "webkit (1/3)", "test-windows", "fallow", "build"].some(runsTheSuite)).toBe(false);
	});
});

const REPOSITORY = "owner/app";

/** GitHub as far as `collect` asks it, and the requests it was asked. */
function github() {
	const asked: { url: string; authorized: boolean }[] = [];
	const run = (id: number, branch: string, repository = REPOSITORY) => ({ id, head_branch: branch, head_repository: { full_name: repository } });
	// Newest first, as GitHub lists them.
	const runs = [run(7, "same"), run(6, "same"), run(5, "no-merge"), run(4, "gone"), run(3, "lint"), run(2, "fork", "other/app")];
	const logs: Record<string, string> = { "60": failing("tests/a.test.ts"), "70": failing("tests/a.test.ts"), "50": stamped(["##[group]tests/a.test.ts:", "(fail) x", "##[endgroup]"]) };
	const pulls = [
		{ number: 3, merged_at: "2026-12-01T00:00:00Z", merge_commit_sha: "c3", updated_at: "2026-12-20T00:00:00Z" },
		{ number: 2, merged_at: null, merge_commit_sha: "c2", updated_at: "2026-12-19T00:00:00Z" },
		{ number: 1, merged_at: "2026-11-01T00:00:00Z", merge_commit_sha: "c1", updated_at: "2026-11-02T00:00:00Z" },
		{ number: 4, merged_at: "2026-12-05T00:00:00Z", merge_commit_sha: "c4", updated_at: "2026-12-05T00:00:00Z" },
	];
	const answer = (url: string): Response => {
		const { pathname, host } = new URL(url);
		if (host === "logs.example") return new Response(logs[pathname.slice(1)]!);
		if (pathname.endsWith("/pulls")) return Response.json(pulls);
		if (pathname.endsWith("/runs")) return Response.json({ workflow_runs: runs });
		const jobs = /runs\/(\d+)\/jobs$/.exec(pathname);
		if (jobs) {
			const id = Number(jobs[1]);
			return Response.json({ jobs: [{ id: id * 10, name: id === 3 ? "fallow" : "test (1/8)", conclusion: "failure" }, { id: id * 10 + 1, name: "test (2/8)", conclusion: "success" }] });
		}
		const job = /jobs\/(\d+)\/logs$/.exec(pathname)![1]!;
		if (job === "40") return new Response(null, { status: 410 });
		return new Response(null, { status: 302, headers: { location: `https://logs.example/${job}` } });
	};
	const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
		const url = String(input);
		asked.push({ url, authorized: new Headers(init?.headers).has("authorization") });
		return answer(url);
	}) as typeof fetch;
	return { fetcher, asked };
}

describe("collecting", () => {
	test("takes merged pull requests since the date and each way a run failed once", async () => {
		const { fetcher, asked } = github();
		const cases = await collect({ repository: REPOSITORY, token: "secret", fetcher }, "2026-11-16");
		expect(cases.merged).toEqual([{ id: "pr-4", sha: "c4" }, { id: "pr-3", sha: "c3" }]);
		expect(cases.failed).toEqual([{ id: "run-6", branch: "same", head: HEAD, base: BASE, files: ["tests/a.test.ts"] }]);
		expect(cases.excluded).toEqual({ "from a fork": 1, "no Linux test failure": 1, "log gone": 1, "no merge commit in the log": 1, "same as an earlier run": 1 });
		// The token goes to GitHub's API alone, not to where its logs are.
		expect(asked.filter(request => request.url.includes("logs.example")).map(request => request.authorized)).toEqual([false, false, false]);
		expect(asked.some(request => request.url.includes("/jobs/20/"))).toBe(false);
	});

	test("tries a request again when GitHub fails or answers nothing", async () => {
		const { fetcher } = github();
		let asked = 0;
		const unsteady = (async (input: string, init?: RequestInit) => {
			asked += 1;
			if (asked === 1) throw new Error("no answer");
			if (asked === 2) return new Response("busy", { status: 502 });
			return fetcher(input, init);
		}) as typeof fetch;
		expect((await collect({ repository: REPOSITORY, token: "t", fetcher: unsteady }, "2026-11-16")).failed).toHaveLength(1);
		const down = (async () => { throw new Error("no answer"); }) as unknown as typeof fetch;
		await expect(collect({ repository: REPOSITORY, token: "t", fetcher: down }, "2026-11-16")).rejects.toThrow("no answer");
	});

	test("waits for the next hour when the rate limit is used up, or as long as GitHub says", async () => {
		const { fetcher } = github();
		const reset = Math.floor(Date.now() / 1000) + 600;
		const refusals = [
			new Response("API rate limit exceeded", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": `${reset}` } }),
			new Response("slow down", { status: 429, headers: { "retry-after": "30" } }),
			new Response("You have exceeded a secondary rate limit", { status: 403 }),
		];
		const limited = (async (input: string, init?: RequestInit) => refusals.shift() ?? fetcher(input, init)) as typeof fetch;
		const waited: number[] = [];
		const cases = await collect({ repository: REPOSITORY, token: "t", fetcher: limited, wait: async ms => { waited.push(ms); } }, "2026-11-16");
		expect(cases.failed).toHaveLength(1);
		expect(waited).toHaveLength(3);
		expect(waited[0]).toBeGreaterThan(590_000);
		expect(waited[0]).toBeLessThanOrEqual(601_000);
		expect(waited.slice(1)).toEqual([30_000, 60_000]);
	});

	test("gives up on a rate limit that never lifts", async () => {
		const fetcher = (async () => new Response("no", { status: 429 })) as unknown as typeof fetch;
		let waited = 0;
		await expect(collect({ repository: REPOSITORY, token: "t", fetcher, wait: async () => { waited += 1; } }, "2026-11-16")).rejects.toThrow("429");
		expect(waited).toBe(5);
	});

	test("does not read the log of `check` beside test shards, and does when it ran the tests", async () => {
		const { fetcher } = github();
		for (const [names, read] of [[["test (1/8)", "check"], ["70"]], [["check"], ["70"]]] as const) {
			const asked: string[] = [];
			const jobs = (async (input: string, init?: RequestInit) => {
				const id = /runs\/(\d+)\/jobs/.exec(input)?.[1];
				if (id !== undefined) return Response.json({ jobs: id === "7" ? names.map((name, at) => ({ id: 70 + at, name, conclusion: "failure" })) : [] });
				asked.push(/jobs\/(\d+)\/logs/.exec(input)?.[1] ?? "");
				return fetcher(input, init);
			}) as typeof fetch;
			await collect({ repository: REPOSITORY, token: "t", fetcher: jobs }, "2026-11-16");
			expect(asked.filter(Boolean)).toEqual([...read]);
		}
	});

	test("stops when GitHub refuses", async () => {
		const fetcher = (async () => new Response("no", { status: 403 })) as unknown as typeof fetch;
		await expect(collect({ repository: REPOSITORY, token: "t", fetcher }, "2026-11-16")).rejects.toThrow("403");
	});

	test("writes the cases from the command line, with the token and repository of the run", async () => {
		const folder = mkdtempSync(join(tmpdir(), "test-choice-collect-"));
		const before = { fetch: globalThis.fetch, repository: process.env.GITHUB_REPOSITORY, token: process.env.GITHUB_TOKEN };
		globalThis.fetch = github().fetcher;
		Object.assign(process.env, { GITHUB_REPOSITORY: REPOSITORY, GITHUB_TOKEN: "secret" });
		try {
			const out = join(folder, "cases.json");
			expect(await testChoice(["collect", "--out", out])).toBe(0);
			expect((JSON.parse(readFileSync(out, "utf8")) as { failed: unknown[] }).failed).toHaveLength(1);
			delete process.env.GITHUB_TOKEN;
			await expect(testChoice(["collect", "--out", out])).rejects.toThrow("GITHUB_TOKEN");
		} finally {
			globalThis.fetch = before.fetch;
			for (const [name, value] of [["GITHUB_REPOSITORY", before.repository], ["GITHUB_TOKEN", before.token]] as const) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
			rmSync(folder, { recursive: true, force: true });
		}
	});
});
