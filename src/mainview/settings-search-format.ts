import { ROW_SETTINGS_TEXT } from "./row-sort-format";
import { FIND_AND_REPLACE_TEXT } from "./find-and-replace-format";
import { RECORDINGS_GROUP_TITLE, RECORD_TERMINALS_LABEL } from "./kept-sessions-format";
import { COPY_PASTE_GROUP_TITLE, CTRL_COPY_PASTE_LABEL, EMOJI_GROUP_TITLE, EMOJI_WIDTH_LABEL, PROGRAM_COPY_LABEL } from "./terminal-format";
import { TERMINAL_FIND_GROUP_TITLE, TERMINAL_FIND_LABEL } from "./terminal-find-format";
import { REMEMBER_DIALOGS_TEXT } from "./dialog-memory-format";
import { COMMIT_DETAILS_LABEL } from "./commit-graph-format";
import { AGENT_REVIEWS_TEXT } from "./components/settings/agent-reviews-text";
import { SIDE_PANEL_SIDE_LABEL } from "./side-panel-format";
import { SIDE_PANEL_ORDER_LABEL } from "./rail-order";
import { PLAN_LIMITS_COLOR_LABELS } from "./plan-limits-colors";
import { AGENTS } from "../shared/agent-registry";
import { wordsOf } from "../shared/issue-search";
import { WORKTREE_COLORS_LABELS, WORKTREE_COLORS_TITLE } from "../shared/worktree-colors";
import { WORKTREE_COLORS_LEGEND } from "./tags-settings-format";
import { SHORTCUT_LABELS, shortcutGroups } from "../shared/shortcuts";
import { AGENT_STATUS_LABEL, SETTINGS_NAV_FOOT, SETTINGS_NAV_GROUPS, SETTINGS_SECTION_LABELS } from "./shell";
import type { SettingsSection } from "./store/state";
import { FILE_OPENS_LABELS, FILE_OPENS_TEXT } from "./file-opens-format";
import { CREWS_TEXT } from "./crews-format";
import { LINE_BLAME_TEXT } from "./line-blame-format";
import { AGENT_RULES_TEXT, followUpsLabel, signInLabel } from "./agent-rules-format";
import { LANDING_COLOR_TEXT, LANDING_SETTINGS_TEXT, LANDING_TEXT } from "./landing-format";
import { CREW_ANSWERERS_TEXT, ORCHESTRATION_SETTINGS_TEXT, PLAN_HOLD_TEXT, REVIEW_LOOP_SETTINGS_TEXT } from "./orchestration-format";
import { COMPUTERS_GROUPS, COMPUTERS_LINKS_LABEL, LINK_LABEL } from "./computers-format";
import { PHONE_GROUPS } from "./phone-settings-format";
import { SPEECH_TEXT } from "./speech-format";
import { COMPOSITING_TEXT } from "./rendering-format";
import { SETTINGS_GROUP_TITLES, TIMBER_GROUP_TITLES } from "./timber-settings-format";

/**
 * The search at the top of the Settings list (issue 660): what it can find,
 * how typed text matches, and its keys. Pure, so it can be tested without a
 * window. The dialog finds each result on screen with ./settings-search-target.ts.
 */

/**
 * One thing the search can find in a section: a setting's label as the
 * section shows it, or the heading of a group of settings. `group` is the
 * heading of the group it sits in, when it sits in one. `keywords` are
 * other words it is found by, such as the words of what it changes, as
 * though they were in its label, though only the label is shown and marked.
 */
export interface SearchItem {
	label: string;
	group?: string;
	keywords?: readonly string[];
}

const inGroup = (group: string, labels: readonly string[]): SearchItem[] => [{ label: group }, ...labels.map(label => ({ label, group }))];

