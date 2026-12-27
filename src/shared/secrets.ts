/**
 * Hiding what looks like a secret in text someone else wrote, before it is
 * shown to a phone (./bot-overview.ts) or sent to an agent
 * (./check-return.ts). Pure.
 */

/**
 * The shapes of a secret that Timber, Slack, or a tracker may quote in an
 * error, each with what is kept of it. A token that stands alone is hidden at
 * any length, as a cut may have left only its start. One with something right
 * before it (a percent code, a color code, a name) is hidden when enough
 * follows its prefix to make it no word. No shape repeats a repetition, so a
 * long text costs no more than its length.
 */
const SECRETS: readonly (readonly [RegExp, string])[] = [
	// A private key block (issue 1246), then one whose start or end was cut off. First, as a shape below would eat the line it starts with.
	[/-----BEGIN [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----|$)/gu, "[hidden]"],
	[/^[\s\S]*?-----END [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----/u, "[hidden]"],
	// Slack's tokens: bot, user, app, refresh, and configuration ones.
	[/x(?:ox[a-z](?:\.xox[a-z])?-|wfp-|app-\d)[\w.%-]{16,}/giu, "[hidden]"],
	[/\bx(?:ox[a-z](?:\.xox[a-z])?|app|wfp)-[\w.%-]+/giu, "[hidden]"],
	// A socket address: its query holds the ticket that opens it.
	[/\bwss?:\/\/\S+/giu, "[hidden]"],
	[/\b(?:gh[a-z]_|github_pat_|lin_api_|lin_oauth_|ATATT|ATCTT)[\w=.-]+/gu, "[hidden]"],
	[/(?:github_pat_|ATATT|ATCTT)[\w=.-]{16,}/gu, "[hidden]"],
	// Sixteen letters and digits in a row, which "laughs_and_..." and "berlin_api_..." do not have.
	[/(?:gh[oprsu]_(?:\d+_)?|lin_api_|lin_oauth_)[A-Za-z\d]{16}[\w=.-]*/gu, "[hidden]"],
	// The keys of model providers, and the access key ids of AWS. Not after a letter ("task-..."), unless it ends a percent code, a color code, or a line break written out.
	[/(^|[^A-Za-z]|%[\dA-Fa-f]{2}|\[[\d;]{0,9}m|\\[nrt])(?:sk-[\w-]{16,}|(?:AKIA|ASIA)[A-Z\d]{16})/gu, "$1[hidden]"],
	// A Slack address that posts to a channel for whoever holds it, also percent-encoded or without its scheme.
	[/(?:https?(?::|%3A)(?:\/|%2F){2})?hooks\.slack(?:-gov)?\.com(?:\/|%2F)\S+/giu, "[hidden]"],
	[/\b(Authorization["']?\s*[=:]\s*["']?\w+)\s+[^\s"']+/giu, "$1 [hidden]"],
	[/\b(Bearer|Basic)\s+[\w.~+/=-]+/giu, "$1 [hidden]"],
	// A value named as one, such as SLACK_BOT_TOKEN=, "client_secret":, or ?ticket=.
	[/([\w-]{0,60}(?:token|ticket|secret|password|key))(["']?\s*[=:]\s*["']?)[^\s"'&,;]{8,}/giu, "$1$2[hidden]"],
	// What a bot was approved as: the line that says it takes an issue names both.
	[/(--(?:workflow-)?digest=)[^\s"']+/gu, "$1[hidden]"],
	// A signed token of three parts, and the tokens of npm, Google, Stripe, and GitLab, each only in its full length, so `npm_config_cache` stays.
	[/\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/gu, "[hidden]"],
	[/\b(?:npm_[A-Za-z\d]{30,}|AIza[\w-]{30,}|[sr]k_live_[A-Za-z\d]{16,}|glpat-[\w-]{20,})/gu, "[hidden]"],
];

const ADDRESS = /([a-z][a-z\d+.-]{0,30}:\/\/)(\S+)/giu;

/**
 * What follows an address's scheme, with its name and password hidden: all up
 * to the last `@`, as a password may hold one. An address cut where its
 * password may still go on is hidden up to the cut. A port and a path, or a
 * path after the `@`, show that it does not.
 */
function withoutLogin(rest: string): string {
	const at = rest.lastIndexOf("@");
	const cut = rest.lastIndexOf("…");
	const open = cut > at && (at > 0 ? !rest.slice(at, cut).includes("/") : /^[^/:]*:(?!\d{1,5}\/)/u.test(rest.slice(0, cut)));
	if (open) return `[hidden]${rest.slice(cut)}`;
	return at > 0 ? `[hidden]${rest.slice(at)}` : rest;
}

/** A text with every known shape of a secret hidden. Never cut here, so a caller that cuts does it after. */
export function hideSecrets(text: string): string {
	return SECRETS.reduce((now, [shape, kept]) => now.replace(shape, kept), text)
		.replace(ADDRESS, (_address, scheme: string, rest: string) => `${scheme}${withoutLogin(rest)}`);
}
