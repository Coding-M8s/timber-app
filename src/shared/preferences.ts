/**
 * The app's own settings, chosen in the Settings dialog and in a few places
 * of the window, such as the chops panel's order: how the app looks and
 * behaves, never how Timber is configured. They are the `preferences` part of
 * the app's settings file. Everything here is pure.
 */
import { REVIEW_ROUNDS, REVIEW_ROUND_CHOICES } from "./review-loop";
import { type IdleSleepMinutes, readIdleSleep } from "./idle-sleep";
import { MULTIPLEXER_PRESETS, type MultiplexerSetting, readMultiplexerSettings, sameMultiplexerSettings, writeMultiplexerSettings } from "./multiplexer";
import type { AgentId } from "./agent-registry";
import { type AgentSignInKinds, readFollowUpsOff, readSignInKinds, salvageFollowUpsOff, sameFollowUpsOff, sameSignInKinds } from "./agent-rules";
import { DEFAULT_AGENTS, type AgentSetting, readAgentSettings, sameAgentList, writeAgentSettings } from "./agent";
import { type RecentChops, readRecentChops, salvageRecentChops, sameRecentChops, writeRecentChops } from "./recent-chops";
import { type ChopArrangements, readChopArrangements, salvageChopArrangements, sameChopArrangements, writeChopArrangements } from "./chop-order";
import { type FileChopSounds, readFileChopSounds, salvageFileChopSounds, sameFileChopSounds, writeFileChopSounds } from "./chop-sounds";
import { type PersonalChop, readPersonalChops, salvagePersonalChops, samePersonalChops, writePersonalChops } from "./chops";
import { CREW_ANSWERERS, type CrewAnswerers } from "./crew-answers";
import { type CrewSettings, noCrews, readCrewSettings, salvageCrewSettings, sameCrewSettings, writeCrewSettings } from "./crews";
import type { SidePanelView } from "./layout";
import { SIDE_PANEL_ORDER } from "./side-panel-order";
import { type ChangesSection, OWN_SECTION_ORDER } from "./changes-sections";
import { sameOwnOrder } from "./own-order";
import { type DialogFrames, readDialogFrames, salvageDialogFrames, sameDialogFrames, writeDialogFrames } from "./dialog-frames";
import { type EditorSetting, readEditorSetting, sameEditorSetting, writeEditorSetting } from "./editor";
import { readCustomThemes, salvageCustomThemes, sameCustomThemes, writeCustomThemes } from "./custom-themes";
import { type Theme, type ThemeChoice, defaultThemeChoice, readThemeChoice, sameThemeChoice, writeThemeChoice } from "./theme";
import { LANDING_COLOR_KEYS, type LandingColors, readLandingColors } from "./landing-colors";
import { PLAN_LIMITS_RANGES, type PlanLimitsColors, readPlanLimitsColors } from "./plan-limits-colors";
import { DEFAULT_ZOOM, readZoom } from "./zoom";
import { DEFAULT_REVIEW_TEXT_SIZE, readReviewTextSize } from "./review-text-size";
import { DEFAULT_TAGS, type Tag, readTags, salvageTags, sameTags, writeTags } from "./worktree-tags";
import { DEFAULT_MERGED_NAME_COLOR, type MergedNameColor, readMergedNameColor } from "./merged-name";
import { DEFAULT_ROW_ARRANGEMENT, type WorktreeSort, readWorktreeSort } from "./row-sort";
import { DEFAULT_WORKTREE_COLORS, type WorktreeColors, readWorktreeColors } from "./worktree-colors";
import { type FetchSetting, defaultFetchSetting, readFetchSetting, salvageFetchSetting, sameFetchSetting, writeFetchSetting } from "./fetch-setting";
import { type SyncConfirmSetting, defaultSyncConfirmSetting, readSyncConfirmSetting, sameSyncConfirmSetting, writeSyncConfirmSetting } from "./sync-confirm-setting";
import { type AgentReviewSetting, defaultAgentReviewSetting, readAgentReviewSetting, sameAgentReviewSetting, writeAgentReviewSetting } from "./agent-review-setting";
import { type ReviewDeleteSetting, defaultReviewDeleteSetting, readReviewDeleteSetting, sameReviewDeleteSetting, writeReviewDeleteSetting } from "./review-delete-setting";
import { type StateSounds, defaultStateSounds, legacyStateSounds, readStateSounds, salvageStateSounds, sameStateSounds, writeStateSounds } from "./sound-setting";
import { ALERT_STATES, type AlertState } from "./status-notices";
import { type ShortcutSettings, readShortcuts, salvageShortcuts, sameShortcuts, writeShortcuts } from "./shortcuts";
import { type SessionNaming, cleanSessionName, readSessionNaming } from "./terminal";
import { type DmabufChoice, readDmabufChoice } from "./rendering";
import { type TimberChoice, defaultTimberChoice, readTimberChoice, sameTimberChoice, writeTimberChoice } from "./timber-choice";
import { type TerminalAppearance, defaultTerminalAppearance, readTerminalAppearance, salvageTerminalAppearance, sameTerminalAppearance, writeTerminalAppearance } from "./terminal-appearance";
import { PLAN_AMOUNT, PLAN_AMOUNT_CHOICES } from "./plan-hold";

/** The sides of the window the sidebar can be on. */
export const SIDEBAR_SIDES = ["left", "right"] as const;
export type SidebarSide = typeof SIDEBAR_SIDES[number];

