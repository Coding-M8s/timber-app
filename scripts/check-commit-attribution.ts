import { readFile } from "node:fs/promises";
import { assistantIdentity, hasAIAttribution } from "../src/shared/attribution";

export { hasAIAttribution };

function git(args: readonly string[]): string {
	const result = Bun.spawnSync(["git", ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	if (result.exitCode !== 0) throw new Error("Cannot read commit range; ensure its history is available.");
	return result.stdout.toString();
}
function gitOk(args: readonly string[]): boolean {
	return Bun.spawnSync(["git", ...args], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).exitCode === 0;
}
function object(value: unknown): Record<string, unknown> | undefined {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		? value as Record<string, unknown> : undefined;
}

/** Event commit arrays can be incomplete. Derive coverage from Git, or refuse the check. */
function branchRange(event: Record<string, unknown>, head: string, newBranch: boolean): string {
	const defaultBranch = object(event.repository)?.default_branch;
	if (typeof defaultBranch !== "string" || !defaultBranch
		|| !gitOk(["check-ref-format", `refs/remotes/origin/${defaultBranch}`])
		|| typeof event.ref !== "string" || !event.ref.startsWith("refs/heads/")
		|| !gitOk(["check-ref-format", event.ref]))
		throw new Error("Cannot determine branch base from CI event.");
	if (event.ref === `refs/heads/${defaultBranch}`) {
		if (newBranch) return head;
		throw new Error("Cannot check rewritten default branch without its previous commit history.");
	}
	const base = git(["merge-base", `refs/remotes/origin/${defaultBranch}`, head]).trim();
	return `${base}..${head}`;
}

/**
 * The base and head commits a CI event names, checked. A pull request's
 * description is checked for attribution first.
 */
export function eventCommits(event: Record<string, unknown>): { base: string; head: string; isPullRequest: boolean } {
	const pr = object(event.pull_request);
	const isPullRequest = event.pull_request !== undefined;
	if (typeof pr?.body === "string" && hasAIAttribution(pr.body))
		throw new Error("AI attribution signatures are prohibited in PR descriptions.");
	const base = isPullRequest ? object(pr?.base)?.sha : event.before;
	const head = isPullRequest ? object(pr?.head)?.sha : event.after;
	const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;
	if (typeof base !== "string" || typeof head !== "string" || !oid.test(base) || !oid.test(head))
		throw new Error("Cannot determine commits to check from CI event.");
	return { base, head, isPullRequest };
}

/** The range of commits a CI event covers, or null when its head is all zeros, so there is nothing to check. */
export function eventRange(event: Record<string, unknown>): string | null {
	const { base, head, isPullRequest } = eventCommits(event);
	if (/^0+$/u.test(head)) return null;
	if (/^0+$/u.test(base)) return branchRange(event, head, true);
	if (!isPullRequest && !gitOk(["cat-file", "-e", `${base}^{commit}`]))
		return branchRange(event, head, false);
	return `${base}..${head}`;
}

/** Which commits the arguments ask to check: a range, and whether only its tip. Null when there is nothing to check. */
export async function logScope(args: readonly string[]): Promise<{ range: string; tipOnly: boolean } | null> {
	if (args[0] === "--event" && args.length === 2) {
		const event = object(JSON.parse(await readFile(args[1]!, "utf8")) as unknown);
		if (!event) throw new Error("Cannot determine commits to check from CI event.");
		const range = eventRange(event);
		return range === null ? null : { range, tipOnly: false };
	}
	if (args.length === 1 && args[0] === "--all-history") return { range: "HEAD", tipOnly: false };
	if (args.length) throw new Error("Usage: check-commit-attribution.ts [--message-file <path> | --event <path> | --all-history]");
	return { range: "HEAD", tipOnly: true };
}

/**
 * The commits whose author, committer, or message credits an assistant, as
 * short hashes. `fields` is the log split on NUL: hash, author name and email,
 * committer name and email, and message, for each commit.
 */
export function rejectedCommits(fields: readonly string[]): string[] {
	const rejected: string[] = [];
	for (let i = 0; i + 5 < fields.length; i += 6) {
		if (assistantIdentity(fields[i + 1]!, fields[i + 2]!)
			|| assistantIdentity(fields[i + 3]!, fields[i + 4]!)
			|| hasAIAttribution(fields[i + 5]!)) rejected.push(fields[i]!.trim().slice(0, 12));
	}
	return rejected;
}

export async function check(args: readonly string[]): Promise<void> {
	if (args[0] === "--message-file" && args.length === 2) {
		if (hasAIAttribution(await readFile(args[1]!, "utf8")))
			throw new Error("AI coauthor/attribution signatures are prohibited. Remove the AI credit; human coauthors are allowed.");
		return;
	}
	const scope = await logScope(args);
	if (scope === null) return;
	// Fixed-width NUL fields keep names and messages separate without printing either.
	const fields = git(["log", "--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B%x00", ...(scope.tipOnly ? ["-1"] : []), "--end-of-options", scope.range]).split("\0");
	const rejected = rejectedCommits(fields);
	if (rejected.length) throw new Error(`AI attribution found in commits: ${rejected.join(", ")}. Commit messages were not changed.`);
}

if (import.meta.main) {
	try { await check(process.argv.slice(2)); }
	catch (error) {
		console.error(error instanceof Error ? error.message : "Cannot check commit attribution.");
		process.exitCode = 1;
	}
}
