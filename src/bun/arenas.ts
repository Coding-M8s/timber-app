import {
	ARENA_LIST_ARGUMENTS, ARENA_LIST_COMMAND, NOTHING_RUN, ARENA_GROUP_TOOLS, ARENA_PICK_HELP_ARGUMENTS, ARENA_PICK_HELP_COMMAND, ARENA_TOOLS_ARGUMENTS, ARENA_TOOLS_COMMAND, type ArenaInspection, type ArenaModelList, type ArenaLaunch, type ArenaList, type ArenaPresetList, type ArenaToolList, type NewArenaRequest, type NewArenaResult,
	type ArenaAttempt, type ArenaBase, type PickArenaRequest, type PickArenaResult, TASK_FILE_PLACEHOLDER, arenaInspectArguments, arenaInspectCommand, arenaLaunchArguments, arenaLaunchCommand, arenaModelsArguments, arenaModelsCommand, arenaNewArguments, arenaOf,
	arenaPickArguments, isArenaName, pickTakesName, isAttemptLabel, newArenaProblem, readArenaInspection, readArenaLaunch, readArenaList, readArenaModels, readArenaPresets, readArenaTools, readNewArenaResult,
	otherKeptRefusal, readPickArenaResult,
} from "../shared/arenas";
import type { TimberStatus } from "../shared/model";
import { APP_CONFIG_READ_ARGUMENTS, APP_CONFIG_READ_COMMAND } from "../shared/workflows";
import { type RepositoryTurns, createRepositoryTurns } from "./repository-turns";
import { runTimberWithResultFile } from "./timber-run";
import { runTimberRecord, withReadyTimber } from "./timber-record";

/** Listing reads every arena's records and asks Git about each attempt. Anything this slow is stuck. */
export const READ_ARENAS_TIMEOUT_MS = 30_000;

/** An arena list or comparison is small. Anything past this is not a record Timber would print. */
const RECORD_LIMIT_BYTES = 4 * 1024 * 1024;

/** Why a pick may not go on now, with the arena's attempts as Timber lists them, in words for the person who asked for it, or null when it may. */
export type WhyNoPick = (attempts: readonly Pick<ArenaAttempt, "label" | "path">[]) => string | null;

export interface ArenaCommandsOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	/**
	 * End every session of the app in these folders, the other attempts' of a
	 * pick, and answer the names of those still running afterwards. Timber
	 * does not know about sessions the app started, so this is what keeps pick
	 * from removing a worktree under a running agent.
	 */
	endSessionsIn: (paths: readonly string[]) => Promise<string[]>;
	/**
	 * The names of the app's sessions still running in these folders. Before
	 * the winner takes the arena's name, the window puts its sessions to
	 * sleep, to start them again in the new folder: one still running there
	 * stops the pick, since Timber cannot see it and moves the folder.
	 */
	runningIn: (paths: readonly string[]) => Promise<string[]>;
	/** The turns shared with the other commands that change a repository (see ./repository-turns.ts). */
	turns?: RepositoryTurns;
	environment?: Record<string, string | undefined>;
	timeoutMs?: number;
	/** Where the private folder for a result file and the task is made. The system's temporary folder by default. */
	temporaryRoot?: string;
}

/**
 * Arenas of a repository in the app's list. Timber owns every rule about
 * them and checks again right before it acts: nothing here does. Each call
 * runs Timber once and never again by itself. The task text and what Timber
 * printed are never logged here.
 */
export interface ArenaCommands {
	/** `timber __app-arena list`. Read-only. */
	list(repository: string): Promise<ArenaList>;
	/** The arena presets from `timber __app-config read --scope repository`. Read-only. */
	presets(repository: string): Promise<ArenaPresetList>;
	/** `timber __app-arena tools`, run in the repository. Read-only. */
	tools(repository: string): Promise<ArenaToolList>;
	/** `timber __app-arena models <tool>`, run in the repository, for one of the registry's arena tools. Read-only. */
	models(request: { repository: string; tool: string }): Promise<ArenaModelList>;
	/** `timber arena pick <arena> --inspect --json`, and `timber arena pick --help` for whether it has `--take-name`. Read-only. */
	inspect(request: { repository: string; arena: string }): Promise<ArenaInspection>;
	/** `timber arena new ... --no-editor --no-agent --result-file`, in the repository's turn. */
	create(request: NewArenaRequest): Promise<NewArenaResult>;
	/**
	 * `timber arena pick <arena> --winner <label> --result-file`, in the
	 * repository's turn, after ending the app's sessions in the other
	 * attempts. The winner's sessions keep running. With `takeName`, adds
	 * `--take-name`, only when this Timber's help lists it and none of the
	 * app's sessions runs in the winner. An arena that has another kept
	 * attempt is refused before a session ends, whoever asks: its list may be
	 * old. `whyNot` is asked right before the sessions end and again after.
	 */
	pick(request: PickArenaRequest, whyNot?: WhyNoPick): Promise<PickArenaResult>;
	/** `timber __app-arena launch`, run in the attempt's worktree. Read-only: it runs nothing. */
	launch(request: { repository: string; worktree: string; arena: string; attempt: string }): Promise<ArenaLaunch>;
	/**
	 * The pinned base of the arena that has an attempt in this folder (issue 920), for the Changes view to compare it
	 * with: Timber saves no base for an attempt's worktree. Answered from what `list` last read for the repository,
	 * also when that was no list, and only when it was never read, from one read now. Null when the folder is no
	 * attempt, matched by its exact path never by its name, or its worktree is not in Git's list (`git` is not `ok`).
	 * Read-only.
	 */
	attemptBase(repository: string, worktree: string): Promise<ArenaBase | null>;
}

