import { type BotList, type ListedBot, UNSUPPORTED_BOTS_MESSAGE } from "../../shared/bots";
import type { Engine } from "../../shared/engine";
import type { EmitEngineEvent } from "../../shared/engine-events";
import { type WatchJobState, type WatchJobs, WATCH_NOT_LISTED, named, noWatchJob, watchRefusal, watchRunRefused } from "../../shared/watch";
import { nextRun } from "../../shared/watch-schedule";

/** The part of the engine about the jobs of watch bots. */
export type WatchCapabilities = Pick<Engine, "readWatchJobs" | "runWatchJob">;

export interface WatchControls {
	/** Decide how a job stands from now on, and tell the window. */
	setWatchJob(repository: string, bot: string, job: string, state: Partial<WatchJobState>): void;
	/** Every job run asked and accepted, oldest first. */
	watchRuns(): { repository: string; bot: string; job: string }[];
}

interface MockWatchOptions {
	/** Whether a path is a repository in the list. */
	listed: (repository: string) => boolean;
	listBots: (repository: string) => Promise<BotList>;
	/** Whether this machine holds the bot token of the bot's Slack app. */
	connected: (repository: string, bot: ListedBot) => boolean;
	/** How long a run takes. */
	delay: () => number;
	emit: EmitEngineEvent;
}

const UNRUN: WatchJobState = { lastRunAt: null, nextRunAt: null, failure: null, failedSources: [], running: false };

/** Jobs as the main process's runner answers for them, running no command and posting nothing. */
export function createMockWatch(options: MockWatchOptions): WatchCapabilities & WatchControls {
	const jobs: Record<string, WatchJobs> = {};
	const runs: { repository: string; bot: string; job: string }[] = [];

	function change(repository: string, bot: string, job: string, state: Partial<WatchJobState>): void {
		const bots = jobs[repository] ??= {};
		const own = named(bots, bot) ?? (bots[bot] = {});
		own[job] = { ...UNRUN, ...named(own, job), ...state };
		options.emit("watchJobsChanged", repository);
	}

	return {
		async readWatchJobs(repository) {
			if (!options.listed(repository)) return {};
			const read: WatchJobs = structuredClone(jobs[repository] ?? {});
			const list = await options.listBots(repository);
			if (list.state !== "listed") return read;
			for (const bot of list.bots) {
				const watch = bot.settings?.watch;
				if (watch === undefined || watchRefusal(bot.name, bot, options.connected(repository, bot)) !== null) continue;
				const own = named(read, bot.name) ?? (read[bot.name] = {});
				for (const [job, times] of Object.entries(watch.jobs)) own[job] = { ...UNRUN, nextRunAt: nextRun(times, watch.timezone, Date.now()), ...named(named(jobs[repository], bot.name), job) };
			}
			return read;
		},
		async runWatchJob(repository, name, job) {
			if (!options.listed(repository)) return watchRunRefused(WATCH_NOT_LISTED);
			const list = await options.listBots(repository);
			if (list.state !== "listed") return watchRunRefused(list.state === "failed" ? list.message : UNSUPPORTED_BOTS_MESSAGE);
			const bot = list.bots.find(each => each.name === name);
			const why = watchRefusal(name, bot, bot !== undefined && options.connected(repository, bot));
			if (why !== null) return watchRunRefused(why);
			if (named(bot?.settings?.watch?.jobs, job) === undefined) return watchRunRefused(noWatchJob(name, job));
			runs.push({ repository, bot: name, job });
			change(repository, name, job, { running: true });
			setTimeout(() => change(repository, name, job, { running: false, lastRunAt: Date.now(), failure: null }), options.delay());
			return { ok: true };
		},
		setWatchJob: change,
		watchRuns: () => runs.map(run => ({ ...run })),
	};
}