/** The sides of the window the side panel and its rail can be on (issue 757): the same two as the sidebar's. */
export const SIDE_PANEL_SIDES = SIDEBAR_SIDES;
export type SidePanelSide = SidebarSide;

/** Where the plan limits readout shows: in the title bar, or at the foot of the sidebar beside Settings. */
export const PLAN_LIMITS_PLACES = ["title-bar", "sidebar"] as const;
export type PlanLimitsPlace = typeof PLAN_LIMITS_PLACES[number];

/**
 * Where the title bar's agent status shows: right after the repository and
 * branch (issue 887), or at the title bar's right (issue 783). A settings
 * file that says "left", the Top left place issue 887 replaced, reads as
 * "after-name".
 */
export const AGENT_CHIPS_PLACES = ["after-name", "right"] as const;
export type AgentChipsPlace = typeof AGENT_CHIPS_PLACES[number];

/** How the Landing screen shows the branches (issue 1538). */
export const LANDING_VIEWS = ["list", "cards"] as const;
export type LandingView = typeof LANDING_VIEWS[number];

/**
 * Where a file opened by a single click or a quick open pick goes (issue
 * 910): "preview" replaces the pane's preview tab, as always; "tab" gives it
 * a kept tab of its own. A double click keeps the tab either way.
 */
export const FILE_OPENS_IN = ["preview", "tab"] as const;
export type FileOpensIn = typeof FILE_OPENS_IN[number];

/** Where the Orchestration row sits against the Issues row, both at the top of the sidebar. */
export const ORCHESTRATION_PLACES = ["beside", "below"] as const;
export type OrchestrationPlace = typeof ORCHESTRATION_PLACES[number];

