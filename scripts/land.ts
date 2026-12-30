// A whole landing from a terminal (issue 1537):
//
//   bun scripts/land.ts <repository> <branch...> [--check "<command>"] [--merge <module>] [--name <branch>] [--no-setup]
//
// Prints what it will do, does it with the installed Timber, and ends with a tested landing branch that is not
// pushed. Exit code 0 when it is ready, 1 when it is not, 2 for arguments it cannot use.
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { createLandingRunner, createLandingStore, type LandingRunner } from "../src/bun/landing";
import { createLandingSetUp } from "../src/bun/landing-setup";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { findTimber } from "../src/bun/timber";
import { createWorktreeCommands } from "../src/bun/worktree-commands";
import { messageOf } from "../src/shared/error-message";
import { mergeFile } from "../src/shared/structural-merge";
import { type Landing, type LandingPlan, type LandingStep, type MergeFile, describeSetAside, landingWorktreeCommand } from "../src/shared/landing";

export const USAGE = 'Usage: bun scripts/land.ts <repository> <branch...> [--check "<command>"] [--merge <module>] [--name <branch>] [--no-setup]';

export interface LandArguments {
	repository: string;
	branches: string[];
	check: string;
	merge: string | null;
	name: string | null;
	setup: boolean;
}

/** The arguments, or null when they cannot be used. */
export function readArguments(argv: readonly string[]): LandArguments | null {
	try {
		const { values, positionals } = parseArgs({
			args: [...argv],
			allowPositionals: true,
			options: { check: { type: "string" }, merge: { type: "string" }, name: { type: "string" }, "no-setup": { type: "boolean" } },
		});
		const [repository, ...branches] = positionals;
		if (repository === undefined || branches.length === 0 || values.name?.startsWith("-")) return null;
		return { repository, branches, check: values.check ?? "", merge: values.merge ?? null, name: values.name ?? null, setup: values["no-setup"] !== true };
	} catch {
		return null;
	}
}

/** What a plan says, as printed before anything is made. */
export function planLines(plan: LandingPlan): string[] {
	const conflicts = plan.conflicts.map(conflict => `  ${conflict.branch} with ${conflict.with ?? "main"}: ${conflict.files.join(", ")}`);
	return [
		`Main: ${plan.main.ref} at ${plan.main.commit.slice(0, 10)}`,
		conflicts.length === 0 ? "Conflicts: none" : `Conflicts:\n${conflicts.join("\n")}`,
		`Order: ${plan.order.join(", ") || "none"}`,
		...plan.setAside.map(entry => `Set aside ${entry.branch}: ${describeSetAside(entry.reason)}`),
		`Command: ${plan.command}`,
	];
}

/** How a landing ended, as the last lines say it. */
export function endLines(landing: Landing): string[] {
	const lines = landing.phase === "ready"
		? [
			landing.check === "" ? "Nothing was tested: no --check was given, so this is not a tested mass-merge." : "The check passed.",
			`Branch: ${landing.branch}`,
			`Commit: ${landing.commit}`,
			`Worktree: ${landing.worktree}`,
		]
		: [`Not merged. ${landing.message}`, ...(landing.output === null ? [] : [`The check printed:\n${landing.output.trimEnd()}`]), ...(landing.worktree === null ? [] : [`Branch: ${landing.branch}`, `Worktree: ${landing.worktree}`])];
	return [...timeLines(landing), ...lines, ...landing.setAside.map(entry => `Set aside ${entry.branch}: ${describeSetAside(entry.reason)}`), "Not pushed."];
}

const seconds = (milliseconds: number) => `${(milliseconds / 1000).toFixed(1)} s`;

/** How long the landing ran, and each step that took a second or more, in the order they ran. */
export function timeLines({ steps, ran }: Pick<Landing, "steps" | "ran">): string[] {
	const long = steps.filter(step => (step.took ?? 0) >= 1000);
	return [`Ran ${seconds(ran)}.`, ...long.map(step => `  ${seconds(step.took!).padStart(8)}  ${step.text}`)];
}

async function loadMerge(module: string): Promise<MergeFile> {
	const loaded = (await import(resolve(module))) as { mergeFile?: unknown };
	if (typeof loaded.mergeFile !== "function") throw new Error(`${module} exports no mergeFile function.`);
	return loaded.mergeFile as MergeFile;
}

async function runner(wanted: LandArguments, timber: string, print: (line: string) => void, environment: Record<string, string | undefined>): Promise<{ landings: LandingRunner; repository: string }> {
	const status = async () => ({ state: "ready" as const, source: "path" as const, path: timber, version: "" });
	const reader = createRepositoryReader(status, environment);
	const read = await reader.find(realpathSync(wanted.repository));
	if (read.outcome !== "read") throw new Error(read.outcome === "failed" ? read.message : `${wanted.repository} is not a Git repository.`);
	const repository = read.repository.path;
	let shown: LandingStep | undefined;
	const landings = createLandingRunner({
		timber: createWorktreeCommands({ timber: status, isListed: async path => path === repository, findRepository: path => reader.reload(path), environment }),
		repository: path => reader.reload(path),
		setUp: wanted.setup ? createLandingSetUp({ timber: status, environment }) : async () => null,
		// A script has nothing else to answer, so the merge runs in it; `--merge` puts another in its place.
		merge: wanted.merge === null ? mergeFile : await loadMerge(wanted.merge),
		store: createLandingStore(),
		environment,
		changed: landing => {
			const step = landing?.steps.at(-1);
			if (step === undefined || (step.at === shown?.at && step.text === shown.text)) return;
			shown = step;
			print(step.command === undefined ? step.text : `${step.text}\n  $ ${step.command}`);
		},
	});
	return { landings, repository };
}

export async function main(argv: readonly string[], print: (line: string) => void, environment: Record<string, string | undefined> = process.env): Promise<number> {
	const wanted = readArguments(argv);
	if (wanted === null) {
		print(USAGE);
		return 2;
	}
	const found = await findTimber(environment);
	if (found.state !== "ready") {
		print("Timber is needed for a mass-merge, and no usable one was found.");
		return 1;
	}
	const { landings, repository } = await runner(wanted, found.path, print, environment);
	const planned = await landings.plan({ repository, branches: wanted.branches });
	if (planned.outcome !== "planned") {
		print(planned.message);
		return 1;
	}
	return carryOut(landings, repository, planned.plan, wanted, print);
}

/** Prints the plan, lands it, and says how it ended. */
async function carryOut(landings: LandingRunner, repository: string, plan: LandingPlan, wanted: LandArguments, print: (line: string) => void): Promise<number> {
	const branch = wanted.name ?? plan.branch;
	const command = landingWorktreeCommand(repository, branch, plan.main.ref);
	for (const line of planLines({ ...plan, branch, command })) print(line);
	if (plan.order.length === 0) {
		print("Nothing to merge. Not pushed.");
		return 1;
	}
	const started = await landings.start({ repository, branches: plan.branches, main: plan.main, branch, check: wanted.check, command });
	if (started.outcome !== "done") {
		print(started.message);
		return 1;
	}
	const { id } = started.landing!;
	const interrupt = () => void landings.change({ repository, id, action: "stop" });
	process.once("SIGINT", interrupt);
	await landings.settled(repository);
	process.off("SIGINT", interrupt);
	const landing = (await landings.read(repository))!;
	for (const line of endLines(landing)) print(line);
	return landing.phase === "ready" ? 0 : 1;
}

if (import.meta.main) {
	try {
		process.exitCode = await main(process.argv.slice(2), line => console.log(line));
	} catch (error) {
		console.error(messageOf(error));
		process.exitCode = 1;
	}
}
