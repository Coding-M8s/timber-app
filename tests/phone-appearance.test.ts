import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME } from "../src/shared/builtin-themes";
import { contrastRatio, formatColor, over, parseColor, withAlpha } from "../src/shared/color";
import { CONTRAST_MINIMUMS, type Theme, type UiColor, UI_COLOR_PROPERTIES, customTagTintStrength, tagTintStrength, themeVariables } from "../src/shared/theme";
import {
	PHONE_APPEARANCES, appearanceLabel, appearanceTheme, nextAppearance, phoneSurface, phoneTerminalColors, phoneThemeStyleSheet, readAppearance, themeColor,
} from "../src/phone/appearance";

describe("the phone's theme choice", () => {
	test("is System until one is saved, and an unknown saved value reads as System", () => {
		expect(readAppearance(null)).toBe("system");
		expect(readAppearance("sepia")).toBe("system");
		for (const appearance of PHONE_APPEARANCES) expect(readAppearance(appearance)).toBe(appearance);
	});

	test("the sun button steps through System, Light, and Dark, and its label names the current choice", () => {
		expect(nextAppearance("system")).toBe("light");
		expect(nextAppearance("light")).toBe("dark");
		expect(nextAppearance("dark")).toBe("system");
		expect(PHONE_APPEARANCES.map(appearanceLabel)).toEqual(["Theme: System", "Theme: Light", "Theme: Dark"]);
	});

	test("Light and Dark are Timber Light and Timber Dark whatever the phone says, and System follows the phone", () => {
		for (const dark of [true, false]) {
			expect(appearanceTheme("light", dark)).toBe(DEFAULT_LIGHT_THEME);
			expect(appearanceTheme("dark", dark)).toBe(DEFAULT_DARK_THEME);
		}
		expect(appearanceTheme("system", true)).toBe(DEFAULT_DARK_THEME);
		expect(appearanceTheme("system", false)).toBe(DEFAULT_LIGHT_THEME);
	});

	test("the stylesheet holds the theme's own values: surfaces, tags, statuses, diff tints, and the terminal's colors", () => {
		for (const [appearance, theme] of [["light", DEFAULT_LIGHT_THEME], ["dark", DEFAULT_DARK_THEME]] as const) {
			const sheet = phoneThemeStyleSheet(appearance);
			expect(sheet).not.toContain("@media");
			for (const [name, value] of Object.entries(themeVariables(theme))) expect(sheet).toContain(`${name}: ${value};`);
			expect(sheet).toContain(`color-scheme: ${appearance};`);
		}
		// The theme's own added-line tint, not the mock's.
		expect(phoneThemeStyleSheet("light")).toContain(`--diff-added: ${DEFAULT_LIGHT_THEME.ui.diffAdded};`);
		// In light the header and rows are white bgRaised over bgApp; in dark they are bgApp.
		expect(phoneThemeStyleSheet("light")).toContain(":root { --surface: var(--bg-raised); }");
		expect(phoneThemeStyleSheet("dark")).toContain(":root { --surface: var(--bg-app); }");
	});

	test("System is a media query, so the page changes the moment the phone does", () => {
		const sheet = phoneThemeStyleSheet("system");
		// What is outside the media queries is the light theme; what is inside them, the dark one.
		const queries = [...sheet.matchAll(/@media \(prefers-color-scheme: dark\) \{ (:root \{[^}]*\}) \}/g)].map(match => match[1]!);
		const outside = sheet.replace(/@media \(prefers-color-scheme: dark\) \{ :root \{[^}]*\} \}/g, "");
		expect(queries).toHaveLength(2);
		expect(outside).toContain(`--bg-app: ${DEFAULT_LIGHT_THEME.ui.bgApp};`);
		expect(outside).toContain("--surface: var(--bg-raised);");
		expect(outside).not.toContain(`--bg-app: ${DEFAULT_DARK_THEME.ui.bgApp};`);
		expect(queries.join("\n")).toContain(`--bg-app: ${DEFAULT_DARK_THEME.ui.bgApp};`);
		expect(queries.join("\n")).toContain("--surface: var(--bg-app);");
	});

	test("the status bar takes the header's color", () => {
		expect(themeColor("light", true)).toBe(DEFAULT_LIGHT_THEME.ui.bgRaised);
		expect(themeColor("dark", false)).toBe(DEFAULT_DARK_THEME.ui.bgApp);
		expect(themeColor("system", true)).toBe(DEFAULT_DARK_THEME.ui.bgApp);
		expect(themeColor("system", false)).toBe(DEFAULT_LIGHT_THEME.ui.bgRaised);
		// Welcome has no header: the status bar takes the screen's own bgApp.
		expect(themeColor("light", false, false)).toBe(DEFAULT_LIGHT_THEME.ui.bgApp);
		expect(themeColor("dark", true, false)).toBe(DEFAULT_DARK_THEME.ui.bgApp);
	});
});

