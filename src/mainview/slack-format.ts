import type { ListedBot } from "../shared/bots";
import type { BotSlack, SlackActivity, SlackConnectStartResult, SlackPerson, SlackState } from "../shared/slack";

/**
 * Words of a bot's Slack line in the Bots view, Connect Slack, the Callers
 * picker, and a Slack bot's log (issue 672; see docs/design.md, "Bots").
 * Pure, so they can be tested without a window. Nothing here ever holds a
 * token or a message's text.
 */

/** What a bot row says for a bot with a `slack` block when the Timber found reads none. */
export const SLACK_NEEDS_MAIN = "Slack needs a Timber built from its main branch";

/** Timber 0.4.0's error for a bot file with a `slack` block (its src/bots/file.ts): it knows no such key. */
const OLD_TIMBER_SLACK_KEY = /^Unknown key "slack" in the settings\./u;

/** The action button a Slack line offers. */
export type SlackLineAction = "connect" | "reconnect";

export interface SlackLine {
	text: string;
	/** For `lost`, Slack's reason, shown after the state; otherwise null. */
	reason: string | null;
	/** The class the line is colored by. */
	tone: SlackState["state"] | "reading" | "unsupported";
	action: SlackLineAction | null;
	/** Whether the row's menu offers Disconnect Slack. */
	canDisconnect: boolean;
	/** Whether the row's menu offers Callers: only on the machine that holds the bot's tokens, and never for an answer bot, which answers its owner alone. */
	canPickCallers: boolean;
}

const plain = (text: string, tone: SlackLine["tone"]): SlackLine => ({ text, reason: null, tone, action: null, canDisconnect: false, canPickCallers: false });

/**
 * A bot row's Slack line, or null for a bot without a `slack` block. With a
 * Timber that reads no `slack` blocks (`slack` false), the line says so for
 * a file that Timber refused for its `slack` key, and offers nothing. A
 * state not read yet reads as such, with nothing offered.
 */
export function slackLine(bot: Pick<ListedBot, "settings" | "error">, listSupportsSlack: boolean, state: SlackState | null): SlackLine | null {
	if (!listSupportsSlack) return bot.settings === null && OLD_TIMBER_SLACK_KEY.test(bot.error ?? "") ? plain(SLACK_NEEDS_MAIN, "unsupported") : null;
	const slack = bot.settings?.slack ?? null;
	if (slack === null) return null;
	if (state === null) return plain("Slack: reading", "reading");
	// Only an issue bot has callers.
	const canPickCallers = slack.mode === "issue";
	switch (state.state) {
		case "not-connected":
			// A file that names an app held here without tokens: a second Disconnect forgets it, so Connect makes a new one.
			return { ...plain("Slack: not connected", "not-connected"), action: "connect", canDisconnect: slack.app !== null };
		case "connecting":
			// The app was made and waits for its tokens: Connect Slack goes on from installing it, never makes a second app.
			return { ...plain("Slack: connecting…", "connecting"), action: "connect", canDisconnect: true };
		case "connected":
			return { ...plain("Slack: connected", "connected"), canDisconnect: true, canPickCallers };
		case "owned-elsewhere":
			return plain(`Slack: owned by ${state.ownerName ?? slack.owner ?? "another person"}`, "owned-elsewhere");
		case "lost":
			return { text: "Slack: connection lost:", reason: state.reason ?? "no reason given", tone: "lost", action: "reconnect", canDisconnect: true, canPickCallers };
	}
}

export const SLACK_ACTION_WORDS: Readonly<Record<SlackLineAction, string>> = { connect: "Connect Slack", reconnect: "Reconnect" };

/** A bot's Slack line as one sentence, for a screen reader and tests. */
export const slackLineText = (line: SlackLine) => line.reason === null ? line.text : `${line.text} ${line.reason}`;

/** The bots of a list whose Slack state is read: valid, with a `slack` block. */
export function slackBotsOf(bots: readonly ListedBot[]): { name: string; slack: BotSlack }[] {
	return bots.flatMap(bot => bot.settings?.slack == null ? [] : [{ name: bot.name, slack: bot.settings.slack }]);
}

// ---------------------------------------------------------------------------
// A Slack bot's log

/** A line of a bot's log for what it did in Slack. Never a message's text. */
export function describeSlackActivity(activity: SlackActivity): string {
	switch (activity.kind) {
		case "called": return `Called by ${activity.who}`;
		case "refused": return `Refused ${activity.who}`;
		case "replied": return "Replied";
		case "reply-failed": return `Reply failed: ${activity.reason}`;
	}
}

// ---------------------------------------------------------------------------
// Connect Slack

/** Where a person makes App Configuration Tokens: under "Your App Configuration Tokens" on Slack's apps page. */
export const SLACK_APPS_URL = "https://api.slack.com/apps";

