// Builds the cases of the replay, or reads them from the cache (issue 1537).
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, tryGit } from "./git";
import { type PushEvent, readCi, readEvents, type Repo, repoOf } from "./github";
import { type Found, mainSet } from "./main-set";
import { peopleOf } from "./people";
import { pullSet } from "./pull-set";
import { prepareClone } from "./scratch";
import { readCases, writeCases } from "./store";
import { leftOf, type Tally } from "./tally";
import type { Cases } from "./types";

/** Raised whenever the cases built or the files that hold them change: older caches are not read. */
const FORMAT = 1;

export interface LoadOptions {
	repository: string;
	/** The ref of main, such as "origin/main". */
	main: string;
	/** A folder outside the repository, for the scratch clone and the cases. */
	cache: string;
	rebuild: boolean;
	log(line: string): void;
	/** Injected in tests, which then ask GitHub nothing; by default read with gh. */
	events?: PushEvent[] | null;
}

async function originOf(repository: string): Promise<string> {
	const result = await tryGit(repository, ["config", "--get", "remote.origin.url"]);
	return result.stdout.toString().trim() || repository;
}

async function peopleIn(clone: string): Promise<string[]> {
	// The replay's own commits name no one.
	const log = await git(clone, ["log", "--exclude=refs/replay/*", "--all", "refs/replay/main", "--format=%an%x00%ae%x00%cn%x00%ce"]);
	return peopleOf(log.split(/[\0\n]/));
}

/** Fills in what CI said of each landed commit; false when GitHub could not be asked. */
async function addCi(options: LoadOptions, repo: Repo | null, found: Found): Promise<boolean> {
	const commits = [...new Set(found.answers.map(answer => answer.commit))];
	const states = await readCi(options.repository, repo, commits, options.log);
	for (const answer of found.answers) answer.ci = states?.get(answer.commit) ?? "unknown";
	return states !== null;
}

/** Both sets, and whether all they were built from could be read. */
async function build(options: LoadOptions, repository: string, clone: string, main: string): Promise<{ cases: Cases; complete: boolean }> {
	const origin = await originOf(repository);
	const repo = repoOf(origin);
	const injected = options.events !== undefined && options.events !== null;
	await prepareClone(repository, clone, main, origin);
	const [mainLeft, pullLeft]: [Tally, Tally] = [new Map(), new Map()];
	options.log("building the cases from main");
	const fromMain = await mainSet(clone, main, mainLeft);
	options.log(`main: ${fromMain.inputs.length} cases; reading the force pushes`);
	const events = options.events ?? (await readEvents(repository, repo, options.log));
	const fromPulls = await pullSet(clone, main, events ?? [], pullLeft);
	options.log(`pull requests: ${fromPulls.inputs.length} cases of ${events?.length ?? 0} force pushes`);
	const found: Found = {
		inputs: [...fromMain.inputs, ...fromPulls.inputs],
		answers: [...fromMain.answers, ...fromPulls.answers],
		cleanPairs: [...fromMain.cleanPairs, ...fromPulls.cleanPairs],
	};
	const ci = injected || (await addCi(options, repo, found));
	const cases: Cases = {
		main,
		clone,
		inputs: found.inputs,
		answers: new Map(found.answers.map(answer => [answer.id, answer])),
		cleanPairs: found.cleanPairs,
		left: [...leftOf("main", mainLeft), ...leftOf("pull", pullLeft)],
		people: await peopleIn(clone),
	};
	return { cases, complete: ci && events !== null };
}

/** The cases of the repository's `main`, from the cache when it holds them. */
export async function loadCases(options: LoadOptions): Promise<Cases> {
	const repository = resolve(options.repository);
	const cache = resolve(options.cache);
	const main = (await git(repository, ["rev-parse", "--verify", `${options.main}^{commit}`])).trim();
	const clone = join(cache, "clone.git");
	const folder = join(cache, "cases", `${main}-v${FORMAT}`);
	const cached = !options.rebuild && existsSync(clone) ? readCases(folder, clone) : null;
	if (cached) return cached;
	mkdirSync(join(cache, "cases"), { recursive: true });
	const { cases, complete } = await build(options, repository, clone, main);
	if (complete) writeCases(folder, cases);
	return cases;
}