/** What Timber's Machine and Repository sections show in each of their groups. Repository adds a few of its own. */
function timberItems(scope: "machine" | "repository"): SearchItem[] {
	const repository = scope === "repository";
	return [
		...inGroup("File", repository ? ["Change the tracked file with the next save"] : []),
		...inGroup(TIMBER_GROUP_TITLES.editor, ["Command", "Argument", ...repository ? ["Open it by itself when opening a workspace", "Orca terminals"] : []]),
		...inGroup(TIMBER_GROUP_TITLES.agent, ["Command", "Argument", "Start it by itself when opening a workspace", "Wait for setup scripts first"]),
		...inGroup(TIMBER_GROUP_TITLES.git, ["Starting branch", "Git remote", "Worktree folder"]),
		...inGroup(TIMBER_GROUP_TITLES.scripts, ["Setup script", "Pre-done script"]),
		// Found by what people copy too.
		{ label: TIMBER_GROUP_TITLES.copied, keywords: [".env", "secrets", "copied files"] },
		{ label: "File or pattern", group: TIMBER_GROUP_TITLES.copied },
		...inGroup(TIMBER_GROUP_TITLES.tracking, [
			"Default issue tracker", "Project", "Milestone", "Jira site", "Site address", "Cloud ID", "Current sprint from", "Board ID", "Sprint JQL",
			"Jira project", "Jira email", "Jira API token", "Remove the saved Jira login", "Team", "Linear API key", "Remove the saved Linear key",
		]),
		// The Bitbucket login is the machine's alone (issue 661).
		...repository ? [] : inGroup(SETTINGS_GROUP_TITLES.bitbucket, ["Bitbucket email", "Bitbucket API token", "Remove the saved Bitbucket login"]),
		{ label: SETTINGS_GROUP_TITLES.workflows },
		// The app's own, under Timber's groups: one repository's reviews (issue 688).
		...repository ? inGroup("Reviews", ["Delete my review on Done"]) : [],
	];
}

/**
 * Everything the search finds in each section, top to bottom as the
 * section shows it. A new setting adds its label here, under its group's
 * heading; the browser test in tests/settings-search-browser.test.ts fails
 * on a group heading, label, or switch a section shows that is not listed.
 * A label shown only in some states, such as Jira's fields, is listed
 * too: picking it while it is hidden shows its group instead.
 */
