import { messageOf } from "../shared/error-message";
import { type WatchBotRecord, type WatchRecords, emptyWatchRecord, named } from "../shared/watch";
import type { SettingsHolder } from "./settings";

/**
 * The watch bot records part of the settings file (issue 1553; see
 * `WatchBotRecord` in ../shared/watch.ts). What is held here in memory is
 * the truth from the first read on, and each change saves all of it: a save
 * that fails never has a run post again what Slack already accepted, and the
 * next change saves it too.
 */
export interface SavedWatchRecords {
	/** Every record, by primary checkout and bot. */
	all(): Promise<WatchRecords>;
	/** One repository's records by bot. */
	load(repository: string): Promise<Readonly<Record<string, WatchBotRecord>>>;
	/** One bot's record, empty with none. */
	read(repository: string, bot: string): Promise<WatchBotRecord>;
	/** Change one bot's record. Never throws: a save that failed is logged. */
	change(repository: string, bot: string, next: (record: WatchBotRecord) => WatchBotRecord): Promise<void>;
}

export function createSavedWatchRecords(settings: SettingsHolder, warn: (message: string) => void = console.warn): SavedWatchRecords {
	let loading: Promise<WatchRecords> | null = null;
	let records: WatchRecords = {};
	const load = () => loading ??= settings.current().then(current => records = structuredClone(current.watchRecords ?? {}));
	const read = (repository: string, bot: string) => named(named(records, repository), bot) ?? emptyWatchRecord();

	return {
		async all() {
			await load();
			return records;
		},
		async load(repository) {
			await load();
			return named(records, repository) ?? {};
		},
		async read(repository, bot) {
			await load();
			return read(repository, bot);
		},
		async change(repository, bot, next) {
			try {
				await load();
				const before = read(repository, bot);
				const after = next(before);
				if (after === before) return;
				records = { ...records, [repository]: { ...records[repository], [bot]: after } };
				await settings.inTurn(async () => settings.save({ ...await settings.current(), watchRecords: records }));
			} catch (error) {
				warn(`Could not save the records of the watch bot ${bot}: ${messageOf(error)}`);
			}
		},
	};
}
