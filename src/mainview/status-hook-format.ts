/**
 * The words of an agent row's status line in Settings, Agents, and of the
 * status hook dialogs (see docs/design.md, "Status hooks"). Pure.
 */
import { type HookDetails, type HookState, type StatusHookView, describeStates, hookedAgent } from "../shared/status-hooks";

/** What a status line's buttons and a dialog do. */
export type HookAction = "install" | "remove" | "add-by-hand" | "remove-by-hand" | "differs";

export interface StatusLineModel {
	/** The words before the line's text, set apart: "Status" or "Status hook". */
	label: string;
	text: string;
	/** An error line is in the error color, and says its label in its text. */
	tone: "hint" | "error";
	actions: { action: HookAction; label: string }[];
}

type LineAction = StatusLineModel["actions"][number];

/** The line under a saved agent's row, or null when the row shows none: an agent not known, or one that cannot report. */
export function describeStatusLine(view: StatusHookView): StatusLineModel | null {
	if (view.source === "osc-7501") return selfReportLine(view.reports);
	const hook = view.hook;
	if (view.source !== "hook" || hook === null) return null;
	return hookLine(hook, view.reports);
}

/** The line for an agent that reports its status itself. */
export function selfReportLine(reports: StatusHookView["reports"]): StatusLineModel {
	const states = describeStates(reports);
	return { label: "Status", text: states === "" ? "Reports its status itself." : `Reports ${states} itself.`, tone: "hint", actions: [] };
}

/** The line's button that takes the hook out: Remove, or the entries or file to take out by hand. */
export function removeButton(hook: Pick<HookDetails, "byHand" | "kind">): LineAction {
	if (hook.byHand === null) return { action: "remove", label: "Remove…" };
	// A file of the app's own is added and taken out whole, not as entries.
	return { action: "remove-by-hand", label: hook.kind === "file" ? "Show the file to delete…" : "Show the entries to remove…" };
}

function hookLine(hook: HookDetails, reports: StatusHookView["reports"]): StatusLineModel {
	const remove = removeButton(hook);
	switch (hook.state.kind) {
		case "off":
			return offLine(hook);
		case "on":
			return onLine(hook, reports, remove);
		case "changed":
			return changedLine(hook, hook.state, remove);
		case "broken":
			return brokenLine(hook, hook.state, remove);
	}
}

/** The line for a hook that is off: Turn on, or the entries or plugin to add by hand. */
export function offLine(hook: Pick<HookDetails, "agent" | "byHand" | "kind">): StatusLineModel {
	const own = hook.kind === "file";
	if (hook.byHand !== null) {
		return { label: "Status hook", text: `Off. ${hook.byHand}`, tone: "hint", actions: [{ action: "add-by-hand", label: own ? "Show the plugin to add…" : "Show the entries to add…" }] };
	}
	return { label: "Status hook", text: `Off. ${(own && hookedAgent(hook.agent)?.status.hook.caveat) || "Its sessions show only running or exited."}`, tone: "hint", actions: [{ action: "install", label: "Turn on…" }] };
}

/** The line for a hook that is on, naming what it reports and whether running the agent checked it. */
export function onLine(hook: Pick<HookDetails, "file" | "run" | "agentName">, reports: StatusHookView["reports"], remove: LineAction): StatusLineModel {
	const states = describeStates(reports);
	const missing = reports.includes("blocked") ? "" : "; not needs you";
	return { label: "Status hook", text: `On, in ${hook.file}. Reports ${states}${missing}.${notRun(hook)}`, tone: "hint", actions: [remove] };
}

function changedLine(hook: Pick<HookDetails, "checked">, state: Extract<HookState, { kind: "changed" }>, remove: LineAction): StatusLineModel {
	return {
		label: "Status hook changed",
		text: `${state.reason} Checked against ${hook.checked}. The app does not rewrite it.`,
		tone: "error",
		// A script that is not the app's has nothing to compare among the entries.
		actions: state.script ? [remove] : [{ action: "differs", label: "Show what differs…" }, remove],
	};
}

/** How a broken hook is fixed: by hand only, or by Remove, which takes out the app's plugin or entries. */
export function brokenFix(hook: Pick<HookDetails, "present" | "kind">): string {
	if (hook.present.length === 0) return "Fix it by hand";
	return hook.kind === "file" ? "Remove deletes the app's plugin, or fix it by hand" : "Remove takes out the app's entries, or fix it by hand";
}

