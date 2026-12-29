// Builds the cases of the replay, or reads them from the cache (issue 1537).
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, tryGit } from "./git";
import { type PushEvent, readCi, readEvents, repoOf } from "./github";
import { mainSet } from "./main-set";
import { peopleOf } from "./people";
import { pullSet } from "./pull-set";
import { prepareClone } from "./scratch";
import { type CaseWriter, caseWriter, readCases } from "./store";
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

/** Builds both sets into `cases` and finishes it in `folder`, or in `unfinished` when not all could be read. */
async function build(options: LoadOptions, repository: string, clone: string, main: string, cases: CaseWriter, folder: string, unfinished: string): Promise<string> {
	const origin = await originOf(repository);
	const repo = repoOf(origin);
	const injected = options.events !== undefined && options.events !== null;
	await prepareClone(repository, clone, main, origin);
	const [mainLeft, pullLeft]: [Tally, Tally] = [new Map(), new Map()];
	options.log("building the cases from main");
	const mainPairs = await mainSet(clone, main, mainLeft, cases);
	options.log(`main: ${cases.count("main")} cases; reading the force pushes`);
	const events = options.events ?? (await readEvents(repository, repo, options.log));
	const pullPairs = await pullSet(clone, main, events ?? [], pullLeft, cases);
	options.log(`pull requests: ${cases.count("pull")} cases of ${events?.length ?? 0} force pushes`);
	// What CI said of each landed commit; null when GitHub could not be asked.
	const states = injected ? undefined : await readCi(options.repository, repo, cases.commits(), options.log);
	const to = states !== null && events !== null ? folder : unfinished;
	const rest = { main, cleanPairs: [...mainPairs, ...pullPairs], left: [...leftOf("main", mainLeft), ...leftOf("pull", pullLeft)], people: await peopleIn(clone) };
	cases.finish(to, rest, answer => (injected ? answer.ci : states?.get(answer.commit) ?? "unknown"));
	return to;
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
	const unfinished = join(cache, "unfinished");
	rmSync(unfinished, { recursive: true, force: true });
	const writer = caseWriter(`${folder}.tmp-${process.pid}`);
	try {
		return readCases(await build(options, repository, clone, main, writer, folder, unfinished), clone)!;
	} catch (error) {
		writer.discard();
		throw error;
	}
}