export interface Preferences {
	/** Which side of the window the sidebar is on. */
	sidebarSide: SidebarSide;
	/**
	 * Which side of the window the side panel and its rail are on (issue
	 * 757). The right by default, and so is a file saved before it. It may be
	 * the sidebar's side too: then the rail and the panel sit between the
	 * window's edge and the sidebar.
	 */
	sidePanelSide: SidePanelSide;
	/**
	 * The order of the views on the side panel's rail, top to bottom (issue
	 * 832, ./side-panel-order.ts), set by dragging a button, from the rail's
	 * menu, or in Settings, Layout. A view it does not name goes at the end.
	 * Empty, the default, is the app's own order.
	 */
	sidePanelOrder: readonly SidePanelView[];
	/** Where the plan limits readout shows (issue 555). The title bar by default. */
	planLimitsPlace: PlanLimitsPlace;
	/**
	 * Where the title bar's agent status shows (issues 783 and 887): the
	 * Needs you / Done button and the working agents. The right by default,
	 * and so is a file saved before it; a saved "left" reads as "after-name".
	 */
	agentChipsPlace: AgentChipsPlace;
	/** Custom colors for the plan limit ranges. Unset ranges follow the current theme. */
	planLimitsColors: PlanLimitsColors;
	/**
	 * Whether the Files view and quick open list what Git ignores, dimmed and
	 * labeled (issue 390). On by default, and so is a file saved before it.
	 */
	showIgnoredFiles: boolean;
	/**
	 * Whether Start work on the issues board shows the worktree it created
	 * (issue 701): selects it, shows its Workspace tab, and gives its terminal
	 * the keyboard. Off, the board stays open and the worktree, its setup, and
	 * its agent start in the background. On by default, and so is a file
	 * saved before it. Only Start work follows it.
	 */
	focusAfterStartWork: boolean;
	/**
	 * Whether text selected with the mouse in the workspace center, in a
	 * terminal, a diff, the Pull request tab, or the Review tab, is copied
	 * when the button is released (issue 415), as Claude Code and Codex do.
	 * File tabs follow `copyOnSelectInFiles` as well. On by default, and so
	 * is a file saved before it. The copy keys work either way.
	 */
	copyOnSelect: boolean;
	/**
	 * Whether copy on select also copies in a file tab: Edit, and a Markdown
	 * file's Rendered and Source (issue 997). Only while `copyOnSelect` is
	 * on too. Off by default, and so is a file saved before it, so selecting
	 * a word in Edit and pasting over it replaces it.
	 */
	copyOnSelectInFiles: boolean;
	/**
	 * Whether the app records what each terminal prints and its sizes, in
	 * memory, so "Save terminal recording" can write it to a file for a report
	 * of a screen drawn wrong (issue 900). Off by default.
	 */
	recordTerminals: boolean;
	/**
	 * Whether Ctrl+C copies selected text and Ctrl+V pastes text in a
	 * terminal (issue 901), beside Ctrl+Shift+C and Ctrl+Shift+V. The program
	 * still gets Ctrl+C with nothing selected, and Ctrl+V with no text on the
	 * clipboard. On by default (issue 1223). macOS has Cmd+C and Cmd+V, and ignores it.
	 */
	terminalCtrlCopyPaste: boolean;
	/**
	 * Whether a program in a terminal may put text on the clipboard by asking
	 * the terminal to (OSC 52, issue 1125). Off by default, since anything
	 * that prints to the terminal can then change the clipboard. Reading it
	 * is never allowed.
	 */
	terminalProgramCopy: boolean;
	/**
	 * Whether text can be found in what a terminal printed (issue 1126): Find
	 * in the pane's menu, and the `terminal-find` shortcut in a focused
	 * terminal. On by default (issue 1223). Off, the program gets the key.
	 */
	terminalFind: boolean;
	/**
	 * Whether terminals count the cells of emoji as today's agents do (issue
	 * 1124): two for one with a skin tone, one joined from several, one with
	 * the emoji variation selector, and one newer than Unicode 11. Phones
	 * follow it too. On by default (issue 1223), though zsh and others still
	 * count the old way.
	 */
	terminalGraphemes: boolean;
	/** Whether the Changes view shows the commit graph at its foot (issue 1110). On by default. Hidden, it reads nothing from Git. */
	changesGraph: boolean;
	/** Whether the Changes view shows its Branches section (issue 1215). On by default, as are the two after it. Hidden or folded, each reads nothing from Git. */
	changesBranches: boolean;
	/** The same for the Stashes section. */
	changesStashes: boolean;
	/** The same for the Remotes section. */
	changesRemotes: boolean;
	/** Whether the Changes view shows the Review section at its foot (issue 1110). On by default. Hiding it keeps the notes. */
	changesReview: boolean;
	/**
	 * The order of the sections at the foot of the Changes view, top to bottom
	 * (issue 1216, ./own-order.ts), set by dragging a heading or from its menu,
	 * hidden ones included. A section it does not name goes at the end. Empty,
	 * the default, is the app's own order.
	 */
	changesSectionOrder: readonly ChangesSection[];
	/**
	 * Whether hovering a commit of the graph shows its details in a card, and a
	 * click shows only its files (issue 1214). On by default. Off, the details
	 * show above the files.
	 */
	commitDetailsOnHover: boolean;
	/**
	 * The tags a worktree can have (issue 409), Work first: it is the default
	 * and cannot be removed. Work and Review until a list is saved.
	 */
	tags: Tag[];
	/**
	 * The color a worktree's name is drawn in, in the sidebar, once its pull
	 * request is merged (./merged-name.ts). The theme's merged purple by default.
	 */
	mergedName: MergedNameColor;
	/**
	 * How the sidebar draws tags and header colors (issue 1414, ./worktree-colors.ts): a tint and the bar at the
	 * left edge, the default, or only the bar. The phone keeps a choice of its own.
	 */
	worktreeColors: WorktreeColors;
	/** Whether each tag's worktree rows sit together (issue 1635, ./row-sort.ts). On by default, and so is a file saved before it. */
	groupByTag: boolean;
	/** The order worktree rows are drawn in: the dragged one by default, or by issue or name (issue 1635). The phone follows both. */
	worktreeSort: WorktreeSort;
	/** The editor that "Open in editor" starts. Null until one is chosen. */
	editor: EditorSetting | null;
	/**
	 * Whether a file tab's status line shows who last changed the cursor's
	 * line, and in which commit (issue 856, ./line-blame.ts). On by default,
	 * and so is a file saved before it. Off, Git is not asked.
	 */
	showLineBlame: boolean;
	/**
	 * Find and replace (issue 1661): replace in the editor's find bar (Ctrl+H),
	 * and the side panel's Search view, which takes Ctrl+Shift+F and Shift+F12
	 * in place of the search in files box. Off by default, and so is a file
	 * saved before it.
	 */
	findAndReplace: boolean;
	/** Whether a file opened by a single click replaces the preview tab (the default, and so is a file saved before it) or keeps a tab of its own (issue 910). */
	fileOpensIn: FileOpensIn;
	/**
	 * Whether the sidebar has an Orchestration row, which opens the dashboard
	 * and boards of every repository (issues 1090 and 1654). Off by default,
	 * and so is a file saved before it. Off, the row and the boards are
	 * hidden; no agent stops and no worktree goes.
	 */
	showOrchestration: boolean;
	/** Where the sidebar's Orchestration row sits while it shows: beside the Issues row on one line (the default), or under it. */
	orchestrationPlace: OrchestrationPlace;
	/**
	 * The agents whose automatic follow-ups the person turned off (issue 1227,
	 * ./agent-rules.ts). None by default. Which agent may have any at all is
	 * the registry's record.
	 */
	agentFollowUpsOff: readonly AgentId[];
	/**
	 * Whether each repository has a Landing row, which opens the Landing screen
	 * (issue 1538), which people read as Mass-merge. On by default, and so is a
	 * file saved before it. Off, the
	 * row and the screen are hidden; a landing under way goes on.
	 */
	showLanding: boolean;
	/** The colors picked for the states of a mass-merge (issue 1558, ./landing-colors.ts). Unset ones are the defaults. */
	landingColors: LandingColors;
	/** How the Landing screen shows the branches: rows (the default), or a square each on a card per step. */
	landingView: LandingView;
	/** The check command of each repository that has one, by its primary checkout, never in the repository. */
	landingChecks: Readonly<Record<string, string>>;
	/** Who answers the questions workers ask with `timber crew ask` (issue 1242, ./crew-answers.ts): both, by default. */
	crewAnswerers: CrewAnswerers;
	/** How each agent whose rule differs by sign-in is signed in, as the person said (issue 1227). */
	agentSignInKinds: AgentSignInKinds;
	/**
	 * Dispatch starts no worker on a plan with less than this percent left of a
	 * limit (issue 1230, ./plan-hold.ts). 10 by default; 0 keeps nothing.
	 */
	planHoldPercent: number;
	/** How much more, in percent, is kept of a plan an orchestrator is on (issue 1230). 10 by default. */
	orchestratorReservePercent: number;
	/**
	 * How many reviews the app gives a worker of an approved plan before it
	 * stops and asks (issue 1245, ./review-loop.ts). 3 by default; 0 turns the
	 * review loop off.
	 */
	reviewRounds: number;
	/**
	 * Whether passing checks alone let the app merge a pull request with
	 * commits the review never saw (issue 1554, ./crew-merge.ts). Off by
	 * default: it waits for the person.
	 */
	mergeUnreviewed: boolean;
	/**
	 * The saved crews, which is the default, and which a repository uses
	 * instead (issue 1231, ./crews.ts). None until one is saved.
	 */
	crews: CrewSettings;
	/**
	 * Whether recorded clips may be turned into words on this computer (issue
	 * 922, ./speech-service.ts). Off by default, and so is a file saved before
	 * it. Off, no engine runs and nothing is downloaded.
	 */
	speechToText: boolean;
	/**
	 * The coding agents the "+" menu of a worktree's sessions starts, in menu
	 * order. Claude Code and Codex until a list is saved; a saved empty list
	 * stays empty. Each has a name and a command, and may pick its agent and
	 * its config folder. Read whole: one entry that cannot be read puts the
	 * presets back, and the next save of the Agents section writes them.
	 */
	agents: readonly AgentSetting[];
	/** The multiplexers the "+" menu starts after the agents. Zellij and tmux until a list is saved; read whole, as `agents`. */
	multiplexers: readonly MultiplexerSetting[];
	/**
	 * The name of the agent that writes commit messages and pull requests'
	 * text (./generate-text.ts), or "" for the first saved one that can and is
	 * found. Saved with the agents, so it follows a rename and is cleared when
	 * its agent is removed.
	 */
	generateWith: string;
	/**
	 * After how many minutes idle an agent session is put to sleep (issue
	 * 533), or 0 for never, the default (see ./idle-sleep.ts).
	 */
	idleSleep: IdleSleepMinutes;
	/**
	 * The person's own chops (./chops.ts), for every repository or for one,
	 * in the order of Settings, Chops. None until some are saved. An entry
	 * that cannot be read is dropped and the rest kept, so a hand edit does
	 * not cost the others.
	 */
	chops: readonly PersonalChop[];
	/**
	 * Whether chops are in use: the title bar's Chops button, the chops
	 * panel, the chop shortcuts, and chops anywhere else in the window. On
	 * by default. Turning it off hides them
	 * and keeps `chops` as it is, so turning it on again brings them back.
	 */
	useChops: boolean;
	/**
	 * The order of each repository's chops in the chops panel, and which are
	 * favorites, by the primary checkout (./chop-order.ts). Saved by the
	 * panel, never in the repository. None until a chop is moved or starred.
	 */
	chopOrder: ChopArrangements;
	/**
	 * The chops run lately in each repository, by the primary checkout
	 * (./recent-chops.ts), which the chops panel lists as Recent. Saved by the
	 * window as chops run, never in the repository.
	 */
	recentChops: RecentChops;
	/**
	 * The sounds of chops from `.timber/chops.json`, by the primary checkout
	 * (./chop-sounds.ts), never in the repository. A personal chop keeps its
	 * own sound in `chops`. None until a file chop is given one.
	 */
	fileChopSounds: FileChopSounds;
	/** Whether a chop's sound plays when it starts. Off silences every chop sound, and keeps each chop's choice. */
	playChopSounds: boolean;
	/**
	 * The keys set in Settings, Shortcuts for the app's shortcuts, by id
	 * (./shortcuts.ts). Only the ones that differ from their default. A set
	 * that takes a key a terminal or the text editor keeps, or gives two
	 * shortcuts one key, is refused.
	 */
	shortcuts: ShortcutSettings;
	/** Whether and how often the app fetches every repository in the background. */
	fetch: FetchSetting;
	/**
	 * Whether Pull shows its dialog before it runs: "Ask before pulling", and
	 * the repositories that skip it, by the primary checkout
	 * (./sync-confirm-setting.ts), never in the repository. Asks everywhere
	 * by default, and so does a saved value that cannot be read whole.
	 */
	pull: SyncConfirmSetting;
	/** The same for Push, apart from Pull's: "Ask before pushing", and the repositories that skip it. */
	push: SyncConfirmSetting;
	/**
	 * "Delete my review on Done" (issue 688): the repositories, by primary
	 * checkout, where the Done dialog's author switch starts on whether the
	 * pull request merged or not (./review-delete-setting.ts). "When the PR
	 * merged" everywhere by default, and for a saved value that cannot be read whole.
	 */
	reviewDelete: ReviewDeleteSetting;
	/**
	 * How agents in the app's sessions review (issue 775): as Timber reviews,
	 * on by default, and publishing them without asking, off by default
	 * (./agent-review-setting.ts). New sessions get both as variables; a
	 * saved value that cannot be read whole takes the defaults.
	 */
	agentReviews: AgentReviewSetting;
	/** How large the interface is drawn, where 1 is the size the window system gives. */
	zoom: number;
	/**
	 * Whether a dialog opens where its kind was left and how big (issue 838).
	 * On by default (issue 1223). Off, each opens at its default size,
	 * centered. Turning it off keeps `dialogFrames` as it is, so turning it on again brings them back.
	 */
	rememberDialogs: boolean;
	/**
	 * Where each kind of dialog was left and how big (./dialog-frames.ts),
	 * saved as a move or a resize ends while `rememberDialogs` is on. A kind
	 * that is not in it opens at its default size, centered, and a
	 * double-click on a dialog's title takes its kind out again.
	 */
	dialogFrames: DialogFrames;
	/**
	 * How large the Review tab's text is drawn (issue 663), where 1 is its
	 * usual size: only the Review tab, on top of `zoom`. A saved value outside
	 * 80% to 150% reads as 1 (./review-text-size.ts).
	 */
	reviewTextSize: number;
	/** Which theme the app is drawn in, or one for each of the system's light and dark settings. */
	theme: ThemeChoice;
	/**
	 * The themes the person made or imported, in the order Settings lists
	 * them, after the built-in ones. Saved whole. One in the file that cannot
	 * be read is left out, and a color that cannot be read takes the built-in
	 * theme's.
	 */
	customThemes: readonly Theme[];
	/**
	 * How terminals are drawn: the font family, the text size, and the
	 * cursor's shape. A part of it in the file that cannot be read takes its
	 * default, and a size outside the limits is clamped.
	 */
	terminal: TerminalAppearance;
	/**
	 * How new terminal and agent sessions are named: after the shell or the
	 * agent, after the worktree's branch, or after the issue key in the
	 * branch (see `sessionNameBase` in ./terminal.ts). Plain by default.
	 * Sessions already open keep their names.
	 */
	sessionNames: SessionNaming;
	/**
	 * Whether a desktop notification says when an agent needs the person, is
	 * done, reports an error, or crashed, in a worktree that is not on screen.
	 * On by default.
	 */
	statusNotifications: boolean;
	/** The statuses that get a desktop notification while `statusNotifications` is on. All four by default. */
	notifyStates: readonly AlertState[];
	/**
	 * The sound each status plays: one that comes with the app, the system's,
	 * a file the person chose, or none. None for every status by default, so
	 * the app is quiet until asked. A file from before each status had its
	 * own sound is carried over (see `legacyStateSounds` in ./sound-setting.ts).
	 */
	sounds: StateSounds;
	/**
	 * Whether a worker the orchestrator handed out stays quiet when done or
	 * crashed while that orchestrator runs (issue 1514). On by default.
	 */
	muteWorkerNotifications: boolean;
	/**
	 * Whether WebKitGTK uses its DMA-BUF renderer on Linux: Auto decides by the
	 * graphics found (see `autoDmabuf` in ./rendering.ts). Read once at start,
	 * so a change takes effect the next time the app starts.
	 */
	dmabuf: DmabufChoice;
	/**
	 * Whether WebKitGTK composites the window with the graphics card on Linux,
	 * its default. Off sets WEBKIT_DISABLE_COMPOSITING_MODE (issue 902): a
	 * way out where the sidebar's picture lags behind where its rows are. Read
	 * once at start, so a change takes effect the next time the app starts.
	 */
	compositing: boolean;
	/**
	 * Whether terminal and agent sessions started from now on keep running in the
	 * session host after the app quits (issue 171, docs/decision-kept-sessions.md).
	 * On by default (issue 1223), and only Linux on x64 has a session host so
	 * far. It applies to new sessions only, so it never asks for a restart.
	 */
	keepSessions: boolean;
	/**
	 * Which Timber the app runs: the one that comes with the app, the one on
	 * PATH, or a file (see ./timber-choice.ts). Bundled by default. A saved
	 * change makes the app look for Timber again at once.
	 */
	timber: TimberChoice;
}

