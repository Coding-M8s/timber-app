// The past changes (issue 1505): merged pull requests, and failed pull
// request runs of CI whose logs name the test files that failed. Read from
// GitHub's API; nothing of them is run here.

/** A merged pull request: the commit on main it became. */
export interface Merged { id: string; sha: string }

/** A failed CI run: the merge CI tested, and the test files its log says failed. */
export interface FailedRun { id: string; branch: string; head: string; base: string; files: string[] }

export interface Cases {
	merged: Merged[];
	failed: FailedRun[];
	/** What of the failed runs could not be used, by why. */
	excluded: Record<"from a fork" | "no Linux test failure" | "log gone" | "no merge commit in the log" | "same as an earlier run", number>;
}

/** The jobs that run the tests a choice picks from: the Linux shards, and before them `check`. */
export function runsTheSuite(job: string): boolean {
	return /^(test|check)( \(\d+\/\d+\))?$/.test(job);
}

const TEST_GROUP = /^##\[group\](\S+[._](?:test|spec)\.[cm]?[jt]sx?):$/;
/** A file whose worker process ended, which Bun names outside any group. */
const CRASHED = /^\u2717 (\S+[._](?:test|spec)\.[cm]?[jt]sx?) \(worker crashed/;

/** The test files a job's log says failed: those whose part of it names a failure. */
export function failedFilesIn(log: string): string[] {
	const failed = new Set<string>();
	let file: string | null = null;
	for (const raw of log.split("\n")) {
		// Each line starts with when it was written.
		const line = raw.replace(/\x1b\[[0-9;]*m/g, "").replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z /, "").replace(/\r$/, "");
		const group = TEST_GROUP.exec(line);
		const crashed = CRASHED.exec(line);
		if (crashed) failed.add(crashed[1]!);
		else if (group) file = group[1]!;
		// Bun repeats every failure in a summary after the last group.
		else if (line === "##[endgroup]") file = null;
		else if (file !== null && (line.startsWith("(fail) ") || line.startsWith("# Unhandled error between tests"))) failed.add(file);
	}
	return [...failed].sort();
}

/** The merge CI checked out, from the line Git wrote into the log. */
export function mergeIn(log: string): { head: string; base: string } | null {
	const match = /HEAD is now at [0-9a-f]+ Merge ([0-9a-f]{40}) into ([0-9a-f]{40})/.exec(log);
	return match ? { head: match[1]!, base: match[2]! } : null;
}

interface Run { id: number; head_branch: string; head_repository: { full_name: string } | null }
interface Job { id: number; name: string; conclusion: string | null }
interface Pull { number: number; merged_at: string | null; merge_commit_sha: string | null }

export interface Source {
	repository: string;
	token: string;
	fetcher?: typeof fetch;
	log?: (line: string) => void;
	wait?: (ms: number) => Promise<unknown>;
}

/** How long one request may take, and how often it is tried: GitHub now and then answers none. */
const REQUEST_MS = 60_000;
const TRIES = 3;
/** How often one request waits out a rate limit: other workflows spend the same hourly allowance. */
const LIMIT_WAITS = 5;

/** A response read whole, trying again when no answer comes in time or GitHub fails. */
async function get(source: Source, url: string, init: RequestInit = {}, tries = TRIES): Promise<Response> {
	const { fetcher = fetch } = source;
	try {
		const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(REQUEST_MS) });
		const body = await response.arrayBuffer();
		if (response.status < 500 || tries === 1) return new Response(body.byteLength > 0 ? body : null, response);
	} catch (error) {
		if (tries === 1) throw error;
	}
	return get(source, url, init, tries - 1);
}

/** How long to wait before asking again, when GitHub refused for a rate limit; null when it did not. */
async function limitedFor(response: Response): Promise<number | null> {
	if (response.status !== 403 && response.status !== 429) return null;
	const after = response.headers.get("retry-after");
	// GitHub sends seconds; anything else waits the minute.
	if (after !== null) return (Number(after) || 60) * 1000;
	// A second more, so that the new hour has begun.
	if (response.headers.get("x-ratelimit-remaining") === "0") return Math.max(0, Number(response.headers.get("x-ratelimit-reset")) * 1000 - Date.now()) + 1000;
	// A secondary limit may name neither: GitHub asks for a minute.
	return response.status === 429 || /rate limit/i.test(await response.clone().text()) ? 60_000 : null;
}

/** A request of GitHub's API, waiting out its rate limit. */
async function request(source: Source, url: string, redirect: "follow" | "manual", waits = LIMIT_WAITS): Promise<Response> {
	const response = await get(source, url, { redirect, headers: { accept: "application/vnd.github+json", authorization: `Bearer ${source.token}`, "x-github-api-version": "2022-11-28" } });
	const ms = waits > 0 ? await limitedFor(response) : null;
	if (ms === null) return response;
	source.log?.(`GitHub's rate limit: waiting ${Math.ceil(ms / 60_000)} min`);
	await (source.wait ?? Bun.sleep)(ms);
	return request(source, url, redirect, waits - 1);
}