const isFilled = (value: unknown): value is string => typeof value === "string" && value !== "";

/** A failure from before Timber ran, with a diagnostic that says itself what was done. */
function failedWith(diagnostic: string) {
	return { outcome: "failed" as const, ran: false, failure: { command: null, diagnostic, output: null } };
}

/** A failure from before anything ran. Nothing was changed. */
const notRun = (diagnostic: string) => failedWith(`${diagnostic} ${NOTHING_RUN}`);

/** A pick that was stopped right before Timber started: the sessions that ended by then are named. */
const pickStopped = (reason: string, ended: readonly string[]) =>
	ended.length === 0 ? notRun(reason) : failedWith(`${reason} These sessions in the other attempts ended before that: ${ended.join(", ")}. No worktree was removed.`);

export function createArenaCommands(options: ArenaCommandsOptions): ArenaCommands {
	const { timber, isListed, endSessionsIn, runningIn, environment = process.env, timeoutMs = READ_ARENAS_TIMEOUT_MS, temporaryRoot } = options;
	const turns = options.turns ?? createRepositoryTurns();

	const record = (executable: string, args: readonly string[], folder: string, command: string, tooLong: string) => runTimberRecord({
		executable, arguments: args, folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES, command, where: `in ${folder}`, tooLong,
	});

	/** The last answer for each repository, which `attemptBase` reads: a failed read does not replace a list. */
	const lastLists = new Map<string, ArenaList>();
	/** The list `attemptBase` asked for itself, while it is on its way, so reads of the changes meanwhile share it. */
	const firstLists = new Map<string, Promise<ArenaList>>();

	async function listWith(executable: string, repository: string): Promise<ArenaList> {
		const output = await record(executable, ARENA_LIST_ARGUMENTS, repository, ARENA_LIST_COMMAND, "an arena list holds. The arenas were not read.");
		if (!output.ok) return { state: "failed", message: output.message };
		return readArenaList(output.record, output.diagnostic, output.exitCode);
	}

	async function listArenas(repository: string): Promise<ArenaList> {
		// The request comes over the bridge, so its shape is checked and not assumed.
		if (!isFilled(repository)) return { state: "failed", message: "The request for arenas names no repository." };
		const list = await withReadyTimber<ArenaList>({
			timber, isListed, repository, couldNot: `read the arenas of ${repository}`,
			fail: message => ({ state: "failed", message }),
			run: executable => listWith(executable, repository),
		});
		if (list.state !== "failed" || lastLists.get(repository)?.state !== "listed") lastLists.set(repository, list);
		return list;
	}

	/** The list last read, or one read now, once, for a repository whose arenas nobody has read. */
	function knownArenas(repository: string): ArenaList | Promise<ArenaList> {
		const known = lastLists.get(repository) ?? firstLists.get(repository);
		if (known !== undefined) return known;
		const asked = listArenas(repository).finally(() => firstLists.delete(repository));
		firstLists.set(repository, asked);
		return asked;
	}

	/** Whether this Timber's pick has `--take-name`, from its help. False when the help cannot be read. */
	async function takesName(executable: string, repository: string): Promise<boolean> {
		const output = await record(executable, ARENA_PICK_HELP_ARGUMENTS, repository, ARENA_PICK_HELP_COMMAND, "a help text holds.");
		return output.ok && pickTakesName(output.record, output.exitCode);
	}

	/**
	 * Pick removes the other attempts' worktrees, so their sessions end first: Timber never knows about the app's
	 * sessions. The winner's keep running. `whyNot` is asked right before they end, with nothing awaited in between. The
	 * pick asks once more right before Timber starts, since ending them takes a while (`pickStopped`). Answers why the
	 * pick stops here, or the sessions that ended.
	 */
	async function endOthers(attempts: readonly ArenaAttempt[], winner: string, whyNot: WhyNoPick): Promise<ReturnType<typeof notRun> | { ended: string[] }> {
		const others = attempts.filter(attempt => attempt.label !== winner).map(attempt => attempt.path);
		const ending = await runningIn(others);
		const before = whyNot(attempts);
		if (before !== null) return notRun(before);
		const running = await endSessionsIn(others);
		if (running.length > 0) return notRun(`These sessions in the other attempts did not end: ${running.join(", ")}. Close them, then keep ${winner} again.`);
		return { ended: ending };
	}

	/**
	 * Why the winner cannot take the arena's name now, or null: this Timber's help lacks `--take-name`, or a
	 * session of the app still runs in it. Timber moves its folder and cannot see them: the window put them to sleep.
	 */
	async function renameRefusal(executable: string, repository: string, winner: string, path: string): Promise<string | null> {
		if (!await takesName(executable, repository)) return `The Timber found cannot give ${winner} the arena's name. Update Timber, then keep ${winner} again.`;
		const running = await runningIn([path]);
		return running.length > 0 ? `These sessions in ${winner} still run: ${running.join(", ")}. Close them, then keep ${winner} again.` : null;
	}

	const where = (executable: string, repository: string) => ({
		executable,
		folder: repository,
		environment,
		...(temporaryRoot === undefined ? {} : { temporaryRoot }),
	});

	return {
		list: listArenas,

		async presets(repository) {
			if (!isFilled(repository)) return { ok: false, message: "The request for arena presets names no repository." };
			return withReadyTimber<ArenaPresetList>({
				timber, isListed, repository, couldNot: `read the arena presets of ${repository}`,
				fail: message => ({ ok: false, message }),
				run: async executable => {
					// The record says whether logins are saved and holds preset commands: only names and tools leave here.
					const output = await record(executable, APP_CONFIG_READ_ARGUMENTS, repository, APP_CONFIG_READ_COMMAND, "a settings record holds. The presets were not read.");
					if (!output.ok) return { ok: false, message: output.message };
					return readArenaPresets(output.record, output.diagnostic, output.exitCode);
				},
			});
		},

		async tools(repository) {
			if (!isFilled(repository)) return { state: "failed", message: "The request for arena tools names no repository." };
			return withReadyTimber<ArenaToolList>({
				timber, isListed, repository, couldNot: `read the arena tools of ${repository}`,
				fail: message => ({ state: "failed", message }),
				run: async executable => {
					const output = await record(executable, ARENA_TOOLS_ARGUMENTS, repository, ARENA_TOOLS_COMMAND, "a list of tools holds. The tools were not read.");
					if (!output.ok) return { state: "failed", message: output.message };
					return readArenaTools(output.record, output.diagnostic, output.exitCode);
				},
			});
		},

		async models(request) {
			const { repository, tool } = (request ?? {}) as Partial<{ repository: string; tool: string }>;
			if (!isFilled(repository)) return { state: "failed", message: "The request for arena models names no repository." };
			// Only a tool of the registry goes to Timber, never `manual` or other text from the bridge.
			if (typeof tool !== "string" || tool === "manual" || !ARENA_GROUP_TOOLS.includes(tool)) return { state: "failed", message: "The request for arena models names no arena tool of this app." };
			return withReadyTimber<ArenaModelList>({
				timber, isListed, repository, couldNot: `read the ${tool} models for arenas of ${repository}`,
				fail: message => ({ state: "failed", message }),
				run: async executable => {
					const output = await record(executable, arenaModelsArguments(tool), repository, arenaModelsCommand(tool), "a list of models holds. The models were not read.");
					if (!output.ok) return { state: "failed", message: output.message };
					return readArenaModels(output.record, output.diagnostic, output.exitCode, tool);
				},
			});
		},

		async inspect(request) {
			const { repository, arena } = (request ?? {}) as Partial<{ repository: string; arena: string }>;
			if (!isFilled(repository) || !isArenaName(arena)) return { state: "failed", message: "The request to compare an arena's attempts is not complete." };
			return withReadyTimber<ArenaInspection>({
				timber, isListed, repository, couldNot: `compare the attempts of ${arena}`,
				fail: message => ({ state: "failed", message }),
				run: async executable => {
					const [output, takes] = await Promise.all([
						record(executable, arenaInspectArguments(arena), repository, arenaInspectCommand(arena), "a comparison holds. The attempts were not compared."),
						takesName(executable, repository),
					]);
					if (!output.ok) return { state: "failed", message: output.message };
					const inspection = readArenaInspection(output.record, output.diagnostic, output.exitCode, arena);
					return inspection.state === "inspected" ? { ...inspection, takesName: takes } : inspection;
				},
			});
		},

		async create(request) {
			const { repository, name, task, groups, base } = (request ?? {}) as Partial<NewArenaRequest>;
			const refused = (diagnostic: string): NewArenaResult => ({ ...notRun(diagnostic), arena: null });
			if (!isFilled(repository) || typeof name !== "string" || typeof task !== "string" || !Array.isArray(groups) || (base !== null && typeof base !== "string")) {
				return refused("The request for timber arena new is not complete.");
			}
			const problem = newArenaProblem({ name, task, groups, base });
			if (problem !== null) return refused(problem);
			return turns.inTurn(repository, () => withReadyTimber<NewArenaResult>({
				timber, isListed, repository, couldNot: "start timber arena new", fail: refused,
				run: async executable => readNewArenaResult(await runTimberWithResultFile({
					...where(executable, repository),
					command: "arena-new",
					// The task goes in a new private file beside the result, and is never an argument.
					input: { bytes: new TextEncoder().encode(task), shownAs: TASK_FILE_PLACEHOLDER },
					arguments: (resultFile, taskFile) => arenaNewArguments({ name, groups, base }, taskFile, resultFile),
				})),
			}));
		},

		async pick(request, whyNot = () => null) {
			const { repository, arena, winner, takeName } = (request ?? {}) as Partial<PickArenaRequest>;
			const refused = (diagnostic: string): PickArenaResult => ({ ...notRun(diagnostic), pick: null });
			if (!isFilled(repository) || !isArenaName(arena) || !isAttemptLabel(winner) || (takeName !== undefined && typeof takeName !== "boolean")) return refused("The request for timber arena pick is not complete.");
			const renaming = takeName === true;
			return turns.inTurn(repository, () => withReadyTimber<PickArenaResult>({
				timber, isListed, repository, couldNot: "start timber arena pick", fail: refused,
				run: async executable => {
					// Read afresh right before the pick: which folders are attempts is Timber's to say, not the window's.
					const list = await listWith(executable, repository);
					if (list.state !== "listed") return refused(list.state === "unsupported" ? "The Timber found has no arenas for apps." : `The arenas could not be read: ${list.message}`);
					const listed = arenaOf(list, arena);
					if (listed === null) return refused(`Timber lists no arena called ${arena}.`);
					if (listed.outcome !== "read") return refused(`Timber could not read the arena ${arena}: ${listed.diagnostic}`);
					// Whoever asks may have an old list: Timber itself would let another attempt win, and remove the one kept.
					const kept = otherKeptRefusal(listed.winner, winner);
					if (kept !== null) return refused(kept);
					const chosen = listed.attempts.find(attempt => attempt.label === winner);
					if (chosen === undefined) return refused(`Timber lists no attempt ${winner} in arena ${arena}.`);
					const unready = renaming ? await renameRefusal(executable, repository, winner, chosen.path) : null;
					if (unready !== null) return refused(unready);
					const others = await endOthers(listed.attempts, winner, whyNot);
					if (!("ended" in others)) return { ...others, pick: null };
					const ran = await runTimberWithResultFile({
						...where(executable, repository),
						command: "arena-pick",
						arguments: resultFile => arenaPickArguments({ arena, winner, takeName: renaming }, resultFile),
						whyNot: () => whyNot(listed.attempts),
					});
					return ran.stopped === undefined ? readPickArenaResult(ran, { arena, winner, takeName: renaming }) : { ...pickStopped(ran.stopped, others.ended), pick: null };
				},
			}));
		},

		async attemptBase(repository, worktree) {
			if (!isFilled(repository) || !isFilled(worktree)) return null;
			const list = await knownArenas(repository);
			if (list.state !== "listed") return null;
			for (const arena of list.arenas) {
				if (arena.outcome === "read" && arena.attempts.some(attempt => attempt.path === worktree && attempt.git === "ok")) return arena.base;
			}
			return null;
		},

		async launch(request) {
			const { repository, worktree, arena, attempt } = (request ?? {}) as Partial<{ repository: string; worktree: string; arena: string; attempt: string }>;
			if (!isFilled(repository) || !isFilled(worktree) || !isArenaName(arena) || !isAttemptLabel(attempt)) return { outcome: "failed", message: "The request to start an attempt's agent is not complete. Nothing was started." };
			return withReadyTimber<ArenaLaunch>({
				timber, isListed, repository, couldNot: `ask Timber how to start ${attempt}`,
				fail: message => ({ outcome: "failed", message: `${message} Nothing was started.` }),
				run: async executable => {
					const output = await record(executable, arenaLaunchArguments(arena, attempt), worktree, arenaLaunchCommand(arena, attempt), "a launch record holds. Nothing was started.");
					if (!output.ok) return { outcome: "failed", message: `${output.message} Nothing was started.` };
					return readArenaLaunch(output.record, output.diagnostic, output.exitCode, arena, attempt);
				},
			});
		},
	};
}
