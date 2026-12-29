// What the replay reads from GitHub, through gh (issue 1537): the heads each merged pull request was force
// pushed between, and what CI said of a commit.
import { run } from "./git";

export interface PushEvent {
	pr: number;
	/** null: GitHub no longer names it. */
	before: string | null;
	after: string | null;
}

export interface Repo {
	owner: string;
	name: string;
}

/** The repository a GitHub URL names, or null for any other. */
export function repoOf(url: string): Repo | null {
	const match = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url);
	return match ? { owner: match[1]!, name: match[2]! } : null;
}

const EVENTS = `query($owner: String!, $name: String!, $endCursor: String) {
	repository(owner: $owner, name: $name) {
		pullRequests(states: MERGED, baseRefName: "main", first: 50, after: $endCursor) {
			pageInfo { hasNextPage endCursor }
			nodes {
				number
				timelineItems(first: 100, itemTypes: HEAD_REF_FORCE_PUSHED_EVENT) {
					pageInfo { hasNextPage }
					nodes { ... on HeadRefForcePushedEvent { beforeCommit { oid } afterCommit { oid } } }
				}
			}
		}
	}
}`;

const PICK = `.data.repository.pullRequests.nodes[] | .number as $pr
	| (.timelineItems.nodes[] | {pr: $pr, before: .beforeCommit.oid, after: .afterCommit.oid}),
	(select(.timelineItems.pageInfo.hasNextPage) | {pr: $pr, more: true})`;

async function gh(cwd: string, args: string[]): Promise<string> {
	const result = await run(cwd, ["gh", "api", "graphql", ...args]);
	if (result.code !== 0) throw new Error(result.stderr.trim());
	return result.stdout.toString();
}

/** Every force push of every merged pull request into main, or null when they could not all be read. */
export async function readEvents(cwd: string, repo: Repo | null, log: (line: string) => void): Promise<PushEvent[] | null> {
	try {
		if (!repo) throw new Error("origin is not on GitHub");
		const out = await gh(cwd, ["--paginate", "-f", `query=${EVENTS}`, "-f", `owner=${repo.owner}`, "-f", `name=${repo.name}`, "--jq", PICK]);
		const lines = out.split("\n").filter(Boolean).map(line => JSON.parse(line) as PushEvent & { more?: boolean });
		const cut = lines.filter(line => line.more);
		if (cut.length) throw new Error(`more than 100 force pushes on pull requests ${cut.map(line => line.pr).join(", ")}`);
		return lines;
	} catch (error) {
		log(`FAILED to read force pushes, building without pull cases and keeping no cache: ${(error as Error).message}`);
		return null;
	}
}

const PER_REQUEST = 50;

async function readStates(cwd: string, repo: Repo, commits: string[]): Promise<[string, string][]> {
	const objects = commits.map((sha, at) => `c${at}: object(oid: "${sha}") { ... on Commit { statusCheckRollup { state } } }`);
	const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${objects.join(" ")} } }`;
	const out = await gh(cwd, ["-f", `query=${query}`, "-f", `owner=${repo.owner}`, "-f", `name=${repo.name}`]);
	const found = (JSON.parse(out) as { data: { repository: Record<string, { statusCheckRollup?: { state: string } | null } | null> } }).data.repository;
	return commits.map((sha, at) => {
		const commit = found[`c${at}`];
		return [sha, commit ? (commit.statusCheckRollup?.state.toLowerCase() ?? "none") : "unknown"];
	});
}

/** CI's state of each commit; null when GitHub could not be asked. */
export async function readCi(cwd: string, repo: Repo | null, commits: string[], log: (line: string) => void): Promise<Map<string, string> | null> {
	try {
		if (!repo) throw new Error("origin is not on GitHub");
		const states = new Map<string, string>();
		for (let at = 0; at < commits.length; at += PER_REQUEST) {
			for (const [sha, state] of await readStates(cwd, repo, commits.slice(at, at + PER_REQUEST))) states.set(sha, state);
		}
		return states;
	} catch (error) {
		log(`FAILED to read CI results, keeping no cache: ${(error as Error).message}`);
		return null;
	}
}