function brokenLine(hook: Pick<HookDetails, "present" | "kind">, state: Extract<HookState, { kind: "broken" }>, remove: LineAction): StatusLineModel {
	// The app's entries can still be taken out when they are there, as when only the script is missing.
	return {
		label: "Status hook broken",
		text: `${state.reason} ${brokenFix(hook)}, then open Settings, Agents again.`,
		tone: "error",
		actions: hook.present.length > 0 ? [remove] : [],
	};
}

export interface HookDialogModel {
	title: string;
	lead: string;
	/** A note under the lead, quieter, or null. */
	note: string | null;
	/** Exact text, each under its label, shown in full. */
	blocks: { label: string; text: string }[];
	/** The button that writes, or null for a dialog that only shows. */
	confirm: { label: string; danger: boolean; running: string } | null;
	/** What Copy puts on the clipboard, or null for no Copy. */
	copy: string | null;
	/** The label of the button that closes. */
	cancel: string;
	/** From the differs dialog: the button that opens Remove, or null. */
	next: { action: HookAction; label: string } | null;
}

/** What every dialog builder starts from: the hook, the agent's name, the states it reports, and the app's entries in the file now. */
interface DialogContext {
	hook: HookDetails;
	name: string;
	states: string;
	present: string;
}

type DialogBuilder = (context: DialogContext) => HookDialogModel;

const QUIET = { note: null, copy: null, next: null };

/** The dialog for an action on an agent's hook, as last read. */
export function describeHookDialog(hook: HookDetails, reports: StatusHookView["reports"], action: HookAction): HookDialogModel {
	if (hook.kind === "file") return describePluginDialog(hook, reports, action);
	return ENTRY_DIALOGS[action](dialogContext(hook, reports));
}

function dialogContext(hook: HookDetails, reports: StatusHookView["reports"]): DialogContext {
	return { hook, name: hook.agentName, states: describeStates(reports), present: hook.present.join("\n") };
}

/** "an entry" or "<n> entries", for the entries Turn on adds. */
export function entryCount(entries: string): string {
	const count = entries.match(/"command":/g)?.length ?? 0;
	return count === 1 ? "an entry" : `${count} entries`;
}

/** The Turn on dialog's note for entries: where they go, the agent's caveat, and whether running the agent checked them. */
export function entriesInstallNote(hook: HookDetails): string {
	return [hook.exists ? `Adds to ${hook.file}. Nothing else in it changes.` : `Makes ${hook.file}, which is not there yet.`, hookedAgent(hook.agent)?.status.hook.caveat].filter(Boolean).join(" ") + notRun(hook);
}

/** The block that shows the script the entries run. */
const scriptBlock = (hook: HookDetails) => ({ label: `The script they run, ${hook.scriptPath ?? ""}`, text: hook.script ?? "" });

/** The reason a changed hook gives, or "" for one in another state. */
const changedReason = (hook: HookDetails) => (hook.state.kind === "changed" ? hook.state.reason : "");

/** The differs dialog: the entries or file in it now beside what the app writes, and the button on to Remove. */
function differsDialog({ hook, name, present }: DialogContext, lead: string, written: string, byHandLabel: string): HookDialogModel {
	return {
		...QUIET,
		title: `The ${name} status hook changed`,
		lead: `${changedReason(hook)} The app does not rewrite it. ${lead}`,
		blocks: [
			{ label: `In ${hook.file} now`, text: present === "" ? "(none)" : present },
			{ label: written, text: hook.entries },
		],
		confirm: null,
		cancel: "Close",
		next: hook.byHand === null ? { action: "remove", label: "Remove…" } : { action: "remove-by-hand", label: byHandLabel },
	};
}