/**
 * A list of statuses, in Settings order, without repeats. Undefined when it
 * is not a list or names a status the app does not know.
 */
export function readAlertStates(value: unknown): AlertState[] | undefined {
	if (!Array.isArray(value) || !value.every(item => (ALERT_STATES as readonly unknown[]).includes(item))) return undefined;
	return ALERT_STATES.filter(state => value.includes(state));
}

function sameAlertStates(one: readonly AlertState[], other: readonly AlertState[]): boolean {
	return one.length === other.length && one.every(state => other.includes(state));
}

const alertStatesPart = (fallback: () => AlertState[]): PreferencePart<readonly AlertState[]> => ({
	fallback,
	read: readAlertStates,
	same: sameAlertStates,
	write: value => [...value],
});

/** How one preference is read from outside, compared, and written to the settings file. */
interface PreferencePart<Value> {
	/** The value as the default when nothing was saved. */
	fallback(): Value;
	/** The value, or undefined when what came from outside cannot be read. */
	read(value: unknown): Value | undefined;
	same(one: Value, other: Value): boolean;
	/** The value as it goes into the settings file. */
	write(value: Value): unknown;
	/**
	 * What to keep of a saved value that `read` refuses, instead of the
	 * default, or undefined for the default. Only for reading the settings
	 * file: a change that cannot be read is always refused.
	 */
	salvage?(value: unknown): Value | undefined;
	/**
	 * The value from the parts an older app saved in its place, read only from
	 * the settings file and only when this part is not there, or undefined for
	 * the default.
	 */
	legacy?(saved: Record<string, unknown>): Value | undefined;
	/**
	 * True when the app reads the preference only as it starts, so a saved
	 * change waits for a restart. Settings then offers to restart the app
	 * (see `restartNeededFor`). This is the one place that says so.
	 */
	restart?: true;
}

