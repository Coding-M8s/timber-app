import { type EngineCoreParts, createEngineCore } from "../../src/bun/engine-core";
import { type PhoneCore, phoneHandlers } from "../../src/bun/phone-handlers";
import { createWakes } from "../../src/bun/engine-parts";
import type { TerminalSessions } from "../../src/bun/terminals";
import type { PhoneHandlers } from "../../src/bun/phone-bridge";

/**
 * The one builder of the engine core's parts for tests (issue 1036): every
 * part a test does not give is a stand-in. A part that only hears, such as the
 * saved sessions, the alerts, or the events, does nothing; any other throws
 * when asked, naming what was asked, so a test never passes on an answer it did
 * not choose. A part that is an object may be given only some of its members:
 * the others throw as one not given does.
 */
const OBJECT_PARTS = [
	"repositories", "shown", "preferences", "fileChanges", "terminals", "commitHistory", "textSearch", "textReplace", "fileOverlaps", "repositoryFacts", "botOverviews",
	"botSwitch", "watchRunner", "sidebarTags", "worktrees", "files", "find", "folders", "fileList", "arenas", "windowPick", "done", "reads", "dispatches", "speech", "backups", "branchDelete", "phoneReports", "crew", "crewPlans", "followUps", "workerLimits", "reviewLoops", "scorecard", "planLimits", "usage", "orchestratorSwitches", "landings", "reviews", "chops",
] as const;
type ObjectPart = typeof OBJECT_PARTS[number];

export type PartsOverrides = Partial<Omit<EngineCoreParts, ObjectPart | "phone">> & {
	[Part in Exclude<ObjectPart, "terminals">]?: Partial<EngineCoreParts[Part]>;
} & {
	phone?: Partial<EngineCoreParts["phone"]>;
	/** The saved sessions behind the `wakes` a test does not give. None sleep by default. */
	saved?: Partial<Parameters<typeof createWakes>[0]>;
	/** The terminals, with what `wakes` asks of them. */
	terminals?: Partial<TerminalSessions>;
};

/** A part with the members given, whose every other member throws when called, naming it. */
function notGiven<Part extends object>(name: string, given: Partial<Part> = {}): Part {
	return new Proxy(given, {
		get: (target, member) => {
			if (member === "then") return undefined;
			const given = Reflect.get(target, member);
			if (given !== undefined) return given;
			return () => {
				throw new Error(`The test gave no ${name}.${String(member)}.`);
			};
		},
	}) as Part;
}

/** A function part that throws when called, naming it. */
const notGivenCall = (name: string) => () => {
	throw new Error(`The test gave no ${name}.`);
};

const quiet = () => undefined;

export function fakeEngineParts(overrides: PartsOverrides = {}): EngineCoreParts {
	const { phone, saved, ...rest } = overrides;
	const objects = Object.fromEntries(OBJECT_PARTS.map(name => [name, notGiven<object>(name, overrides[name] ?? {})])) as unknown as Pick<EngineCoreParts, ObjectPart>;
	return {
		readBranches: notGivenCall("readBranches"),
		timber: notGivenCall("timber"),
		reviewSeen: notGivenCall("reviewSeen"),
		recordings: { save: notGivenCall("recordings.save") },
		baseRefs: { read: notGivenCall("baseRefs.read"), fetchRemote: notGivenCall("baseRefs.fetchRemote"), sync: notGivenCall("baseRefs.sync"), undo: notGivenCall("baseRefs.undo") },
		createPullRequest: notGivenCall("createPullRequest"),
		runSyncAction: notGivenCall("runSyncAction"),
		readAlign: notGivenCall("readAlign"),
		readForcePush: notGivenCall("readForcePush"),
		readContainers: notGivenCall("readContainers"),
		expectedContainers: notGivenCall("expectedContainers"),
		windows: false,
		actOnContainers: notGivenCall("actOnContainers"),
		listArenas: notGivenCall("listArenas"),
		addRepositoryFolder: notGivenCall("addRepositoryFolder"),
		removeRepository: notGivenCall("removeRepository"),
		keyPlaces: notGivenCall("keyPlaces"),
		readLimitsAgain: notGivenCall("readLimitsAgain"),
		unlockKeys: notGivenCall("unlockKeys"),
		computers: { list: notGivenCall("computers.list"), add: notGivenCall("computers.add"), rename: notGivenCall("computers.rename"), remove: notGivenCall("computers.remove"), check: notGivenCall("computers.check") },
		unsavedOnDesktop: notGivenCall("unsavedOnDesktop"),
		unsavedWorktrees: notGivenCall("unsavedWorktrees"),
		// What only hears.
		sessionLayout: { changed: quiet, attend: quiet, sleepingOrchestratorWorktrees: () => [], asleep: () => [] },
		// The real one, as the app builds it, over the terminals and the finders here (issue 1164).
		wakes: createWakes({ sleepingIn: () => [], restored: quiet, giveBack: quiet, snooze: quiet, ...saved }, notGiven<TerminalSessions>("terminals", overrides.terminals), objects.find),
		events: { tell: quiet, tellPhone: quiet },
		alerts: { changed: quiet, review: quiet },
		phoneAlerts: { changed: quiet, review: quiet },
		phoneBells: { changed: quiet },
		orchestration: { terminalChanged: quiet },
		seeSession: quiet,
		watching: { window: quiet },
		worktreeEdits: { want: async () => undefined },
		afterPreferencesSaved: quiet,
		changed: quiet,
		// Holds nothing: the app's own record is tried in tests/removals.test.ts and tests/phone-removal.test.ts.
		removals: { run: (_request, _by, work) => work(), holds: () => false },
		...rest,
		...objects,
		phone: { commitHistory: notGiven("phone.commitHistory"), textSearch: notGiven("phone.textSearch"), ...phone },
	};
}

/** The phone's build over these parts. */
export const phoneCoreOf = (overrides: PartsOverrides = {}): PhoneCore => createEngineCore(fakeEngineParts(overrides), { by: "phone" });

/** The bridge's handler table over these parts, as src/bun/index.ts gives it to each phone bridge. */
export const phoneTable = (overrides: PartsOverrides = {}): PhoneHandlers => phoneHandlers(phoneCoreOf(overrides));