export const SETTINGS_SEARCH_ITEMS: Readonly<Record<SettingsSection, readonly SearchItem[]>> = {
	layout: [
		...inGroup("Window", ["Sidebar side", SIDE_PANEL_SIDE_LABEL, SIDE_PANEL_ORDER_LABEL]),
		// Found by the words the title bar's agent status shows too (issue 783).
		{ label: AGENT_STATUS_LABEL, group: "Window", keywords: ["needs you", "working"] },
		{ label: "Zoom", group: "Window" },
		{ label: "Review text size", group: "Window" },
		{ label: ROW_SETTINGS_TEXT.group },
		{ label: ROW_SETTINGS_TEXT.groupByTag, group: ROW_SETTINGS_TEXT.group, keywords: ["tag groups"] },
		{ label: ROW_SETTINGS_TEXT.sort, group: ROW_SETTINGS_TEXT.group, keywords: ["order", "issue", "name", "drag"] },
		...inGroup("Plan limits", ["Where the limits show", "Usage colors", ...Object.values(PLAN_LIMITS_COLOR_LABELS)]),
		...inGroup("Files", ["Show ignored files"]),
		{ label: "Changes" },
		{ label: COMMIT_DETAILS_LABEL, group: "Changes", keywords: ["tooltip", "message", "card", "graph"] },
		...inGroup("Issues board", ["Show the new worktree after Start work"]),
		...inGroup("Workspace", ["Copy text when it is selected", "Copy text when it is selected in file tabs"]),
		{ label: REMEMBER_DIALOGS_TEXT.group },
		{ label: REMEMBER_DIALOGS_TEXT.label, group: REMEMBER_DIALOGS_TEXT.group, keywords: ["resize", "position", "reset"] },
	],
	tags: [
		{ label: "Tags" },
		{ label: WORKTREE_COLORS_TITLE },
		// Found by its choices' words too.
		{ label: WORKTREE_COLORS_LEGEND, group: WORKTREE_COLORS_TITLE, keywords: [...Object.values(WORKTREE_COLORS_LABELS), "tint"] },
		...inGroup("Merged worktrees", ["Merged worktree name"]),
	],
	theme: [
		...inGroup("Appearance", ["Use", "Theme", "When the system is light", "When the system is dark"]),
		...inGroup("Your themes", ["Start from"]),
	],
	terminal: [
		...inGroup("Appearance", ["Font", "Text size", "Cursor"]),
		{ label: COPY_PASTE_GROUP_TITLE },
		{ label: CTRL_COPY_PASTE_LABEL, group: COPY_PASTE_GROUP_TITLE, keywords: ["clipboard", "keys", "shortcut"] },
		{ label: PROGRAM_COPY_LABEL, group: COPY_PASTE_GROUP_TITLE, keywords: ["osc 52", "neovim", "tmux", "ssh"] },
		{ label: TERMINAL_FIND_GROUP_TITLE },
		{ label: TERMINAL_FIND_LABEL, group: TERMINAL_FIND_GROUP_TITLE, keywords: ["search", "scrollback", "history"] },
		{ label: EMOJI_GROUP_TITLE },
		{ label: EMOJI_WIDTH_LABEL, group: EMOJI_GROUP_TITLE, keywords: ["unicode", "width", "grapheme", "columns"] },
		...inGroup("New sessions", ["Name new sessions after"]),
		...inGroup("When Timber quits", ["Keep sessions running when Timber quits"]),
		{ label: RECORDINGS_GROUP_TITLE },
		{ label: RECORD_TERMINALS_LABEL, group: RECORDINGS_GROUP_TITLE, keywords: ["capture", "replay", "recording"] },
	],
	rendering: [...inGroup("Renderer", ["DMA-BUF renderer"]), { label: COMPOSITING_TEXT.group }, { label: COMPOSITING_TEXT.label, group: COMPOSITING_TEXT.group, keywords: ["GPU", "hardware acceleration"] }],
	multiplexers: inGroup("Your multiplexers", []),
	editor: [{ label: "Editor" }, { label: "Timber's editor" }, { label: "Command" }, { label: "Preview" }, { label: FILE_OPENS_TEXT.group }, { label: FILE_OPENS_TEXT.legend, group: FILE_OPENS_TEXT.group, keywords: ["preview tab", "new tab", "double click"] }, { label: FILE_OPENS_LABELS.preview, group: FILE_OPENS_TEXT.group }, { label: FILE_OPENS_LABELS.tab, group: FILE_OPENS_TEXT.group }, { label: LINE_BLAME_TEXT.group }, { label: LINE_BLAME_TEXT.label, group: LINE_BLAME_TEXT.group, keywords: ["git blame", "author", "commit"] }, { label: FIND_AND_REPLACE_TEXT.group }, { label: FIND_AND_REPLACE_TEXT.label, group: FIND_AND_REPLACE_TEXT.group, keywords: ["search view", "replace all", "ctrl+h", "search"] }],
	agents: [
		...inGroup("Your agents", ["Show plan limits"]),
		...inGroup("Sessions", ["Put idle agents to sleep"]),
		...inGroup("Writing text", ["Generate text with"]),
		{ label: "Per repository" },
		...inGroup("Plan limits", AGENTS.flatMap(agent => agent.usage?.source === "key" ? [`${agent.label} API key for plan limits`] : [])),
		{ label: "Agent skill" },
		...inGroup(AGENT_REVIEWS_TEXT.title, [AGENT_REVIEWS_TEXT.timberReviews, AGENT_REVIEWS_TEXT.publish]),
		// Timber's handoff, for the machine and then one repository, whose heading names it (issue 779).
		...inGroup("Rebase conflicts", ["Resolve rebase conflicts as"]),
		{ label: "Rebase conflicts in this repository" },
	],
	orchestration: [
		...inGroup(ORCHESTRATION_SETTINGS_TEXT.group, [ORCHESTRATION_SETTINGS_TEXT.label]),
		{ label: ORCHESTRATION_SETTINGS_TEXT.place, group: ORCHESTRATION_SETTINGS_TEXT.group, keywords: ["side by side", "beside", "under"] },
		...inGroup(LANDING_SETTINGS_TEXT.group, [LANDING_SETTINGS_TEXT.label]),
		{ label: LANDING_TEXT.viewLabel, group: LANDING_SETTINGS_TEXT.group, keywords: ["list", "cards", "landing"] },
		{ label: LANDING_SETTINGS_TEXT.colorsLegend, group: LANDING_SETTINGS_TEXT.group, keywords: ["reset colors", "default", "landing"] },
		...Object.values(LANDING_COLOR_TEXT).map(({ label }) => ({ label, group: LANDING_SETTINGS_TEXT.group, keywords: ["color", "landing"] })),
		{ label: LANDING_TEXT.checkLabel, group: LANDING_SETTINGS_TEXT.group, keywords: ["test", "landing", "command"] },
		{ label: PLAN_HOLD_TEXT.group, keywords: ["usage", "queue", "hold"] },
		{ label: PLAN_HOLD_TEXT.floor, group: PLAN_HOLD_TEXT.group, keywords: ["usage", "queue", "percent"] },
		{ label: PLAN_HOLD_TEXT.reserve, group: PLAN_HOLD_TEXT.group, keywords: ["reserve", "percent"] },
		{ label: REVIEW_LOOP_SETTINGS_TEXT.group, keywords: ["reviewer", "rounds", "review"] },
		{ label: REVIEW_LOOP_SETTINGS_TEXT.rounds, group: REVIEW_LOOP_SETTINGS_TEXT.group, keywords: ["limit", "off", "loop"] },
		{ label: REVIEW_LOOP_SETTINGS_TEXT.mergeUnreviewed, group: REVIEW_LOOP_SETTINGS_TEXT.group, keywords: ["merge when ready", "unreviewed", "merging"] },
		{ label: CREW_ANSWERERS_TEXT.group, keywords: ["ask", "crew", "answer"] },
		{ label: CREW_ANSWERERS_TEXT.legend, group: CREW_ANSWERERS_TEXT.group, keywords: ["ask", "question", "orchestrator", "you"] },
		{ label: CREWS_TEXT.group, keywords: ["crew", "role", "roles", "orchestrator", "implementer", "reviewer", "default crew", "model", "effort", "label", "label rule", "rules by label", "fallback", "limit", "take over"] },
		{ label: AGENT_RULES_TEXT.group, keywords: ["automatic", "follow-ups", "terms"] },
		...AGENTS.flatMap(agent => [
			...agent.terms?.signInKinds === undefined ? [] : [{ label: signInLabel(agent.name), group: AGENT_RULES_TEXT.group, keywords: ["login", "plan", "api key"] }],
			{ label: followUpsLabel(agent.name), group: AGENT_RULES_TEXT.group },
		]),
	],
	speech: [
		{ label: SPEECH_TEXT.group },
		{ label: SPEECH_TEXT.label, group: SPEECH_TEXT.group, keywords: ["dictation", "voice", "microphone", "transcribe"] },
		{ label: SPEECH_TEXT.modelGroup },
		{ label: SPEECH_TEXT.model, group: SPEECH_TEXT.modelGroup, keywords: ["download"] },
	],
	chops: [
		...inGroup("Behaviour", ["Use chops", "Play each chop's sound"]),
		{ label: "Your chops" },
		{ label: "From the repository" },
	],
	shortcuts: [
		...shortcutGroups(true).flatMap(group => inGroup(group.title, group.ids.map(id => SHORTCUT_LABELS[id]))),
		{ label: "Fixed keys" },
	],
	phone: [
		...inGroup(PHONE_GROUPS.connection, ["Let phones connect"]),
		{ label: PHONE_GROUPS.pair, keywords: ["pair a phone", "qr code", "iphone", "android", "tailscale"] },
		{ label: PHONE_GROUPS.paired },
		{ label: PHONE_GROUPS.computer, keywords: ["pair a computer", "laptop", "link"] },
		{ label: PHONE_GROUPS.computers },
		{ label: PHONE_GROUPS.reports, keywords: ["bug", "report a problem", "copy path"] },
		...inGroup(PHONE_GROUPS.notifications, ["Notify phones when an agent needs you", "Notify phones when an agent finishes", "Notify phones when a terminal rings its bell"]),
		...inGroup(PHONE_GROUPS.permissions, ["Let phones resolve merge conflicts", "Let phones edit files", "Allow adding and removing repositories from phones and computers", "Allow making and changing issues from phones and computers", "Allow Done, Discard, and removing containers from phones and computers"]),
	],
	computers: [
		{ label: COMPUTERS_LINKS_LABEL, keywords: ["phone", "paired computers"] },
		{ label: COMPUTERS_GROUPS.add, keywords: ["pair a computer", "connect", "laptop"] },
		{ label: LINK_LABEL, group: COMPUTERS_GROUPS.add },
		{ label: COMPUTERS_GROUPS.list, keywords: ["rename", "remove", "reachable", "address"] },
	],
	notifications: [
		{ label: "Status hooks" },
		...inGroup("Desktop notifications", ["Show desktop notifications"]),
		...inGroup("Orchestration", ["Mute workers' notifications"]),
		...inGroup("Per state", ["When an agent"]),
	],
	fetch: inGroup("Background fetching", ["Fetch in the background", "Minutes between fetches"]),
	pull: [...inGroup("Confirmation", ["Ask before pulling", "Ask before pushing"]), { label: "Skip for these repositories", keywords: ["pull", "push", "publish", "confirm", "don't ask"] }],
	about: [{ label: "Version" }, { label: "Updates" }, { label: "Saved keys", keywords: ["keyring", "unlock", "locked"] }, { label: "Licenses" }, { label: "Uninstall" }],
	executable: [{ label: "In use" }, ...inGroup("Which Timber", ["Path"])],
	machine: timberItems("machine"),
	repository: timberItems("repository"),
};