/** One amount kept of a plan (issue 1230): one of the choices, 10 at first. */
const PLAN_AMOUNT_PART: PreferencePart<number> = {
	fallback: () => PLAN_AMOUNT,
	read: value => PLAN_AMOUNT_CHOICES.includes(value as number) ? value as number : undefined,
	same: (one, other) => one === other,
	write: value => value,
};

/** The check commands by repository, without what is not one: a value that is no text, or only blanks. */
function readLandingChecks(value: unknown): Readonly<Record<string, string>> | undefined {
	if (!isRecord(value)) return undefined;
	return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].trim() !== ""));
}

function sameLandingChecks(one: Readonly<Record<string, string>>, other: Readonly<Record<string, string>>): boolean {
	const names = Object.keys(one);
	return names.length === Object.keys(other).length && names.every(name => Object.hasOwn(other, name) && one[name] === other[name]);
}

/** The review loop's limit (issue 1245): one of the choices, 3 at first. */
const REVIEW_ROUNDS_PART: PreferencePart<number> = {
	fallback: () => REVIEW_ROUNDS,
	read: value => REVIEW_ROUND_CHOICES.includes(value as typeof REVIEW_ROUND_CHOICES[number]) ? value as number : undefined,
	same: (one, other) => one === other,
	write: value => value,
};