/**
 * Where a color is drawn: a theme color, or `surface`, what the header,
 * tabs, and rows are on (bgApp in dark, bgRaised in light).
 */
type Ground = UiColor | "surface";

interface Pair {
	what: string;
	color: Ground;
	on: Ground;
	/** Text needs 4.5:1; an icon, a dot, or a chevron that carries meaning needs 3:1. */
	kind: "text" | "meaning";
}

/**
 * Every color pair the phone page draws, screen by screen. Not checked: the
 * 1px `line` and `lineRaised` dividers and field edges, which are
 * decoration (`line` is also the fill behind the pressed + on a repository
 * header, which is listed), and the agent mark in its maker's own color (Claude's
 * orange), which is not a theme color; the agent's name
 * and "Agent" are always beside a mark in words.
 */
const PAIRS: readonly Pair[] = [
	// Welcome, on bgApp, with the field on bgRaised.
	{ what: "Welcome title, and Try the demo", color: "text", on: "bgApp", kind: "text" },
	{ what: "Welcome lead, how to pair, and field label", color: "text2", on: "bgApp", kind: "text" },
	{ what: "the note about the demo", color: "text3", on: "bgApp", kind: "text" },
	{ what: "pasted link", color: "text", on: "bgRaised", kind: "text" },
	{ what: "field placeholder", color: "text3", on: "bgRaised", kind: "text" },
	{ what: "why it did not pair", color: "error", on: "bgApp", kind: "text" },
	{ what: "Connect label on its fill", color: "surface", on: "text", kind: "text" },
	{ what: "Connecting… label on its dimmer fill", color: "surface", on: "text2", kind: "text" },
	// Confirm, on bgApp, with the desktop's details on a bgRaised card.
	{ what: "the desktop's name, address, and key on the card", color: "text", on: "bgRaised", kind: "text" },
	{ what: "Desktop, Address, and Key labels on the card", color: "text2", on: "bgRaised", kind: "text" },
	{ what: "Confirm title, and Cancel", color: "text", on: "bgApp", kind: "text" },
	{ what: "the note about the key", color: "text2", on: "bgApp", kind: "text" },
	{ what: "the lock beside the note", color: "untracked", on: "bgApp", kind: "meaning" },
	// Workspace: header and rows on the surface, labels and messages on bgApp.
	{ what: "header title", color: "text", on: "surface", kind: "text" },
	{ what: "connection words in a header", color: "text2", on: "surface", kind: "text" },
	{ what: "Connected dot", color: "untracked", on: "surface", kind: "meaning" },
	{ what: "Not connected dot in a header", color: "text3", on: "surface", kind: "meaning" },
	{ what: "Demo dot in a header", color: "behind", on: "surface", kind: "meaning" },
	{ what: "sun button", color: "text2", on: "surface", kind: "meaning" },
	{ what: "gear button, and Back, in the Workspace and Settings headers", color: "text2", on: "surface", kind: "meaning" },
	{ what: "the + on a repository header while pressed", color: "text", on: "line", kind: "meaning" },
	{ what: "pull to refresh", color: "text3", on: "bgApp", kind: "text" },
	{ what: "repository label", color: "text3", on: "bgApp", kind: "text" },
	{ what: "loading, empty, and note", color: "text2", on: "bgApp", kind: "text" },
	{ what: "a repository's failure", color: "error", on: "bgApp", kind: "text" },
	{ what: "worktree name", color: "text", on: "surface", kind: "text" },
	{ what: "branch", color: "text2", on: "surface", kind: "text" },
	{ what: "ahead", color: "ahead", on: "surface", kind: "text" },
	{ what: "behind", color: "behind", on: "surface", kind: "text" },
	{ what: "row chevron", color: "text3", on: "surface", kind: "meaning" },
	// The Settings screen (issue 808): rows on the surface in the Notify this phone row's style, Disconnect with its own title.
	{ what: "Disconnect button in Settings", color: "text2", on: "surface", kind: "text" },
	{ what: "Settings header title, and the Disconnect row's title", color: "text", on: "surface", kind: "text" },
	// The connection log (issue 824): lines on the surface, its note and empty sentence as the list's, and its button on Welcome and Confirm.
	{ what: "a log line's event", color: "text", on: "surface", kind: "text" },
	{ what: "a log line's time and reason, and Copy", color: "text2", on: "surface", kind: "text" },
	{ what: "Connection log on Welcome and Confirm", color: "text", on: "bgApp", kind: "text" },
	// Notify this phone (issue 460): a row on the surface, its switch drawn in theme colors.
	{ what: "Notify this phone", color: "text", on: "surface", kind: "text" },
	{ what: "why it cannot be on", color: "text2", on: "surface", kind: "text" },
	{ what: "why turning it on or off failed", color: "error", on: "surface", kind: "text" },
	{ what: "the steps that make notifications work", color: "text2", on: "surface", kind: "text" },
	{ what: "the switch's knob when on, on its filled track", color: "surface", on: "text", kind: "meaning" },
	{ what: "the switch's knob when off", color: "text3", on: "surface", kind: "meaning" },
	// Dictation (issue 461): the microphone on a key's fill, drawn filled while listening; its settings are rows on the surface.
	{ what: "the microphone", color: "text", on: "bgRaised", kind: "meaning" },
	{ what: "the microphone while listening, on its fill", color: "surface", on: "text", kind: "meaning" },
	{ what: "the microphone while recording: its icon on the error fill", color: "surface", on: "error", kind: "meaning" },
	{ what: "the line while listening", color: "text2", on: "surface", kind: "text" },
	{ what: "why dictation stopped", color: "error", on: "surface", kind: "text" },
	{ what: "the dictation rows' titles", color: "text", on: "surface", kind: "text" },
	{ what: "the dictation rows' note and the seconds unit", color: "text2", on: "surface", kind: "text" },
	{ what: "the seconds typed in the box", color: "text", on: "bgRaised", kind: "text" },
	// Attachments (issue 866): the button on a key's fill, the tray's rows on bgRaised over the surface, and the lines under them.
	{ what: "the attach button", color: "text", on: "bgRaised", kind: "meaning" },
	{ what: "an attached file's name, its icon, Retry, and Remove", color: "text", on: "bgRaised", kind: "text" },
	{ what: "what an attached file is doing", color: "text2", on: "bgRaised", kind: "text" },
	{ what: "why an attached file did not go", color: "error", on: "bgRaised", kind: "text" },
	{ what: "what the last pick or send said, under the tray", color: "text2", on: "surface", kind: "text" },
	{ what: "the attach sheet's Take photo, Photo library, and Files labels on their fill", color: "surface", on: "text", kind: "text" },
	// Worktree: header and tabs on the surface, sessions in rows.
	{ what: "back chevron", color: "text", on: "surface", kind: "meaning" },
	{ what: "repository and sync in the header", color: "text2", on: "surface", kind: "text" },
	{ what: "selected tab and its underline", color: "text", on: "surface", kind: "text" },
	{ what: "other tabs", color: "text3", on: "surface", kind: "text" },
	{ what: "agent mark in the text color", color: "text", on: "surface", kind: "meaning" },
	{ what: "agent the registry does not know", color: "ahead", on: "surface", kind: "meaning" },
	{ what: "shell icon", color: "text2", on: "surface", kind: "meaning" },
	// Changes: group names on bgApp, files in rows on the surface.
	{ what: "group name", color: "text3", on: "bgApp", kind: "text" },
	{ what: "file name", color: "text", on: "surface", kind: "text" },
	{ what: "file folder", color: "text3", on: "surface", kind: "text" },
	{ what: "modified letter", color: "modified", on: "surface", kind: "text" },
	{ what: "untracked letter and lines added", color: "untracked", on: "surface", kind: "text" },
	{ what: "removed letter and lines removed", color: "error", on: "surface", kind: "text" },
	// Pull request tab (issue 819): sections on the surface under headings on bgApp, which are buttons with a chevron.
	{ what: "a pull request section's heading button, and its chevron", color: "text3", on: "bgApp", kind: "text" },
	{ what: "the sentences of a pull request section, and a check's result", color: "text2", on: "surface", kind: "text" },
	{ what: "a failing check, changes requested, and a comment that could not be read", color: "error", on: "surface", kind: "text" },
	{ what: "an outdated comment's word", color: "modified", on: "surface", kind: "text" },
	{ what: "the arrow after a check's name", color: "text3", on: "surface", kind: "meaning" },
	// Diff: the header on the surface, the lines on bgPane, hunks on bgMain.
	{ what: "unchanged lines", color: "text2", on: "bgPane", kind: "text" },
	{ what: "notes in the diff", color: "text3", on: "bgPane", kind: "text" },
	{ what: "hunk header", color: "text3", on: "bgMain", kind: "text" },
	{ what: "added line", color: "text", on: "diffAdded", kind: "text" },
	{ what: "removed line", color: "text", on: "diffRemoved", kind: "text" },
	{ what: "added words", color: "text", on: "diffAddedWord", kind: "text" },
	{ what: "removed words", color: "text", on: "diffRemovedWord", kind: "text" },
	{ what: "a row of unchanged lines (issue 816)", color: "text2", on: "bgMain", kind: "text" },
	{ what: "where the file is in the list (issue 816)", color: "text2", on: "surface", kind: "text" },
	// Compare with (issue 816): its title and notes on bgApp, the choices on bgRaised, the chosen one on the surface.
	{ what: "Compare with, and what is compared", color: "text3", on: "bgApp", kind: "text" },
	{ what: "why Base is not available", color: "text2", on: "bgApp", kind: "text" },
	{ what: "the other choice", color: "text2", on: "bgRaised", kind: "text" },
	{ what: "the chosen one", color: "text", on: "surface", kind: "text" },
	// Terminal (issue 450): the header and the input rows on the surface, the pane on bgPane, keys and the field on bgRaised.
	{ what: "session name", color: "text", on: "surface", kind: "text" },
	{ what: "worktree and kind under the name, and the notice over the pane", color: "text2", on: "surface", kind: "text" },
	{ what: "Stop and its outline", color: "error", on: "surface", kind: "text" },
	{ what: "key labels and typed text, and the text size buttons (issue 811)", color: "text", on: "bgRaised", kind: "text" },
	{ what: "Aa and the size now, on the header's and the text size row's surface (issue 811)", color: "text", on: "surface", kind: "text" },
	{ what: "Ctrl or Alt held, Enter, and Fit to width held, on their fill", color: "surface", on: "text", kind: "text" },
	// The keyboard button's outline and the field's Clear x (issue 865).
	{ what: "the keyboard button's icon", color: "text", on: "bgRaised", kind: "meaning" },
	{ what: "the x that clears the field", color: "text2", on: "bgRaised", kind: "meaning" },
	{ what: "the pane behind the terminal", color: "text", on: "bgPane", kind: "text" },
	// Commit and its sheet (issue 454): files on a bgRaised box, the message, commands on bgPane, notes and problems on bgApp or the sheet's bgRaised.
	{ what: "Commit title, and a note about the commit", color: "text", on: "bgApp", kind: "text" },
	{ what: "the line after a commit", color: "untracked", on: "bgApp", kind: "text" },
	{ what: "the box of a file", color: "ahead", on: "bgRaised", kind: "meaning" },
	{ what: "the group of a file in Commit", color: "text3", on: "bgRaised", kind: "text" },
	{ what: "Pull, Push, Publish, the message, and the sheet's title and Cancel", color: "text", on: "bgRaised", kind: "text" },
	{ what: "the sheet's label", color: "text2", on: "bgRaised", kind: "text" },
	{ what: "the commands Commit and a sheet run", color: "text", on: "bgPane", kind: "text" },
	{ what: "why Commit may not run", color: "text2", on: "bgApp", kind: "text" },
	{ what: "what Git said, in the sheet", color: "error", on: "bgRaised", kind: "text" },
	// Done and Discard (issue 458): the Done row's name on the surface, Discard in a group's heading on bgApp, the lists on bgPane.
	{ what: "the Done row's name", color: "error", on: "surface", kind: "text" },
	{ what: "Discard in a group's heading, and its outline", color: "error", on: "bgApp", kind: "text" },
	{ what: "a caution in the Done sheet: commits lost, or files Timber could not list", color: "error", on: "bgRaised", kind: "text" },
	{ what: "the files a removal or a discard loses", color: "text", on: "bgPane", kind: "text" },
	{ what: "the kind of each of those files", color: "text2", on: "bgPane", kind: "text" },
	{ what: "Run and Commit labels on their fill", color: "surface", on: "text", kind: "text" },
	// Containers (issue 1621): names and buttons on bgApp, the quiet words beside them, and the dots.
	{ what: "a container's name, and its worktree's", color: "text", on: "bgApp", kind: "text" },
	{ what: "a port, and what a menu says of a container", color: "text2", on: "bgApp", kind: "text" },
	{ what: "stopped, and why a container is in no worktree", color: "text3", on: "bgApp", kind: "text" },
	{ what: "what Docker said of one that failed", color: "error", on: "bgApp", kind: "text" },
	{ what: "the dot of a running container", color: "untracked", on: "bgApp", kind: "meaning" },
	{ what: "the dot of one that wants a look", color: "behind", on: "bgApp", kind: "meaning" },
	// Actions and New worktree (issue 455, the actions moved in issue 807): rows on the surface, chips and the sheet's fields on bgRaised, notes on bgApp.
	{ what: "an action row's label", color: "text", on: "surface", kind: "text" },
	{ what: "why an action row is off", color: "text2", on: "surface", kind: "text" },
	{ what: "the chevron of an action row", color: "text3", on: "surface", kind: "meaning" },
	{ what: "the Branch button's icon", color: "text", on: "bgRaised", kind: "meaning" },
	{ what: "a chip's label, and the Name and Title fields", color: "text", on: "bgRaised", kind: "text" },
	{ what: "the chosen Start chip's border", color: "text", on: "bgRaised", kind: "meaning" },
	{ what: "the box of Run setup scripts and Draft", color: "ahead", on: "bgRaised", kind: "meaning" },
	{ what: "the Name field's placeholder and the notes under the commands", color: "text2", on: "bgApp", kind: "text" },
	{ what: "why the worktree was not made", color: "error", on: "bgApp", kind: "text" },
	{ what: "the sheet's notes", color: "text2", on: "bgRaised", kind: "text" },
	// New worktree (issue 821): the switch's modes on bgPane, the chosen one on fillSelected, Name's floating list on the surface, and the branch list on bgRaised, each with its key, status, kind, and mark.
	{ what: "the chosen mode of the switch", color: "text", on: "fillSelected", kind: "text" },
	{ what: "the other mode of the switch", color: "text2", on: "bgPane", kind: "text" },
	{ what: "the switch's focus ring", color: "focus", on: "bgPane", kind: "meaning" },
	{ what: "an issue's key and title in Name's list", color: "text", on: "surface", kind: "text" },
	{ what: "an issue's status and the mark of an issue with a worktree, and the line over the list", color: "text2", on: "surface", kind: "text" },
	{ what: "a branch's name in the list", color: "text", on: "bgRaised", kind: "text" },
	{ what: "a branch's kind in the list", color: "text2", on: "bgRaised", kind: "text" },
	{ what: "the sheet's heading for how it ended, its link, and a refusal", color: "text", on: "bgRaised", kind: "text" },
	{ what: "the sheet's conflicted files", color: "text", on: "bgRaised", kind: "text" },
	{ what: "what did not start, on Workspace", color: "text2", on: "bgApp", kind: "text" },
	// Files and File (issue 822): the tree and the matches on the surface, a file's contents on bgPane.
	{ what: "an entry of the tree", color: "text", on: "surface", kind: "text" },
	{ what: "an ignored entry, and the ignored and link marks", color: "text3", on: "surface", kind: "text" },
	{ what: "a file's plain text", color: "text", on: "bgPane", kind: "text" },
	{ what: "line numbers", color: "text3", on: "bgPane", kind: "text" },
	{ what: "why a file is not shown", color: "text2", on: "bgPane", kind: "text" },
	{ what: "why a file could not be read", color: "error", on: "bgPane", kind: "text" },
	// Folding a repository (issue 861): its name and chevron are text3 on the header; the summary of its agents takes a status color; pressed, the name is drawn in the text color on the line fill.
	{ what: "a folded repository's summary while its agents work", color: "ahead", on: "bgApp", kind: "text" },
	{ what: "a folded repository's summary when an agent needs you", color: "behind", on: "bgApp", kind: "text" },
	{ what: "a folded repository's summary when an agent is done", color: "untracked", on: "bgApp", kind: "text" },
	{ what: "a folded repository's summary when an agent failed", color: "error", on: "bgApp", kind: "text" },
	{ what: "a folded repository's summary when its agents are idle, and its name", color: "text3", on: "bgApp", kind: "text" },
	{ what: "the pressed repository name, chevron, and summary", color: "text", on: "line", kind: "text" },
	// The agents summary above the banner, and reading sessions (issue 815): counts in their state's color on bgApp, the buttons on bgApp or the surface, pressed on the line fill.
	{ what: "the agents summary's working count", color: "ahead", on: "bgApp", kind: "text" },
	{ what: "the agents summary's needs you count", color: "behind", on: "bgApp", kind: "text" },
	{ what: "the agents summary's done count", color: "untracked", on: "bgApp", kind: "text" },
	{ what: "the agents summary's error and crashed counts", color: "error", on: "bgApp", kind: "text" },
	{ what: "the agents summary's idle count", color: "text3", on: "bgApp", kind: "text" },
	{ what: "Mark all read, and the commas between the counts", color: "text2", on: "bgApp", kind: "text" },
	{ what: "Mark all read while pressed", color: "text", on: "line", kind: "text" },
	// Bots (issue 917): each bot on the surface, with the desktop's colors for its state and its Slack line.
	{ what: "a bot's name", color: "text", on: "surface", kind: "text" },
	{ what: "a bot that is off, what its switch does, its summary, and its last line", color: "text2", on: "surface", kind: "text" },
	{ what: "a bot that is on, and Slack connected", color: "ahead", on: "surface", kind: "text" },
	{ what: "a bot that needs approval, and Slack connecting", color: "modified", on: "surface", kind: "text" },
	{ what: "a bot that is invalid or cannot run, why, and Slack's connection lost", color: "error", on: "surface", kind: "text" },
	{ what: "Mark read beside a session's row", color: "text2", on: "surface", kind: "text" },
	{ what: "Mark read while pressed", color: "text", on: "line", kind: "text" },
	{ what: "a read session's status, such as Done, seen", color: "text3", on: "surface", kind: "text" },
	// Arenas (issue 920): the header over an arena's attempts on Workspace, the Arena screen, the comparison, and the Keep sheet.
	{ what: "an arena's name on its header, and the summary line of the Arena screen", color: "text", on: "bgApp", kind: "text" },
	{ what: "an arena's detail and Beta mark, and the command that counts its changes", color: "text2", on: "bgApp", kind: "text" },
	{ what: "the arena header's chevron", color: "text3", on: "bgApp", kind: "meaning" },
	{ what: "an attempt's label on its card, and a file's path in the comparison", color: "text", on: "surface", kind: "text" },
	{ what: "an attempt's tool, time, changes, and status words, and what each attempt did to a file", color: "text2", on: "surface", kind: "text" },
	{ what: "an attempt whose agent is asleep or not started, and a status seen", color: "text3", on: "surface", kind: "meaning" },
	{ what: "Keep, and Compare changes, in the button's own style", color: "text", on: "bgApp", kind: "text" },
	{ what: "the A and B choosers", color: "text", on: "bgRaised", kind: "text" },
	{ what: "the A and B labels over the choosers", color: "text3", on: "bgApp", kind: "text" },
	{ what: "the A | B switch, the attempt shown and the other", color: "text", on: "surface", kind: "text" },
	{ what: "what a Keep came to on Workspace, and the lines for each attempt", color: "text2", on: "bgApp", kind: "text" },
	{ what: "a Keep that failed or got no answer", color: "error", on: "bgApp", kind: "text" },
	{ what: "a Keep that failed or got no answer, in its sheet", color: "error", on: "bgRaised", kind: "text" },
	{ what: "a Keep that worked, in its sheet", color: "untracked", on: "bgRaised", kind: "text" },
	// Issue 1190: a merged worktree's name, in the merged color unless another is chosen on the desktop.
	{ what: "a merged worktree's name", color: "merged", on: "surface", kind: "text" },
];