/** The dialogs for entries the app adds to an agent's shared hooks file. */
const ENTRY_DIALOGS: Record<HookAction, DialogBuilder> = {
	install: ({ hook, name, states }) => ({
		...QUIET,
		title: `Turn on the ${name} status hook?`,
		lead: `${name} does not report its status. This adds ${entryCount(hook.entries)} to its hooks file, so its sessions in the app show ${states}, with their notifications and sounds. ${name} runs them in every terminal; outside the app they do nothing.`,
		note: entriesInstallNote(hook),
		blocks: [
			{ label: hook.exists ? `Added to ${hook.file}` : hook.file, text: hook.entries },
			scriptBlock(hook),
		],
		confirm: { label: "Turn on", danger: false, running: "Turning on…" },
		cancel: "Cancel",
	}),
	remove: ({ hook, name, present }) => ({
		...QUIET,
		title: `Remove the ${name} status hook?`,
		lead: `Takes the app's entries out of ${hook.file}. Your own hooks and every other key stay as they are. ${name} sessions then show only running or exited.`,
		blocks: [{ label: `Removed from ${hook.file}`, text: present }],
		confirm: { label: "Remove", danger: true, running: "Removing…" },
		cancel: "Cancel",
	}),
	"add-by-hand": ({ hook, name }) => ({
		...QUIET,
		title: `Add the ${name} status hook by hand`,
		lead: `${hook.byHand ?? ""} Add these entries to its "hooks" yourself; Settings shows On once they are there.`,
		note: `Done puts the script they run at ${hook.scriptPath}, in the app's own folder.`,
		blocks: [
			{ label: "Entries to add", text: hook.entries },
			scriptBlock(hook),
		],
		confirm: { label: "Done", danger: false, running: "Writing the script…" },
		copy: hook.entries,
		cancel: "Cancel",
	}),
	"remove-by-hand": ({ hook, name, present }) => ({
		...QUIET,
		title: `Remove the ${name} status hook by hand`,
		lead: `${hook.byHand ?? ""} Take these entries out of its "hooks" yourself; Settings shows Off once they are gone.`,
		blocks: [{ label: `Entries to take out of ${hook.file}`, text: present }],
		confirm: null,
		copy: present,
		cancel: "Close",
	}),
	differs: context => differsDialog(context, "Remove takes out the app's entries as they are; Turn on then adds them again as the app writes them.", "As the app writes them", "Show the entries to remove…"),
};

/** A note for a hook built from the agent's source and never run: " Not yet checked by running <agent>.", or "". */
function notRun(hook: Pick<HookDetails, "run" | "agentName">): string {
	return hook.run ? "" : ` Not yet checked by running ${hook.agentName}.`;
}

/** The folder a plugin file is in, with its last slash, or the whole path when it has none. */
export function folderOf(file: string): string {
	return file.slice(0, file.lastIndexOf("/") + 1) || file;
}

/** The dialogs for a plugin file of the app's own, added and deleted whole (OpenCode's). */
function describePluginDialog(hook: HookDetails, reports: StatusHookView["reports"], action: HookAction): HookDialogModel {
	return PLUGIN_DIALOGS[action](dialogContext(hook, reports));
}

const PLUGIN_DIALOGS: Record<HookAction, DialogBuilder> = {
	install: ({ hook, name, states }) => ({
		...QUIET,
		title: `Turn on the ${name} status hook?`,
		lead: `This adds a plugin of the app's, so its sessions in the app show ${states}, with their notifications and sounds. ${name} loads it in every terminal; outside the app it does nothing.`,
		note: `${[`Makes ${hook.file}. Nothing else in ${folderOf(hook.file)} changes.`, hookedAgent(hook.agent)?.status.hook.caveat].filter(Boolean).join(" ")}${notRun(hook)}`,
		blocks: [{ label: hook.file, text: hook.entries }],
		confirm: { label: "Turn on", danger: false, running: "Turning on…" },
		cancel: "Cancel",
	}),
	remove: ({ hook, name, present }) => ({
		...QUIET,
		title: `Remove the ${name} status hook?`,
		lead: `Deletes ${hook.file}, the app's plugin. Your other plugins stay as they are. Sessions that need it then show only running or exited.`,
		blocks: [{ label: `Deleted: ${hook.file}`, text: present }],
		confirm: { label: "Remove", danger: true, running: "Removing…" },
		cancel: "Cancel",
	}),
	"add-by-hand": ({ hook, name }) => ({
		...QUIET,
		title: `Add the ${name} status hook by hand`,
		lead: `${hook.byHand ?? ""} Save this as ${hook.file} yourself; Settings shows On once it is there.`,
		note: notRun(hook).trim() || null,
		blocks: [{ label: "Plugin to save", text: hook.entries }],
		confirm: null,
		copy: hook.entries,
		cancel: "Close",
	}),
	"remove-by-hand": ({ hook, name, present }) => ({
		...QUIET,
		title: `Remove the ${name} status hook by hand`,
		lead: `${hook.byHand ?? ""} Delete ${hook.file} yourself; Settings shows Off once it is gone.`,
		blocks: [{ label: `In ${hook.file}`, text: present }],
		confirm: null,
		cancel: "Close",
	}),
	differs: context => differsDialog(context, "Remove deletes the file as it is; Turn on then writes it as this version of the app does.", "As the app writes it", "Show the file to delete…"),
};