/** Whether Pull, or Push, asks first. No salvage: a value that cannot be read whole asks everywhere, never skips. */
const SYNC_CONFIRM_PART: PreferencePart<SyncConfirmSetting> = {
	fallback: defaultSyncConfirmSetting,
	read: readSyncConfirmSetting,
	same: sameSyncConfirmSetting,
	write: writeSyncConfirmSetting,
};

/**
 * Every preference, once. Reading, merging, comparing, and writing all go
 * through this table, so a preference added here cannot be left out of any of
 * them, and the type makes leaving it out of the table an error.
 */
export const PREFERENCE_PARTS: { [Key in keyof Preferences]: PreferencePart<Preferences[Key]> } = {
	sidebarSide: {
		fallback: () => "left",
		read: value => SIDEBAR_SIDES.includes(value as SidebarSide) ? value as SidebarSide : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	sidePanelSide: {
		fallback: () => "right",
		read: value => SIDE_PANEL_SIDES.includes(value as SidePanelSide) ? value as SidePanelSide : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	sidePanelOrder: {
		fallback: () => [],
		read: SIDE_PANEL_ORDER.read,
		same: sameOwnOrder,
		write: value => [...value],
		salvage: SIDE_PANEL_ORDER.salvage,
	},
	planLimitsPlace: {
		fallback: () => "title-bar",
		read: value => PLAN_LIMITS_PLACES.includes(value as PlanLimitsPlace) ? value as PlanLimitsPlace : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	agentChipsPlace: {
		fallback: () => "right",
		read: value => AGENT_CHIPS_PLACES.includes(value as AgentChipsPlace) ? value as AgentChipsPlace : undefined,
		same: (one, other) => one === other,
		write: value => value,
		// Top left became After the name (issue 887), so whoever chose it gets the chips next to the name.
		salvage: value => value === "left" ? "after-name" : undefined,
	},
	planLimitsColors: {
		fallback: () => ({}),
		read: readPlanLimitsColors,
		same: (one, other) => PLAN_LIMITS_RANGES.every(range => one[range] === other[range]),
		write: value => ({ ...value }),
	},
	showIgnoredFiles: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	focusAfterStartWork: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	copyOnSelect: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	copyOnSelectInFiles: {
		fallback: () => false,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	recordTerminals: {
		fallback: () => false,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	terminalCtrlCopyPaste: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	terminalProgramCopy: {
		fallback: () => false,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	terminalFind: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	terminalGraphemes: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	changesGraph: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	changesBranches: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	changesStashes: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	changesRemotes: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	changesReview: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	changesSectionOrder: {
		fallback: () => [],
		read: OWN_SECTION_ORDER.read,
		same: sameOwnOrder,
		write: value => [...value],
		salvage: OWN_SECTION_ORDER.salvage,
	},
	commitDetailsOnHover: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	tags: {
		fallback: () => writeTags(DEFAULT_TAGS),
		read: readTags,
		same: sameTags,
		write: writeTags,
		salvage: salvageTags,
	},
	mergedName: {
		fallback: () => DEFAULT_MERGED_NAME_COLOR,
		read: readMergedNameColor,
		same: (one, other) => one === other,
		write: value => value,
	},
	worktreeColors: {
		fallback: () => DEFAULT_WORKTREE_COLORS,
		read: readWorktreeColors,
		same: (one, other) => one === other,
		write: value => value,
	},
	groupByTag: {
		fallback: () => DEFAULT_ROW_ARRANGEMENT.groupByTag,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	worktreeSort: {
		fallback: () => DEFAULT_ROW_ARRANGEMENT.sort,
		read: readWorktreeSort,
		same: (one, other) => one === other,
		write: value => value,
	},
	editor: {
		fallback: () => null,
		read: readEditorSetting,
		same: sameEditorSetting,
		write: writeEditorSetting,
	},
	showLineBlame: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	findAndReplace: {
		fallback: () => false,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	fileOpensIn: {
		fallback: () => "preview",
		read: value => FILE_OPENS_IN.includes(value as FileOpensIn) ? value as FileOpensIn : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	orchestrationPlace: {
		fallback: () => "beside",
		read: value => ORCHESTRATION_PLACES.includes(value as OrchestrationPlace) ? value as OrchestrationPlace : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	showOrchestration: {
		fallback: () => false,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	showLanding: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	landingColors: {
		fallback: () => ({}),
		read: readLandingColors,
		same: (one, other) => LANDING_COLOR_KEYS.every(key => one[key] === other[key]),
		write: value => ({ ...value }),
	},
	landingView: {
		fallback: () => "list",
		read: value => LANDING_VIEWS.includes(value as LandingView) ? value as LandingView : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	landingChecks: {
		fallback: () => ({}),
		read: readLandingChecks,
		same: sameLandingChecks,
		write: value => ({ ...value }),
	},
	crewAnswerers: {
		fallback: () => "both",
		read: value => CREW_ANSWERERS.includes(value as CrewAnswerers) ? value as CrewAnswerers : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	agentFollowUpsOff: {
		fallback: () => [],
		read: readFollowUpsOff,
		same: sameFollowUpsOff,
		write: value => [...value],
		salvage: salvageFollowUpsOff,
	},
	agentSignInKinds: {
		fallback: () => ({}),
		read: readSignInKinds,
		same: sameSignInKinds,
		write: value => ({ ...value }),
	},
	planHoldPercent: PLAN_AMOUNT_PART,
	orchestratorReservePercent: PLAN_AMOUNT_PART,
	reviewRounds: REVIEW_ROUNDS_PART,
	mergeUnreviewed: {
		fallback: () => false,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	crews: {
		fallback: noCrews,
		read: readCrewSettings,
		same: sameCrewSettings,
		write: writeCrewSettings,
		salvage: salvageCrewSettings,
	},
	speechToText: {
		fallback: () => false,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	agents: {
		fallback: () => DEFAULT_AGENTS.map(agent => ({ ...agent })),
		read: readAgentSettings,
		same: sameAgentList,
		write: writeAgentSettings,
	},
	generateWith: {
		fallback: () => "",
		// "" or a clean name, as an agent's is.
		read: value => typeof value === "string" && (value === "" || cleanSessionName(value) === value) ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	idleSleep: {
		fallback: () => 0,
		read: readIdleSleep,
		same: (one, other) => one === other,
		write: value => value,
	},
	chops: {
		fallback: () => [],
		read: readPersonalChops,
		same: samePersonalChops,
		write: writePersonalChops,
		salvage: salvagePersonalChops,
	},
	useChops: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	chopOrder: {
		fallback: () => ({}),
		read: readChopArrangements,
		same: sameChopArrangements,
		write: writeChopArrangements,
		salvage: salvageChopArrangements,
	},
	recentChops: {
		fallback: () => ({}),
		read: readRecentChops,
		same: sameRecentChops,
		write: writeRecentChops,
		salvage: salvageRecentChops,
	},
	fileChopSounds: {
		fallback: () => ({}),
		read: readFileChopSounds,
		same: sameFileChopSounds,
		write: writeFileChopSounds,
		salvage: salvageFileChopSounds,
	},
	playChopSounds: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	shortcuts: {
		fallback: () => ({}),
		read: readShortcuts,
		same: sameShortcuts,
		write: writeShortcuts,
		salvage: salvageShortcuts,
	},
	multiplexers: {
		fallback: () => MULTIPLEXER_PRESETS.map(multiplexer => ({ ...multiplexer })),
		read: readMultiplexerSettings,
		same: sameMultiplexerSettings,
		write: writeMultiplexerSettings,
	},
	fetch: {
		fallback: defaultFetchSetting,
		read: readFetchSetting,
		same: sameFetchSetting,
		write: writeFetchSetting,
		salvage: salvageFetchSetting,
	},
	pull: SYNC_CONFIRM_PART,
	push: SYNC_CONFIRM_PART,
	reviewDelete: {
		fallback: defaultReviewDeleteSetting,
		read: readReviewDeleteSetting,
		same: sameReviewDeleteSetting,
		write: writeReviewDeleteSetting,
		// No salvage: a value that cannot be read whole is "When the PR merged" everywhere, never "Always".
	},
	agentReviews: {
		fallback: defaultAgentReviewSetting,
		read: readAgentReviewSetting,
		same: sameAgentReviewSetting,
		write: writeAgentReviewSetting,
		// No salvage: a value that cannot be read whole takes the defaults, never publishing without asking.
	},
	zoom: {
		fallback: () => DEFAULT_ZOOM,
		read: readZoom,
		same: (one, other) => one === other,
		write: value => value,
	},
	rememberDialogs: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	dialogFrames: {
		fallback: () => ({}),
		read: readDialogFrames,
		same: sameDialogFrames,
		write: writeDialogFrames,
		salvage: salvageDialogFrames,
	},
	reviewTextSize: {
		fallback: () => DEFAULT_REVIEW_TEXT_SIZE,
		read: readReviewTextSize,
		same: (one, other) => one === other,
		write: value => value,
	},
	theme: {
		fallback: defaultThemeChoice,
		read: readThemeChoice,
		same: sameThemeChoice,
		write: writeThemeChoice,
	},
	customThemes: {
		fallback: () => [],
		read: readCustomThemes,
		same: sameCustomThemes,
		write: writeCustomThemes,
		salvage: salvageCustomThemes,
	},
	terminal: {
		fallback: defaultTerminalAppearance,
		read: readTerminalAppearance,
		same: sameTerminalAppearance,
		write: writeTerminalAppearance,
		salvage: salvageTerminalAppearance,
	},
	sessionNames: {
		fallback: () => "plain",
		read: readSessionNaming,
		same: (one, other) => one === other,
		write: value => value,
	},
	statusNotifications: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	notifyStates: alertStatesPart(() => [...ALERT_STATES]),
	muteWorkerNotifications: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	sounds: {
		fallback: defaultStateSounds,
		read: readStateSounds,
		same: sameStateSounds,
		write: writeStateSounds,
		salvage: salvageStateSounds,
		legacy: legacyStateSounds,
	},
	dmabuf: {
		fallback: () => "auto",
		read: readDmabufChoice,
		same: (one, other) => one === other,
		write: value => value,
		// WebKitGTK reads its variable once, before the window is made.
		restart: true,
	},
	compositing: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
		// As for dmabuf: read once, before the window is made.
		restart: true,
	},
	keepSessions: {
		fallback: () => true,
		read: value => typeof value === "boolean" ? value : undefined,
		same: (one, other) => one === other,
		write: value => value,
	},
	timber: {
		fallback: defaultTimberChoice,
		read: readTimberChoice,
		same: sameTimberChoice,
		write: writeTimberChoice,
	},
};

const PREFERENCE_KEYS = Object.keys(PREFERENCE_PARTS) as (keyof Preferences)[];

/**
 * The switches that shipped off and are now on (issue 1223). Every settings
 * file saves every preference, so an "off" saved before then cannot be told
 * from one nobody touched: a file without the mark reads each of them as on,
 * once. What is saved afterwards has the mark, so an "off" stays off.
 */
const TURNED_ON: readonly (keyof Preferences)[] = ["terminalFind", "terminalCtrlCopyPaste", "terminalGraphemes", "rememberDialogs", "keepSessions"];
/** The mark in the saved preferences. It counts whatever it holds, so an odd value never turns a switch on again. */
const TURNED_ON_MARK = "turnedOn";

/** The saved preferences without what was saved for the switches above before they were turned on. */
function withTurnedOn(value: unknown): unknown {
	if (!isRecord(value) || value[TURNED_ON_MARK] !== undefined) return value;
	const kept = { ...value };
	for (const key of TURNED_ON) delete kept[key];
	return kept;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One preference, typed by its key, for the loops below. */
function partOf<Key extends keyof Preferences>(key: Key): PreferencePart<Preferences[Key]> {
	return PREFERENCE_PARTS[key];
}

export function defaultPreferences(): Preferences {
	const preferences = {} as Record<keyof Preferences, unknown>;
	for (const key of PREFERENCE_KEYS) preferences[key] = partOf(key).fallback();
	return preferences as Preferences;
}

/**
 * Read preferences from a value that came from outside, such as the settings
 * file. Like the layout, they are a convenience, so this never fails: each
 * part that is missing or unreadable falls back to its default, or to what
 * its `salvage` keeps of it, and the rest is kept. A part that is missing
 * takes what its `legacy` reads from the parts an older app saved in its
 * place, if any, and so does one that is there but neither read nor salvaged. Parts this version of the app does not know are left out, so they
 * are lost on the next save, for example after going back to an older build.
 */
export function readPreferences(saved: unknown): Preferences {
	const value = withTurnedOn(saved);
	const { preferences, unreadable } = applyPreferenceChange(defaultPreferences(), value);
	const read = preferences as Record<keyof Preferences, unknown>;
	const salvaged = new Set<keyof Preferences>();
	for (const key of unreadable) {
		const kept = partOf(key).salvage?.((value as Record<string, unknown>)[key]);
		if (kept !== undefined) {
			read[key] = kept;
			salvaged.add(key);
		}
	}
	if (isRecord(value)) {
		for (const key of PREFERENCE_KEYS) {
			// Read whole or salvaged, the part itself wins over what an older app saved.
			if (value[key] !== undefined && (!unreadable.includes(key) || salvaged.has(key))) continue;
			const carried = partOf(key).legacy?.(value);
			if (carried !== undefined) read[key] = carried;
		}
	}
	return preferences;
}

/**
 * The preferences with only the parts that a change names replaced. Each
 * section of the Settings dialog saves its own parts, so one section's Save
 * never undoes another's. A named part that cannot be read is left as it
 * was and is listed in `unreadable`, so a save can refuse it instead of
 * claiming it was saved.
 */
export function applyPreferenceChange(preferences: Preferences, change: unknown): { preferences: Preferences; unreadable: (keyof Preferences)[] } {
	const next = { ...preferences } as Record<keyof Preferences, unknown>;
	const unreadable: (keyof Preferences)[] = [];
	if (!isRecord(change)) return { preferences: next as Preferences, unreadable };
	for (const key of PREFERENCE_KEYS) {
		if (!Object.hasOwn(change, key) || change[key] === undefined) continue;
		const value = partOf(key).read(change[key]);
		if (value === undefined) unreadable.push(key);
		else next[key] = value;
	}
	return { preferences: next as Preferences, unreadable };
}

export function samePreferences(one: Preferences, other: Preferences): boolean {
	return PREFERENCE_KEYS.every(key => partOf(key).same(one[key], other[key]));
}

/** The preferences as they go into the settings file. */
export function writePreferences(preferences: Preferences): Record<string, unknown> {
	const written: Record<string, unknown> = { [TURNED_ON_MARK]: 1 };
	for (const key of PREFERENCE_KEYS) written[key] = partOf(key).write(preferences[key]);
	return written;
}

/**
 * The preferences that are read only as the app starts and differ between
 * `atStart`, what this run started with, and `saved`, what is saved now.
 * Empty when nothing saved waits for a restart.
 */
export function restartNeededFor(atStart: Preferences, saved: Preferences): (keyof Preferences)[] {
	return PREFERENCE_KEYS.filter(key => partOf(key).restart === true && !partOf(key).same(atStart[key], saved[key]));
}
