import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

/*
 * The rule of issues 555 and 556, for every agent: the main process never
 * reads an agent's credentials. An agent's own client is asked instead
 * (src/bun/agent-usage.ts), and for Cursor, whose client prints no usage
 * without its interactive screen, Cursor is asked with a key the person
 * pastes in Settings, never with anything of Cursor's own
 * (src/shared/cursor-usage.ts). OpenCode's client prints no plan limits
 * either, so OpenCode Go is asked with a key the person pastes, never with
 * OpenCode's own sign-in (src/shared/opencode-usage.ts, issue 1062).
 * Antigravity CLI is asked with its own
 * `agy usage --json` (issue 740), never with its token file or Google's
 * backend, which an older third-party client read and called directly.
 * The names below are kept here and in the
 * docs only, so this test can look for them in src, which holds the main
 * process and the code it shares.
 */
const FORBIDDEN: readonly { what: string; pattern: RegExp }[] = [
	{ what: "Claude Code's credentials file", pattern: /\.credentials\.json/i },
	{ what: "Claude Code's Keychain item", pattern: /Claude Code-credentials/i },
	{ what: "reading a Keychain password", pattern: /find-generic-password/i },
	{ what: "Codex's or OpenCode's credentials file", pattern: /\bauth\.json\b/i },
	{ what: "Anthropic's OAuth usage endpoint", pattern: /api\/oauth\/usage/i },
	{ what: "Anthropic's API host", pattern: /api\.anthropic\.com/i },
	{ what: "ChatGPT's backend API", pattern: /chatgpt\.com\/backend-api/i },
	{ what: "Codex's usage endpoint", pattern: /\bwham\/usage\b/i },
	{ what: "Cursor's usage endpoint", pattern: /cursor\.com\/api\/(usage|auth)/i },
	{ what: "the Cursor editor's state database", pattern: /state\.vscdb/i },
	{ what: "the Cursor editor's stored sign-in", pattern: /cursorAuth\//i },
	{ what: "Cursor's session cookie", pattern: /WorkosCursorSessionToken/i },
	{ what: "an OAuth access token", pattern: /\baccessToken\b|\baccess_token\b|\boauthToken\b/ },
	{ what: "Antigravity CLI's token file", pattern: /acp_token\.json/i },
	{ what: "Gemini CLI's OAuth credentials file", pattern: /oauth_creds\.json/i },
	{ what: "Google's Code Assist backend", pattern: /cloudcode-pa\.googleapis\.com/i },
	{ what: "Google's quota summary method", pattern: /retrieveUserQuotaSummary/i },
	{ what: "Google's model quota method", pattern: /fetchAvailableModels/i },
];

/*
 * The one exception: exchanging the key the person pasted answers a token
 * in a field of that name, which src/shared/cursor-usage.ts reads, once,
 * and sends only back to Cursor. Nowhere else may name it.
 */
const CURSOR_READER = join("src", "shared", "cursor-usage.ts");
const ALLOWED: readonly { file: string; what: string; count: number }[] = [
	{ file: CURSOR_READER, what: "an OAuth access token", count: 1 },
];

function filesUnder(folder: string): string[] {
	return readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
		const path = join(folder, entry.name);
		if (entry.isDirectory()) return filesUnder(path);
		return /\.(ts|tsx|js|mjs|cjs|json)$/.test(entry.name) ? [path] : [];
	});
}

test("no source file reads an agent's credentials or names a private usage endpoint", () => {
	const root = join(import.meta.dir, "..");
	const files = filesUnder(join(root, "src"));
	expect(files.length).toBeGreaterThan(0);
	const found = files.flatMap(file => {
		const text = readFileSync(file, "utf8");
		const name = relative(root, file);
		return FORBIDDEN.filter(({ what, pattern }) => {
			const allowed = ALLOWED.find(entry => entry.file === name && entry.what === what);
			const times = text.match(new RegExp(pattern.source, `${pattern.flags}g`))?.length ?? 0;
			return allowed === undefined ? times > 0 : times !== allowed.count;
		}).map(({ what }) => `${name}: ${what}`);
	});
	expect(found).toEqual([]);
});

test("only the Cursor reader names Cursor's host, so the key and its token go nowhere else", () => {
	const root = join(import.meta.dir, "..");
	const naming = filesUnder(join(root, "src")).filter(file => /cursor\.sh/i.test(readFileSync(file, "utf8"))).map(file => relative(root, file));
	expect(naming).toEqual([CURSOR_READER]);
});

test("only the OpenCode reader names OpenCode Go's usage endpoint, so its key goes nowhere else", () => {
	const root = join(import.meta.dir, "..");
	const naming = filesUnder(join(root, "src")).filter(file => /opencode\.ai\/inference/i.test(readFileSync(file, "utf8"))).map(file => relative(root, file));
	expect(naming).toEqual([join("src", "shared", "opencode-usage.ts")]);
});

test("each pattern finds what it is for", () => {
	const samples = ["~/.claude/.credentials.json", "security find-generic-password -s 'Claude Code-credentials'", "~/.codex/auth.json", "https://api.anthropic.com/api/oauth/usage", "https://chatgpt.com/backend-api/wham/usage", "https://cursor.com/api/usage", "~/.config/Cursor/User/globalStorage/state.vscdb", "SELECT value FROM ItemTable WHERE key = 'cursorAuth/accessToken'", "Cookie: WorkosCursorSessionToken=", "const accessToken = token", "~/.gemini/antigravity-cli/acp_token.json", "~/.gemini/oauth_creds.json", "https://cloudcode-pa.googleapis.com/v1internal", "v1internal:retrieveUserQuotaSummary", "v1internal:fetchAvailableModels"];
	for (const { what, pattern } of FORBIDDEN) expect(samples.some(sample => pattern.test(sample)), what).toBe(true);
});
