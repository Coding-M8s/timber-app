import { type SavedMerges, readSavedMerges } from "./crew-merge";
import { type CheckReturn, readCheckReturns } from "./check-return";
import { type CrewPlanSaved, isEmptyCrewPlan, readCrewPlanSaved } from "./crew-plan";
import { type FollowUp, readFollowUps } from "./follow-up";
import { type LeadRecord, readLead } from "./orchestrator-switch";
import { type ReviewLoopRecord, readReviewLoops } from "./review-loop";
import { type ScorecardEntry, readScorecardEntries } from "./scorecard";
import { type SwitchRecord, readSwitches } from "./worker-limit";
import { type BotApprovals, type BotSkips, type BotWorktrees, readBotApprovals, readBotSkips, readBotWorktrees } from "./bots";
import { type ChopApprovals, readChopApprovals } from "./chops";
import { type ForcePushMarks, readForcePushMarks } from "./git-fetch";
import { type SeenReviews, readSeenReviews } from "./review-rounds";
import { DEFAULT_CHOPS_WIDTH, type Layout, readLayout } from "./layout";
import { type RepositoryGroup, readGroups } from "./repository-groups";
import { isAgentName } from "./repository-agents";
import { type PortAddresses, readPortAddresses } from "./port-addresses";
import { type Preferences, readPreferences, writePreferences } from "./preferences";
import { type SidebarIcons, hasIcons, readIcons, writeIcons } from "./sidebar-icons";
import { sidebarFiltersOn } from "./sidebar-filters";
import { type SlackItemsByRepository, readSlackItems } from "./slack-items";
import { type WatchRecords, readWatchRecords } from "./watch";
import { type SavedWindow, readSavedWindow } from "./window-frame";
import { type TagColor, isTagColor, readWorktreeTags } from "./worktree-tags";
import { isArenaName } from "./arenas";
import { type DispatchedWorker, isWorkerLimit, readDispatchedWorkers } from "./dispatch";
import { type QueuedTask, readDispatchQueue } from "./dispatch-queue";

/**
 * What the app remembers between runs. Parsing and formatting are pure; the
 * main process reads and writes the file (see src/bun/settings.ts).
 */
export interface SavedRepository {
	/** Absolute path of the primary checkout, as Git reported it when the repository was added. */
	path: string;
	/**
	 * The repository's common Git directory, with links resolved. Every worktree
	 * of a repository shares it, so it tells whether a picked folder is already
	 * in the list.
	 */
	commonDir: string;
	/** The id of the group it is shown in. Absent when it is not in a group. */
	group?: string;
	/**
	 * The name of the saved agent that is its default (see
	 * ./repository-agents.ts). Absent for the first agent found, and in files
	 * written before repositories could name one.
	 */
	agent?: string;
	/**
	 * The tags of its worktrees other than Work (issue 409), by the worktree's
	 * path as Git registered it, each a tag's id from the preferences. Absent
	 * while every worktree is Work, and in older files.
	 */
	worktreeTags?: Record<string, string>;
	/** The color of its header in the sidebar, one of the theme's tag colors. Absent for none. */
	color?: TagColor;
	/**
	 * The colors of its arenas' headers in the sidebar (issue 891), by the
	 * arena's name. An arena that is gone loses its entry. Absent while no
	 * arena has a color, and in older files.
	 */
	arenaColors?: Record<string, TagColor>;
	/**
	 * The paths of the repository's worktrees in the order the person arranged
	 * them in the sidebar. A worktree it does not name is shown after the ones
	 * it names. Absent until a worktree is moved, and in older files.
	 */
	worktreeOrder?: string[];
	/**
	 * The workers Dispatch made (issue 1091), each with its issue or quick
	 * fix, workflow, and agent, as Timber does not keep a worktree's workflow. A worktree
	 * that is gone loses its entry. Absent while there are none, and in older
	 * files.
	 */
	dispatched?: DispatchedWorker[];
	/** The issues and quick fixes that wait to be dispatched, in order (issue 1092). Absent while there are none, and in older files. */
	dispatchQueue?: QueuedTask[];
	/** Workers at once. Absent until the person changes it, and in older files. */
	workersAtOnce?: number;
	/** The orchestrator's plan, its approval, and Pause (issue 1238). Absent while there are none, and in older files. */
	crewPlan?: CrewPlanSaved;
	/** The follow-ups that wait for a worker (issue 1239). Absent while there are none, and in older files. */
	followUps?: FollowUp[];
	/** The agents each worker was switched between (issue 1247, ./worker-limit.ts). */
	switches?: SwitchRecord[];
	/** What was sent for each worker's failing checks (issue 1246). */
	checkReturns?: CheckReturn[];
	/** The pull requests the plan merges (issue 1554, ./crew-merge.ts). */
	merges?: SavedMerges;
	/** Who led the orchestrator's run (issue 1249, ./orchestrator-switch.ts). */
	lead?: LeadRecord;
	/** Where each worker's review rounds stand (issue 1245). */
	reviews?: ReviewLoopRecord[];
	/** The scorecard of its dispatched workers (issue 1248). */
	scorecard?: ScorecardEntry[];
}