const api = (source: Source, path: string) => `https://api.github.com/repos/${source.repository}/${path}`;

async function json<T>(source: Source, path: string): Promise<T> {
	const response = await request(source, api(source, path), "follow");
	if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`);
	return await response.json() as T;
}

/** A job's log, or null when GitHub no longer keeps it. */
async function logOf(source: Source, job: number): Promise<string | null> {
	const response = await request(source, api(source, `actions/jobs/${job}/logs`), "manual");
	const elsewhere = response.headers.get("location");
	// The log is on another host, which must not get the token.
	const log = elsewhere === null ? response : await get(source, elsewhere);
	if (log.status === 404 || log.status === 410) return null;
	if (!log.ok) throw new Error(`GitHub answered ${log.status} for the log of job ${job}`);
	return log.text();
}

/** Every item of a paged list, a hundred to a page, until `done` or a short page. */
async function pages<T>(source: Source, path: (page: number) => string, items: (body: unknown) => T[], done: (page: T[]) => boolean = () => false): Promise<T[]> {
	const all: T[] = [];
	for (let page = 1; ; page += 1) {
		const found = items(await json(source, path(page)));
		all.push(...found);
		if (found.length < 100 || done(found)) return all;
	}
}

/** The pull requests merged into main since `since`, newest first. */
async function mergedSince(source: Source, since: string): Promise<Merged[]> {
	const pulls = await pages<Pull & { updated_at?: string }>(source,
		page => `pulls?state=closed&base=main&sort=updated&direction=desc&per_page=100&page=${page}`,
		body => body as Pull[],
		// Nothing merged since can have been updated before then.
		page => (page.at(-1)?.updated_at ?? "") < since);
	return pulls.filter(pull => pull.merged_at !== null && pull.merged_at >= since && pull.merge_commit_sha !== null)
		.sort((a, b) => b.merged_at!.localeCompare(a.merged_at!))
		.map(pull => ({ id: `pr-${pull.number}`, sha: pull.merge_commit_sha! }));
}

/** One failed run as a case, or why it is none. */
async function failedRun(source: Source, run: Run): Promise<FailedRun | keyof Cases["excluded"]> {
	if (run.head_repository?.full_name !== source.repository) return "from a fork";
	const { jobs } = await json<{ jobs: Job[] }>(source, `actions/runs/${run.id}/jobs?per_page=100`);
	const files = new Set<string>();
	let merge: { head: string; base: string } | null = null;
	let gone = false;
	// Beside test shards, `check` only sums them up: its log is a request for nothing.
	const sharded = jobs.some(job => job.name.startsWith("test ("));
	for (const job of jobs.filter(job => job.conclusion === "failure" && runsTheSuite(job.name) && !(sharded && job.name === "check"))) {
		const log = await logOf(source, job.id);
		if (log === null) {
			gone = true;
			continue;
		}
		const failed = failedFilesIn(log);
		if (failed.length === 0) continue;
		for (const file of failed) files.add(file);
		merge ??= mergeIn(log);
	}
	if (files.size === 0) return gone ? "log gone" : "no Linux test failure";
	if (merge === null) return "no merge commit in the log";
	return { id: `run-${run.id}`, branch: run.head_branch, ...merge, files: [...files].sort() };
}

/** Every case since `since`: the failed runs' logs are read one at a time, for GitHub's rate limit. */
export async function collect(source: Source, since: string): Promise<Cases> {
	const cases: Cases = {
		merged: await mergedSince(source, since),
		failed: [],
		excluded: { "from a fork": 0, "no Linux test failure": 0, "log gone": 0, "no merge commit in the log": 0, "same as an earlier run": 0 },
	};
	const runs = await pages<Run>(source,
		page => `actions/workflows/ci.yml/runs?event=pull_request&status=failure&created=%3E%3D${since}&per_page=100&page=${page}`,
		body => (body as { workflow_runs: Run[] }).workflow_runs);
	source.log?.(`${cases.merged.length} merged pull requests, ${runs.length} failed runs`);
	const seen = new Set<string>();
	// Oldest first, so that of the runs that broke the same way, the first is kept.
	for (const [at, run] of [...runs].reverse().entries()) {
		if (at % 25 === 0) source.log?.(`Read ${at} of ${runs.length} failed runs`);
		const found = await failedRun(source, run);
		if (typeof found === "string") {
			cases.excluded[found] += 1;
			continue;
		}
		const key = `${found.branch}\0${found.files.join("\0")}`;
		if (seen.has(key)) cases.excluded["same as an earlier run"] += 1;
		else cases.failed.push(found);
		seen.add(key);
	}
	return cases;
}