const resolveGround = (theme: Theme, ground: Ground): string => theme.ui[ground === "surface" ? phoneSurface(theme) : ground];

describe("every color pair the phone draws", () => {
	for (const theme of [DEFAULT_LIGHT_THEME, DEFAULT_DARK_THEME]) {
		test(`passes the contrast minimums in ${theme.name}`, () => {
			const failing = PAIRS
				.map(pair => ({ ...pair, ratio: contrastRatio(resolveGround(theme, pair.color), resolveGround(theme, pair.on), theme.ui.bgApp) }))
				.filter(pair => pair.ratio < CONTRAST_MINIMUMS[pair.kind])
				.map(pair => `${pair.what}: ${pair.color} on ${pair.on} is ${pair.ratio.toFixed(2)}`);
			expect(failing).toEqual([]);
		});
	}

	test("the + on a repository header is filled with the line color and drawn in the text color while pressed", () => {
		const css = readFileSync(resolve(import.meta.dirname, "../src/phone/styles.css"), "utf8");
		const rule = css.match(/\.group-new:not\(\[aria-disabled="true"\]\):active \{([^}]*)\}/);
		expect(rule).not.toBeNull();
		expect(rule![1]).toContain("background: var(--line);");
		expect(rule![1]).toContain("color: var(--text);");
	});

	test("the repository's fold button is filled with the line color and drawn in the text color while pressed, the summary too, over its status color", () => {
		const css = readFileSync(resolve(import.meta.dirname, "../src/phone/styles.css"), "utf8");
		const pressed = css.match(/\.repository-fold:active \{([^}]*)\}/);
		expect(pressed).not.toBeNull();
		expect(pressed![1]).toContain("background: var(--line);");
		expect(pressed![1]).toContain("color: var(--text);");
		// Three classes beat the status color's one, whichever file loads later.
		const summary = css.match(/\.repository-fold:active \.group-status \{([^}]*)\}/);
		expect(summary).not.toBeNull();
		expect(summary![1]).toContain("color: inherit;");
	});

	test("the page draws only theme colors, each of them in the list above", () => {
		const phone = resolve(import.meta.dirname, "../src/phone");
		const files = [
			join(phone, "styles.css"), join(phone, "App.tsx"), join(phone, "main.tsx"),
			...readdirSync(join(phone, "screens")).map(name => join(phone, "screens", name)),
		];
		const byProperty = new Map<string, UiColor>(Object.entries(UI_COLOR_PROPERTIES).map(([color, property]) => [property, color as UiColor]));
		const listed = new Set<string>(PAIRS.flatMap(pair => [pair.color, pair.on]));
		// Not colors, or decoration: the safe-area insets, the Files tree's indent and the File screen's line height and gutter width, the mono stack, the diff's sizes and counts, and the hairline dividers. `--line` is also the pressed +'s fill, which is listed above and checked by its own test. `--tag` is a row's or a header's tag color and `--row-tint` that color at the theme's tint, drawn over the surface, which the tests of issue 912 below check.
		const exempt = new Set(["--tag", "--row-tint", "--safe-top", "--safe-bottom", "--safe-left", "--safe-right", "--mono", "--line", "--line-raised", "--diff-font", "--diff-leading", "--diff-row", "--diff-pad", "--lines", "--columns", "--tree-indent", "--file-line", "--file-gutter"]);
		const unlisted: string[] = [];
		for (const file of files) {
			const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
			expect({ file, literals: code.match(/#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(/gi) ?? [] }).toEqual({ file, literals: [] });
			for (const [, property] of code.matchAll(/var\((--[a-z0-9-]+)\)/g)) {
				if (exempt.has(property!)) continue;
				const color = property === "--surface" ? "surface" : byProperty.get(property!);
				if (color === undefined || !listed.has(color)) unlisted.push(`${property} in ${file}`);
			}
		}
		expect(unlisted).toEqual([]);
	});
});

/** What a tint is drawn as over the phone's surface: the color at the strength, laid over what the rows are drawn on. */
const tintedSurface = (theme: Theme, color: string, strength: number): string =>
	formatColor(over(parseColor(withAlpha(color, strength))!, { ...parseColor(theme.ui[phoneSurface(theme)])!, a: 1 }));

describe("the Workspace list's full colors (issue 912)", () => {
	// The words and the status colors a row and a header are drawn in. Over the surface every one keeps the text minimum, in both themes and for every tag color.
	const WORDS: readonly UiColor[] = ["text", "text2", "text3", "behind", "ahead", "modified", "untracked", "error", "merged", "snoozed"];
	const TAGS: readonly UiColor[] = ["tag1", "tag2", "tag3", "tag4", "tag5"];
	// Colors a person may pick: the extremes and a mid color of each hue family.
	const CUSTOM = ["#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff", "#00ffff", "#808080", "#00ee55", "#ff7a00"];

	for (const theme of [DEFAULT_LIGHT_THEME, DEFAULT_DARK_THEME]) {
		test(`every word and status color is readable at ${CONTRAST_MINIMUMS.text}:1 on each theme tag color's tint over the surface in ${theme.name}`, () => {
			const strength = tagTintStrength(theme.ui);
			for (const tag of TAGS) {
				const ground = tintedSurface(theme, theme.ui[tag], strength);
				for (const word of WORDS) expect({ tag, word, ratio: contrastRatio(theme.ui[word], ground) >= CONTRAST_MINIMUMS.text }).toEqual({ tag, word, ratio: true });
			}
		});

		test(`and on a custom color's own tint over the surface in ${theme.name}`, () => {
			for (const custom of CUSTOM) {
				const strength = customTagTintStrength(theme.ui, custom);
				const ground = tintedSurface(theme, custom, strength);
				for (const word of WORDS) expect({ custom, word, ratio: contrastRatio(theme.ui[word], ground) >= CONTRAST_MINIMUMS.text }).toEqual({ custom, word, ratio: true });
			}
		});
	}

	test("the page's stylesheet tints a row and a colored header over --surface in Full color, and the bar stays in both choices", () => {
		const css = readFileSync(resolve(import.meta.dirname, "../src/phone/styles.css"), "utf8");
		const full = css.match(/\.workspace-list\[data-colors="full"\] \.worktree-item,\s*\.workspace-list\[data-colors="full"\] \.repository-head\.colored,\s*\.workspace-list\[data-colors="full"\] \.repository-group-header\.colored \{([^}]*)\}/);
		expect(full?.[1]).toContain("--row-tint: color-mix(in srgb, var(--tag) var(--tag-tint, 16%), transparent);");
		expect(full?.[1]).toContain("background: linear-gradient(var(--row-tint), var(--row-tint)), var(--surface);");
		// The bar and the stripe are not under a choice: they draw in both.
		expect(css).toMatch(/\.worktree-row \.stripe \{[^}]*background: var\(--tag\);/);
		expect(css).toMatch(/\.repository-head\.colored::before,\s*\.repository-group-header\.colored::before \{[^}]*width: 3px;[^}]*background: var\(--tag\);/);
	});
});

describe("the Terminal screen's xterm (issue 450)", () => {
	for (const theme of [DEFAULT_LIGHT_THEME, DEFAULT_DARK_THEME]) {
		test(`draws the theme's terminal colors on bgPane in ${theme.name}, its text at 4.5:1`, () => {
			const colors = phoneTerminalColors(theme);
			expect(colors).toEqual({ ...theme.terminal, background: theme.ui.bgPane, selectionInactiveBackground: theme.terminal.selectionBackground });
			// The phone's xterm never has focus, so the selection it draws is the inactive one, in the active color.
			expect(colors.selectionInactiveBackground).toBe(colors.selectionBackground);
			expect(contrastRatio(colors.foreground, colors.background, theme.ui.bgApp)).toBeGreaterThanOrEqual(CONTRAST_MINIMUMS.text);
		});
	}
});