/** Where a result is, as its second line says it: the list's group, the section, and the group in the section, those it has. */
export type SearchPlace = readonly string[];

/** One row of the search's results: a section, or a setting or group heading in one. */
export interface SettingsSearchResult {
	/** Unique among the results, for the row's id. */
	key: string;
	section: SettingsSection;
	kind: "section" | "setting";
	label: string;
	/** The group in the section it sits in, or null. */
	group: string | null;
	place: SearchPlace;
	/** Where the typed words are in `label`, as [start, end) ranges in order, none overlapping. */
	marks: readonly (readonly [number, number])[];
}

/** The list's group of each section; About, at the foot, has none. */
function navGroupOf(section: SettingsSection): string | null {
	return SETTINGS_NAV_GROUPS.find(group => group.sections.includes(section))?.label ?? null;
}

/** The sections in the order the list shows them. */
const LISTED_SECTIONS: readonly SettingsSection[] = [...SETTINGS_NAV_GROUPS.flatMap(group => group.sections), SETTINGS_NAV_FOOT];

/** Each word's places in `label`, case ignored, merged where they touch or overlap. */
export function wordMarks(label: string, words: readonly string[]): [number, number][] {
	const lower = label.toLowerCase();
	const ranges: [number, number][] = [];
	for (const word of words) {
		for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + 1)) ranges.push([at, at + word.length]);
	}
	ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	const merged: [number, number][] = [];
	for (const range of ranges) {
		const last = merged.at(-1);
		if (last !== undefined && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
		else merged.push([range[0], range[1]]);
	}
	return merged;
}