/** The pages of a bot's Slack app where its two tokens are made. */
export const slackInstallUrl = (settingsUrl: string) => `${settingsUrl}/install-on-team`;
export const slackBasicInfoUrl = (settingsUrl: string) => `${settingsUrl}/general`;

/** The step Connect Slack shows, with the app once Slack made it. */
export type SlackConnectShown =
	| { step: "starting" | "needs-config" }
	| { step: "created"; app: string; settingsUrl: string; /** Whether its settings page opened now, for an app just made. */ opened: boolean };

/** What the dialog does with a start's answer: the step to show (null to stay), Slack's reason or null, and the page to open or null. */
export interface SlackStartShown {
	step: SlackConnectShown | null;
	failure: string | null;
	open: string | null;
}

/**
 * What Connect Slack shows after a start. `opening` opens the app's
 * settings page (not for a bot whose app waits for its tokens); `first`
 * says it is the start made as the dialog opened, whose failure offers the
 * configuration tokens to start over, where a later failure keeps its step.
 */
export function slackStartShown(result: SlackConnectStartResult, opening: boolean, first: boolean): SlackStartShown {
	switch (result.outcome) {
		case "failed": return { step: first ? { step: "needs-config" } : null, failure: result.message, open: null };
		case "needs-config": return { step: { step: "needs-config" }, failure: null, open: null };
		case "created": return { step: { step: "created", app: result.app, settingsUrl: result.settingsUrl, opened: opening }, failure: null, open: opening ? result.settingsUrl : null };
	}
}

export const SLACK_CONNECT_WORDS = {
	title: (bot: string) => `Connect ${bot} to Slack`,
	starting: "Asking Slack for the bot's app.",
	configIntro: "No App Configuration Token is saved for your workspace. On Slack's apps page, under Your App Configuration Tokens, generate a token for the workspace, then paste both of its tokens here. They stay on this machine.",
	configAccess: "Access token",
	configRefresh: "Refresh token",
	openApps: "Open Slack's apps page",
	createApp: "Make the app",
	createdIntro: (app: string) => `The app ${app} is made, and its settings page opened. Install it to the workspace there, then make its two tokens.`,
	resumeIntro: (app: string) => `The app ${app} waits for its tokens. Install it to the workspace on its settings page, then make its two tokens.`,
	// A watch bot only posts, so its app has one token.
	createdWatchIntro: (app: string) => `The app ${app} is made, and its settings page opened. Install it to the workspace there, then paste its token.`,
	resumeWatchIntro: (app: string) => `The app ${app} waits for its token. Install it to the workspace on its settings page, then paste its token.`,
	openSettings: "Open the app's settings",
	botToken: "Bot User OAuth Token",
	botTokenWhere: "Starts with xoxb-. On the app's Install App page, after installing it to the workspace.",
	openInstall: "Open Install App",
	appToken: "App-level token",
	appTokenWhere: "Starts with xapp-. On the app's Basic Information page, under App-Level Tokens: generate one with the connections:write scope.",
	openBasicInfo: "Open Basic Information",
	finish: "Connect",
	invite: "Invite the bot to each channel it posts to, such as with /invite in the channel.",
	commit: (bot: string) => `${bot} is connected. Its file now names the app and you as its owner: commit it, so teammates see who owns it.`,
} as const;

/** Why a step's form cannot be sent yet, or null. Whether Slack takes the tokens is Slack's to say. `one` for a step with one token. */
export function slackTokensProblem(first: string, second: string, one = false): string | null {
	if (one) return first.trim() === "" ? "Paste the token." : null;
	return first.trim() === "" || second.trim() === "" ? "Paste both tokens." : null;
}

// ---------------------------------------------------------------------------
// Callers

export const SLACK_CALLERS_WORDS = {
	title: (bot: string) => `Callers of ${bot}`,
	intro: (bot: string) => `People you add may call ${bot} in Slack, and what they write becomes an issue for its agent, which you start. Their member IDs are written into the bot's file: commit it to share them.`,
	filter: "Find people",
	reading: "Reading the workspace's people.",
	none: "Nobody in the workspace matches.",
	cut: "The workspace has more people than were read. Add others by their member ID in Edit.",
	listed: "Listed",
	submit: "Add callers",
	bots: "Other apps are added by their bot ID in Edit.",
} as const;

/** The people a filter finds by name, real name, or member ID, case ignored. */
export function filterSlackPeople(people: readonly SlackPerson[], filter: string): SlackPerson[] {
	const needle = filter.trim().toLocaleLowerCase();
	if (needle === "") return [...people];
	return people.filter(person => [person.name, person.realName ?? "", person.id].some(part => part.toLocaleLowerCase().includes(needle)));
}