export interface Settings {
	repositories: SavedRepository[];
	/**
	 * The groups the sidebar gathers repositories into, in the order shown
	 * among those that share a parent. A group inside another names it in
	 * `parent`. Absent until the person makes one, and in files written before
	 * groups existed.
	 */
	groups?: RepositoryGroup[];
	/**
	 * How the window was arranged. Absent until the person first changes the
	 * layout, and in files written before the app remembered it.
	 */
	layout?: Layout;
	/**
	 * The app's own settings, chosen in the Settings dialog. Absent until the
	 * person first saves one, and in files written before the app had them.
	 */
	preferences?: Preferences;
	/**
	 * Branches marked force-pushed that the person has not seen yet, by
	 * repository, so the marks outlive a restart. Absent when there are none.
	 */
	forcePushes?: ForcePushMarks;
	/**
	 * The last review round the person saw of each branch, by repository
	 * (issue 731), so a round already seen stays quiet after a restart.
	 * Absent when there are none.
	 */
	reviewsSeen?: SeenReviews;
	/**
	 * Where the window was and how large. Absent until the window is first
	 * moved or resized, and in files written before the app remembered it.
	 */
	window?: SavedWindow;
	/**
	 * The texts of repository chops the person agreed to run, as digests, by
	 * the repository's primary checkout (see `ChopApprovals` in ./chops.ts).
	 * Absent when there are none.
	 */
	chopApprovals?: ChopApprovals;
	/**
	 * The bots turned on or approved on this machine, by the repository's
	 * primary checkout, each with the pair of digests approved last (see
	 * `BotApprovals` in ./bots.ts). Absent when there are none.
	 */
	botApprovals?: BotApprovals;
	/**
	 * The worktrees bots took on this machine, by the repository's primary
	 * checkout, with the bot and the issue (see `BotWorktrees` in ./bots.ts).
	 * Absent when there are none.
	 */
	botWorktrees?: BotWorktrees;
	/** Each bot's skipped issues, by the repository's primary checkout (see `BotSkips` in ./bots.ts). Absent when there are none. */
	botSkips?: BotSkips;
	/** What each watch bot posted and when its jobs ran, by the repository's primary checkout (see `WatchRecords` in ./watch.ts). Absent when there are none. */
	watchRecords?: WatchRecords;
	/** The issues Slack calls made on this machine, with their threads, by the repository's primary checkout (see `SlackItem` in ./slack-items.ts). Absent when there are none. */
	slackItems?: SlackItemsByRepository;
	/**
	 * The icons of repositories, by primary checkout, and of groups, by id,
	 * each a bundled icon or an image kept here in base64. Absent when there
	 * are none, and in files written before icons existed.
	 */
	icons?: SidebarIcons;
	/**
	 * The address templates of repositories' ports, by primary checkout, such
	 * as `http://www.example.localhost:{port}` (see ./port-addresses.ts). For
	 * this machine only. Absent when there are none, and in files written
	 * before they existed.
	 */
	portAddresses?: PortAddresses;
}