const holdsAll = (text: string, words: readonly string[]) => {
	const lower = text.toLowerCase();
	return words.every(word => lower.includes(word));
};
const holdsAny = (text: string, words: readonly string[]) => {
	const lower = text.toLowerCase();
	return words.some(word => lower.includes(word));
};

/**
 * What the search finds for `text`, or null when nothing is typed, so the
 * full list shows. Case is ignored and every typed word must be found, as
 * in the app's other filters. A section matches by its name and its group's
 * name. A setting or group heading matches when at least one word is in its
 * own label or keywords and every word is in its label, its keywords, its
 * group, its section, or the list's group, so "timber" finds Timber's sections without every setting
 * in them. Sections come first, then the rest, each in the list's order.
 */
export function settingsSearch(text: string): SettingsSearchResult[] | null {
	const words = wordsOf(text);
	if (words.length === 0) return null;
	const sections = LISTED_SECTIONS.flatMap(section => sectionMatch(section, words));
	const settings = LISTED_SECTIONS.flatMap(section => itemMatches(section, words));
	return [...sections, ...settings];
}

/** Where a section is in the list: its group's name, when it has one, then its own. */
function sectionPlace(section: SettingsSection): string[] {
	const navGroup = navGroupOf(section);
	const name = SETTINGS_SECTION_LABELS[section];
	return navGroup === null ? [name] : [navGroup, name];
}

/** The section as a result, when every word is in its name or its group's. */
function sectionMatch(section: SettingsSection, words: readonly string[]): SettingsSearchResult[] {
	const around = sectionPlace(section);
	if (!holdsAll(around.join(" "), words)) return [];
	const name = SETTINGS_SECTION_LABELS[section];
	return [{ key: section, section, kind: "section", label: name, group: null, place: around.slice(0, -1), marks: wordMarks(name, words) }];
}

