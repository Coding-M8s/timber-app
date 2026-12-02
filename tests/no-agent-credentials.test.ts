import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

/*
 * The rule of issue 555, for every agent: the main process never reads an
 * agent's credentials and never calls a vendor's private usage endpoint
 * itself. An agent's own client is asked instead (src/bun/agent-usage.ts).
 * The names below are kept here and in the docs only, so this test can look
 * for them in src, which holds the main process and the code it shares.
 */
const FORBIDDEN: readonly { what: string; pattern: RegExp }[] = [
	{ what: "Claude Code's credentials file", pattern: /\.credentials\.json/i },
	{ what: "Claude Code's Keychain item", pattern: /Claude Code-credentials/i },
	{ what: "reading a Keychain password", pattern: /find-generic-password/i },
	{ what: "Codex's credentials file", pattern: /\bauth\.json\b/i },
	{ what: "Anthropic's OAuth usage endpoint", pattern: /api\/oauth\/usage/i },
	{ what: "Anthropic's API host", pattern: /api\.anthropic\.com/i },
	{ what: "ChatGPT's backend API", pattern: /chatgpt\.com\/backend-api/i },
	{ what: "Codex's usage endpoint", pattern: /\bwham\/usage\b/i },
	{ what: "Cursor's usage endpoint", pattern: /cursor\.com\/api\/(usage|auth)/i },
	{ what: "an OAuth access token", pattern: /\baccessToken\b|\baccess_token\b|\boauthToken\b/ },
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
		return FORBIDDEN.filter(({ pattern }) => pattern.test(text)).map(({ what }) => `${relative(root, file)}: ${what}`);
	});
	expect(found).toEqual([]);
});

test("each pattern finds what it is for", () => {
	const samples = ["~/.claude/.credentials.json", "security find-generic-password -s 'Claude Code-credentials'", "~/.codex/auth.json", "https://api.anthropic.com/api/oauth/usage", "https://chatgpt.com/backend-api/wham/usage", "https://cursor.com/api/usage", "const accessToken = token"];
	for (const { what, pattern } of FORBIDDEN) expect(samples.some(sample => pattern.test(sample)), what).toBe(true);
});