export const SETTINGS_VERSION = 1;

export function emptySettings(): Settings {
	return { repositories: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The paths of a saved worktree order: strings that are not empty, each once. Anything else is dropped. */
export function readWorktreeOrder(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const paths: string[] = [];
	for (const path of value) {
		if (typeof path === "string" && path !== "" && !paths.includes(path)) paths.push(path);
	}
	return paths;
}

function readRepository(value: unknown): SavedRepository | null {
	if (!isRecord(value)) return null;
	const { path, commonDir } = value;
	if (typeof path !== "string" || path === "" || typeof commonDir !== "string" || commonDir === "") return null;
	return { path, commonDir };
}

/**
 * Read the text of a settings file. Null when it is damaged: not JSON, not
 * this version, or holding an entry that is not a saved repository. A damaged
 * file is never half-read, so a later save cannot quietly drop part of it.
 *
 * The groups, the layout, the preferences, the force-push marks, the window, the chop and bot approvals, the icons, and the port addresses are the exception,
 * because they are only a convenience: a part that cannot be read falls back to the defaults (see
 * `readGroups`, `readLayout`, `readPreferences`, and `readSavedWindow`) and never costs the
 * repository list. A repository's group that names no readable group is dropped, and the repository kept, and so is a default agent that is not a name. A group's
 * `parent` that is unknown, loops, or nests too deep is dropped, and the group goes to the top level. An icon that cannot be
 * read, or whose repository or group is not listed, is dropped on its own (see `readIcons`), and so is a port address (see `readPortAddresses`).
 */
export function parseSettings(text: string): Settings | null {
	const value = readSettingsRecord(text);
	if (!value) return null;
	const listed = value.repositories ?? [];
	if (!Array.isArray(listed)) return null;

	const groups = readGroups(value.groups);
	const repositories = readRepositories(listed, groups);
	if (!repositories) return null;
	const settings: Settings = { repositories };
	if (groups.length > 0) settings.groups = groups;
	Object.assign(settings, layoutFields(value), windowFields(value));
	Object.assign(settings, botFields(value));
	if (value.icons !== undefined) {
		const icons = readIcons(value.icons, repositories.map(({ path }) => path), groups.map(({ id }) => id));
		if (hasIcons(icons)) settings.icons = icons;
	}
	Object.assign(settings, portAddressField(value.portAddresses, repositories));
	return settings;
}

/** The parsed record of a settings file of this version, or null when the text is not JSON or not this version. */
function readSettingsRecord(text: string): Record<string, unknown> | null {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	return isRecord(value) && value.version === SETTINGS_VERSION ? value : null;
}

/** The listed repositories, the first of any repeated one kept, or null when an entry is not a saved repository. */
function readRepositories(listed: readonly unknown[], groups: readonly RepositoryGroup[]): SavedRepository[] | null {
	const repositories: SavedRepository[] = [];
	for (const entry of listed) {
		const repository = readRepository(entry);
		if (!repository) return null;
		// A file edited by hand may repeat a repository. Keep the first.
		if (!repositories.some(known => known.path === repository.path || known.commonDir === repository.commonDir)) {
			readRepositoryLinks(repository, entry as Record<string, unknown>, groups);
			readRepositoryLook(repository, entry as Record<string, unknown>);
			repositories.push(repository);
		}
	}
	return repositories;
}

/** Set a repository's group and default agent from its entry, each dropped on its own when it cannot be read. */
function readRepositoryLinks(repository: SavedRepository, entry: Record<string, unknown>, groups: readonly RepositoryGroup[]): void {
	// A group that names none of the groups read is dropped, never the repository.
	const { group, agent } = entry;
	if (typeof group === "string" && groups.some(known => known.id === group)) repository.group = group;
	// One that is no agent's name is dropped too. One that names no saved agent is kept: it starts nothing, rather than another agent.
	if (isAgentName(agent)) repository.agent = agent;
}

/** Set a repository's worktree tags, color, worktree order, and what Dispatch keeps from its entry, each dropped on its own when it cannot be read. */
function readRepositoryLook(repository: SavedRepository, entry: Record<string, unknown>): void {
	const { worktreeTags, color, arenaColors, worktreeOrder, dispatched, dispatchQueue, workersAtOnce, crewPlan, followUps, switches, checkReturns, merges, reviews, lead, scorecard } = entry;
	// Tags and a color that cannot be read cost only themselves.
	const tags = readWorktreeTags(worktreeTags);
	if (Object.keys(tags).length > 0) repository.worktreeTags = tags;
	if (isTagColor(color)) repository.color = color;
	// So does an arena's color: the others are kept.
	const arenas = readArenaColors(arenaColors);
	if (Object.keys(arenas).length > 0) repository.arenaColors = arenas;
	// An order that cannot be read costs only itself.
	const order = readWorktreeOrder(worktreeOrder);
	if (order.length > 0) repository.worktreeOrder = order;
	// A worker that cannot be read costs only itself.
	const workers = readDispatchedWorkers(dispatched);
	if (workers.length > 0) repository.dispatched = workers;
	// So does a queued issue, and the limit.
	const queue = readDispatchQueue(dispatchQueue);
	if (queue.length > 0) repository.dispatchQueue = queue;
	if (isWorkerLimit(workersAtOnce)) repository.workersAtOnce = workersAtOnce;
	const plan = readCrewPlanSaved(crewPlan);
	if (plan !== null) repository.crewPlan = plan;
	const waiting = readFollowUps(followUps);
	if (waiting.length > 0) repository.followUps = waiting;
	const switched = readSwitches(switches);
	if (switched.length > 0) repository.switches = switched;
	const sent = readCheckReturns(checkReturns);
	if (sent.length > 0) repository.checkReturns = sent;
	const merging = readSavedMerges(merges);
	if (merging !== null) repository.merges = merging;
	const led = readLead(lead);
	if (led !== null) repository.lead = led;
	const loops = readReviewLoops(reviews);
	if (loops.length > 0) repository.reviews = loops;
	const scored = readScorecardEntries(scorecard);
	if (scored.length > 0) repository.scorecard = scored;
}

/** A saved repository's arena colors, read: each key an arena's name in Timber's form, each value a color. Anything else is dropped on its own. */
export function readArenaColors(value: unknown): Record<string, TagColor> {
	const read: Record<string, TagColor> = {};
	if (typeof value !== "object" || value === null || Array.isArray(value)) return read;
	for (const [name, color] of Object.entries(value)) {
		if (isArenaName(name) && isTagColor(color)) read[name] = color;
	}
	return read;
}

/** The layout, preferences, and force-push marks of a settings file, each left out when absent or empty. */
function layoutFields(value: Record<string, unknown>): Pick<Settings, "layout" | "preferences" | "forcePushes" | "reviewsSeen"> {
	const fields: Pick<Settings, "layout" | "preferences" | "forcePushes" | "reviewsSeen"> = {};
	if (value.layout !== undefined) fields.layout = readLayout(value.layout);
	if (value.preferences !== undefined) fields.preferences = readPreferences(value.preferences);
	if (value.forcePushes !== undefined) {
		const forcePushes = readForcePushMarks(value.forcePushes);
		if (Object.keys(forcePushes).length > 0) fields.forcePushes = forcePushes;
	}
	const reviewsSeen = readSeenReviews(value.reviewsSeen);
	if (Object.keys(reviewsSeen).length > 0) fields.reviewsSeen = reviewsSeen;
	return fields;
}

/** The window and chop approvals of a settings file, each left out when absent or empty. */
function windowFields(value: Record<string, unknown>): Pick<Settings, "window" | "chopApprovals"> {
	const fields: Pick<Settings, "window" | "chopApprovals"> = {};
	const window = readSavedWindow(value.window);
	if (window) fields.window = window;
	const chopApprovals = readChopApprovals(value.chopApprovals);
	if (Object.keys(chopApprovals).length > 0) fields.chopApprovals = chopApprovals;
	return fields;
}

/** What a settings file keeps about bots, each part read as it would be from the file and left out when it holds none. */
function botFields(value: Partial<Record<"botApprovals" | "botWorktrees" | "botSkips" | "slackItems" | "watchRecords", unknown>>): Pick<Settings, "botApprovals" | "botWorktrees" | "botSkips" | "slackItems" | "watchRecords"> {
	const fields: Pick<Settings, "botApprovals" | "botWorktrees" | "botSkips" | "slackItems" | "watchRecords"> = {};
	const botApprovals = readBotApprovals(value.botApprovals);
	if (Object.keys(botApprovals).length > 0) fields.botApprovals = botApprovals;
	const botWorktrees = readBotWorktrees(value.botWorktrees);
	if (Object.keys(botWorktrees).length > 0) fields.botWorktrees = botWorktrees;
	const botSkips = readBotSkips(value.botSkips);
	if (Object.keys(botSkips).length > 0) fields.botSkips = botSkips;
	const slackItems = readSlackItems(value.slackItems);
	if (Object.keys(slackItems).length > 0) fields.slackItems = slackItems;
	const watchRecords = readWatchRecords(value.watchRecords);
	if (Object.keys(watchRecords).length > 0) fields.watchRecords = watchRecords;
	return fields;
}

/** The port address templates of the listed repositories, as read from the file, and left out when there are none. */
function portAddressField(value: unknown, repositories: readonly SavedRepository[]): Pick<Settings, "portAddresses"> {
	const portAddresses = readPortAddresses(value, repositories.map(({ path }) => path));
	return Object.keys(portAddresses).length > 0 ? { portAddresses } : {};
}

/** A list of paths or ids under its name, only when it holds any, so a file written before it stays as it was. */
function listWhenAny<Name extends string>(name: Name, list: readonly string[]): Partial<Record<Name, string[]>> {
	return list.length > 0 ? { [name]: [...list] } as Record<Name, string[]> : {};
}

/** The field named `name` holding a copy of `record`, or nothing when the record is empty, so a file without it stays as it was. */
function recordWhenAny<Name extends string, Value>(name: Name, record: Readonly<Record<string, Value>>): Partial<Record<Name, Record<string, Value>>> {
	return Object.keys(record).length > 0 ? { [name]: structuredClone(record) } as Record<Name, Record<string, Value>> : {};
}

/** A repository as written to a settings file, its optional parts only when set. */
function writeRepository({ path, commonDir, group, agent, ...look }: SavedRepository) {
	return {
		path,
		commonDir,
		...(group === undefined ? {} : { group }),
		...(agent === undefined ? {} : { agent }),
		...writeRepositoryLook(look),
	};
}

/** A repository's worktree tags, colors, worktree order, and what Dispatch keeps as written, each only once set, so an older file stays as it was. */
function writeRepositoryLook({ worktreeTags, color, arenaColors, worktreeOrder, dispatched, dispatchQueue, workersAtOnce, crewPlan, followUps, switches, checkReturns, merges, reviews, lead, scorecard }: Omit<SavedRepository, "path" | "commonDir" | "group" | "agent">) {
	return {
		// Written only once a worktree has a tag other than Work, or the header a color.
		...(worktreeTags && Object.keys(worktreeTags).length > 0 ? { worktreeTags: readWorktreeTags(worktreeTags) } : {}),
		...(isTagColor(color) ? { color } : {}),
		// Written only once an arena's header has a color.
		...(arenaColors && Object.keys(arenaColors).length > 0 ? { arenaColors: readArenaColors(arenaColors) } : {}),
		// Written only once a worktree was moved.
		...(worktreeOrder && worktreeOrder.length > 0 ? { worktreeOrder: readWorktreeOrder(worktreeOrder) } : {}),
		// Written only once an issue was dispatched.
		...(dispatched && dispatched.length > 0 ? { dispatched: readDispatchedWorkers(dispatched) } : {}),
		...(dispatchQueue && dispatchQueue.length > 0 ? { dispatchQueue: readDispatchQueue(dispatchQueue) } : {}),
		...(isWorkerLimit(workersAtOnce) ? { workersAtOnce } : {}),
		...writeWaiting(crewPlan, followUps),
		...writeWorkerRecords(switches, checkReturns, reviews),
		...writeMerges(merges),
		...writeLead(lead),
		...(scorecard && scorecard.length > 0 ? { scorecard: readScorecardEntries(scorecard) } : {}),
	};
}

/** What the plan merges, once there is anything. */
function writeMerges(merges: SavedMerges | undefined) {
	const read = readSavedMerges(merges);
	return read === null ? {} : { merges: read };
}

/** Who led, once it is known. */
function writeLead(lead: LeadRecord | undefined) {
	const read = readLead(lead);
	return read === null ? {} : { lead: read };
}

/** The orchestrator's plan and the follow-ups that wait, each only once there is one. */
function writeWaiting(crewPlan: CrewPlanSaved | undefined, followUps: FollowUp[] | undefined) {
	return {
		...(crewPlan && !isEmptyCrewPlan(crewPlan) ? { crewPlan } : {}),
		...(followUps && followUps.length > 0 ? { followUps } : {}),
	};
}

/** The agents each worker was switched between, what was sent for its failing checks, and its review rounds, each only once there is one. */
function writeWorkerRecords(switches: SwitchRecord[] | undefined, checkReturns: CheckReturn[] | undefined, reviews: ReviewLoopRecord[] | undefined) {
	return {
		...(switches && switches.length > 0 ? { switches: readSwitches(switches) } : {}),
		...(checkReturns && checkReturns.length > 0 ? { checkReturns } : {}),
		...(reviews && reviews.length > 0 ? { reviews: readReviewLoops(reviews) } : {}),
	};
}

/** A group as written to a settings file, its parent and color only when set. */
function writeGroup({ id, name, parent, color }: RepositoryGroup) {
	return { id, name, ...(parent === undefined ? {} : { parent }), ...(isTagColor(color) ? { color } : {}) };
}

/** The files opened lately, only once there is one, so an older file stays as it was. */
function writeRecentFiles(recentFiles: Layout["recentFiles"]) {
	return recentFiles.length > 0 ? { recentFiles: recentFiles.map(([worktree, paths]) => [worktree, [...paths]]) } : {};
}

/** The layout as written to a settings file, its later parts only when they differ from the defaults. */
function writeLayout(layout: Layout) {
	return {
		sidebarWidth: layout.sidebarWidth,
		collapsed: [...layout.collapsed],
		setupDismissed: [...layout.setupDismissed],
		// Written only once a container was marked, so an older file stays as it was.
		...(layout.expectedContainers.length > 0 ? { expectedContainers: [...layout.expectedContainers] } : {}),
		baseChanges: [...layout.baseChanges],
		issueLists: { ...layout.issueLists },
		// Written only once a custom filter was ticked, so an older file stays as it was.
		...recordWhenAny("issueFilters", layout.issueFilters),
		// Written only once a saved filter was ticked, so an older file stays as it was.
		...recordWhenAny("savedIssueFilters", layout.savedIssueFilters),
		// Written only once a milestone was picked, so an older file stays as it was.
		...recordWhenAny("issueMilestones", layout.issueMilestones),
		// Written only once Board or List was chosen, so an older file stays as it was.
		...recordWhenAny("issueViews", layout.issueViews),
		// Written only once a quick filter was set, so an older file stays as it was.
		...recordWhenAny("quickFilters", layout.quickFilters),
		// Written only once a group is folded, so a file without groups stays as it was.
		...listWhenAny("collapsedGroups", layout.collapsedGroups),
		// Written only once a list of agent worktrees was opened, so an older file stays as it was.
		...listWhenAny("openAgentLists", layout.openAgentLists),
		// Written only once a worktree was pinned, so an older file stays as it was.
		...recordWhenAny("pinnedWorktrees", layout.pinnedWorktrees),
		// Written only while a filter of the sidebar's menu is on, so an older file stays as it was.
		...(sidebarFiltersOn(layout.sidebarFilters) > 0 ? { sidebarFilters: { ...layout.sidebarFilters } } : {}),
		// Written only while the sidebar shows Agents, so an older file stays as it was.
		...(layout.sidebarView !== "worktrees" ? { sidebarView: layout.sidebarView } : {}),
		// Written only once the chops panel was shown or resized, so an older file stays as it was until then.
		...(layout.chopsOpen ? { chopsOpen: true } : {}),
		...(layout.chopsWidth !== DEFAULT_CHOPS_WIDTH ? { chopsWidth: layout.chopsWidth } : {}),
		...(layout.sidePanel !== "chops" ? { sidePanel: layout.sidePanel } : {}),
		...(layout.diffLayout !== "unified" ? { diffLayout: layout.diffLayout } : {}),
		// Written only once a review decision named the person's login, so an older file stays as it was.
		...recordWhenAny("reviewLogins", layout.reviewLogins),
		// Written only once a part of the Changes view was folded or opened, so an older file stays as it was.
		...recordWhenAny("foldedSections", layout.foldedSections),
		// Written only once a file was opened, so an older file stays as it was.
		...writeRecentFiles(layout.recentFiles),
		// Written only once a group of chops was opened or closed, so an older file stays as it was.
		...recordWhenAny("chopGroups", layout.chopGroups),
		// Written only while an approved plan is collapsed, so an older file stays as it was.
		...recordWhenAny("collapsedPlans", layout.collapsedPlans),
	};
}

/** The window as written to a settings file, or nothing when it cannot be read. */
function windowField(saved: SavedWindow | undefined) {
	const window = saved && readSavedWindow(saved);
	return window ? { window: { frame: { x: window.frame.x, y: window.frame.y, width: window.frame.width, height: window.frame.height }, maximized: window.maximized } } : {};
}

/** The force-push marks, seen review rounds, and chop approvals as written to a settings file, each only when it holds any. */
function approvalFields(settings: Settings) {
	const forcePushes = settings.forcePushes && Object.keys(settings.forcePushes).length > 0 ? readForcePushMarks(settings.forcePushes) : null;
	const chopApprovals = settings.chopApprovals ? readChopApprovals(settings.chopApprovals) : {};
	const reviewsSeen = readSeenReviews(settings.reviewsSeen);
	return {
		...(forcePushes ? { forcePushes } : {}),
		...(Object.keys(reviewsSeen).length > 0 ? { reviewsSeen } : {}),
		...(Object.keys(chopApprovals).length > 0 ? { chopApprovals } : {}),
	};
}

/** The text of a settings file, readable and stable enough to edit by hand. */
export function serializeSettings(settings: Settings): string {
	const repositories = settings.repositories.map(writeRepository);
	const groups = settings.groups && settings.groups.length > 0 ? settings.groups.map(writeGroup) : null;
	const layout = settings.layout && writeLayout(settings.layout);
	const preferences = settings.preferences && writePreferences(settings.preferences);
	const { forcePushes, reviewsSeen, chopApprovals } = approvalFields(settings);
	// Written only once an icon is set, so a file without icons stays as it was.
	const icons = hasIcons(settings.icons) ? writeIcons(settings.icons) : null;
	return `${JSON.stringify({
		version: SETTINGS_VERSION,
		repositories,
		...(groups ? { groups } : {}),
		...(layout ? { layout } : {}),
		...(preferences ? { preferences } : {}),
		...(forcePushes ? { forcePushes } : {}),
		...(reviewsSeen ? { reviewsSeen } : {}),
		...windowField(settings.window),
		...(chopApprovals ? { chopApprovals } : {}),
		...botFields(settings),
		...(icons ? { icons } : {}),
		// Written only once a template is saved, so an older file stays as it was.
		...portAddressField(settings.portAddresses, settings.repositories),
	}, null, "\t")}\n`;
}