/** The section's settings and group headings that match, by the rule `settingsSearch` gives. */
function itemMatches(section: SettingsSection, words: readonly string[]): SettingsSearchResult[] {
	const around = sectionPlace(section);
	return SETTINGS_SEARCH_ITEMS[section].flatMap((item, index) => {
		const group = item.group ?? null;
		const place = group === null ? around : [...around, group];
		const own = [item.label, ...item.keywords ?? []].join(" ");
		if (!holdsAny(own, words) || !holdsAll([own, ...place].join(" "), words)) return [];
		return [{ key: `${section}-${index}`, section, kind: "setting" as const, label: item.label, group, place, marks: wordMarks(item.label, words) }];
	});
}

/** A result's label in pieces, each marked or not, to draw the typed words in it. */
export function markedParts(label: string, marks: SettingsSearchResult["marks"]): { text: string; marked: boolean }[] {
	const parts: { text: string; marked: boolean }[] = [];
	let at = 0;
	for (const [start, end] of marks) {
		if (start > at) parts.push({ text: label.slice(at, start), marked: false });
		parts.push({ text: label.slice(start, end), marked: true });
		at = end;
	}
	if (at < label.length) parts.push({ text: label.slice(at), marked: false });
	return parts;
}

/** The line above the results: how many there are, or that there are none. */
export function resultCountWords(count: number): string {
	if (count === 0) return "No settings match";
	return count === 1 ? "1 result" : `${count} results`;
}

/** The second line of a result: where it is, such as "Activity › Fetching". */
export function placeWords(place: SearchPlace): string {
	return place.join(" › ");
}

/** The key hint at the end of the field: what focuses it while empty, what clears it once something is typed. */
export function searchKeyHint(text: string, mac: boolean): string {
	if (text !== "") return "Esc";
	return mac ? "⌘F" : "Ctrl F";
}

/** What a key in the search field does: move the active result, pick it, clear the text, or nothing of the search's. */
export type SearchKeyAction = { kind: "move"; active: number } | { kind: "pick" } | { kind: "clear" } | null;

/**
 * A key in the search field, with `count` results and `active` the one
 * that is active: Down and Up step and stop at the ends, Home and End are
 * left to the text, Enter picks the active result, and Escape clears the
 * text when there is some. Escape with nothing typed is the dialog's, which
 * closes it.
 */
export function settingsSearchKey(key: string, text: string, active: number, count: number): SearchKeyAction {
	switch (key) {
		case "ArrowDown":
			return count === 0 ? null : { kind: "move", active: Math.min(active + 1, count - 1) };
		case "ArrowUp":
			return count === 0 ? null : { kind: "move", active: Math.max(active - 1, 0) };
		case "Enter":
			return count === 0 ? null : { kind: "pick" };
		case "Escape":
			return text === "" ? null : { kind: "clear" };
		default:
			return null;
	}
}

/**
 * Do what a key in the search field asks (`settingsSearchKey`), through the
 * field's handlers. Answers whether the key was the search's, so the field
 * keeps it from the dialog.
 */
export function applySearchKey(
	key: string,
	state: { text: string; active: number; count: number },
	handlers: { move(active: number): void; clear(): void; pick(): void },
): boolean {
	const action = settingsSearchKey(key, state.text, state.active, state.count);
	if (action === null) return false;
	if (action.kind === "move") handlers.move(action.active);
	else if (action.kind === "clear") handlers.clear();
	else handlers.pick();
	return true;
}

/** Why a result in another section does nothing while a section saves, as its tooltip says. */
export const SEARCH_BLOCKED_WORDS = "Another section is saving";

/** The parts of a key press `takesSearchFocusKey` reads, so it can be tested without a window. */
export interface SearchFocusKey {
	key: string;
	ctrlKey: boolean;
	metaKey: boolean;
	altKey: boolean;
	shiftKey: boolean;
}

/**
 * Whether a key press anywhere in Settings focuses the search: Ctrl+F, or
 * Cmd+F on macOS, with no other modifier. Not in a field of Settings,
 * Shortcuts, where the key is being set (Ctrl+F is a reserved chord there,
 * which the field says), and not in a dialog shown over Settings.
 */
export function takesSearchFocusKey(event: SearchFocusKey, mac: boolean, where: { shortcutField: boolean; otherDialog: boolean }): boolean {
	if (event.key.toLowerCase() !== "f" || event.altKey || event.shiftKey) return false;
	if (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return false;
	return !where.shortcutField && !where.otherDialog;
}
