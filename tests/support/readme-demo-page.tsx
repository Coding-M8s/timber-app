import type { MockSampleAgent } from "../../src/mainview/engine/mock-sample-agents";
import { createMockEngine, sampleRepositories } from "../../src/mainview/engine/mock";
import type { MockFileChange } from "../../src/mainview/engine/mock-file-changes";
import type { Repository, Worktree } from "../../src/shared/model";
import { worktreeId } from "../../src/shared/model";
import type { PullRequest, PullRequestEntry } from "../../src/shared/pull-requests";
import { mountTestApp } from "./mount-test-app";

/**
 * The app over the mock engine with the sample of the README's demo, which
 * scripts/record-readme-demo.ts records: two small repositories with agents
 * at work, a teammate's branch with a review, a workflow, issues, and the
 * changes the demo's own agent makes. What the recording acts out as it goes
 * is on the window, as `readmeDemo`.
 */

const SHOP = "/work/acme-shop";
const API = "/work/acme-api";
const NEW_BRANCH = "fix-login-bug";
const NEW_WORKTREE = `${SHOP}-worktrees/${NEW_BRANCH}`;

/** The commit's subject, which the pull request's form starts with. */
const PULL_REQUEST_TITLE = "Return to the same page after login";

const REVIEW_BRANCH = "gift-cards";
const REVIEW_WORKTREE = `${SHOP}-worktrees/${REVIEW_BRANCH}`;

/** The review the review workflow's agent writes. */
const REVIEW = {
	version: 1,
	verdict: { state: "changes", text: "Good work, with one thing to fix: a gift card can be spent twice at the same moment." },
	score: { value: 82, deductions: [{ points: 14, reason: "A card can be spent twice.", finding: "spent-twice" }, { points: 4, reason: "No test for an empty card.", finding: "empty-card" }] },
	target: {
		branch: REVIEW_BRANCH, commit: "1f3c9a0b2d4e6f8a1b3c5d7e9f0a2b4c6d8e0f1a", base: "origin/main", mergeBase: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
		diff: { files: 6, additions: 184, deletions: 12 }, pullRequest: { number: 298, url: "https://github.com/example/acme-shop/pull/298" },
	},
	reviewers: [{ agent: "claude" }],
	ranBy: "octo-sam",
	findings: [
		{ slug: "spent-twice", label: "A gift card can be spent twice", severity: "blocking", path: "src/gift-cards/redeem.ts", line: 18, problem: "Two orders at once both read the old balance.", fix: "Lower the balance in one database update." },
		{ slug: "empty-card", label: "No test for an empty card", severity: "issue", path: "tests/gift-cards.test.ts", line: 9, problem: "Nothing checks a card with no money left.", fix: "Add a test that expects a clear message." },
	],
	verification: [{ step: "Run the tests", command: "bun test", result: "31 pass, 0 fail", state: "passed" }],
};

const template = sampleRepositories[0]!;

function worktree(root: string, branch: string, over: Partial<Worktree> = {}): Worktree {
	const primary = branch === "main";
	const path = primary ? root : `${root}-worktrees/${branch}`;
	return {
		...template.worktrees[0]!,
		id: worktreeId(`${root}/.git`, { path, canonicalPath: path }),
		path, canonicalPath: path, branch, primary,
		changes: { kind: "known", modified: [], untracked: [] },
		base: primary ? { kind: "unassigned" } : { kind: "assigned", ref: "refs/remotes/origin/main" },
		sync: { kind: "tracking", upstream: `origin/${branch}`, remote: "origin", upstreamRef: `refs/heads/${branch}`, ahead: 0, behind: 0 },
		baseCounts: null,
		...over,
	};
}

const repository = (path: string, worktrees: Worktree[]): Repository => ({ ...template, path, name: path.slice("/work/".length), worktrees });

const repositories = [
	repository(SHOP, [
		worktree(SHOP, "main"),
		worktree(SHOP, "dark-mode", { changes: { kind: "known", modified: ["src/theme.ts", "src/header.tsx"], untracked: ["src/dark.css"] }, baseCounts: { kind: "counted", ahead: 2, behind: 0 } }),
		worktree(SHOP, "faster-search", { baseCounts: { kind: "counted", ahead: 3, behind: 0 } }),
	]),
	repository(API, [
		worktree(API, "main"),
		worktree(API, "rate-limits", { baseCounts: { kind: "counted", ahead: 1, behind: 0 } }),
	]),
];

const base64 = (text: string) => btoa(text);

const sampleAgents: MockSampleAgent[] = [
	{ repository: SHOP, worktree: `${SHOP}-worktrees/dark-mode`, agent: "Claude Code", name: "Dark mode", report: `state=working:msg=${base64("Editing the header")}` },
	{ repository: API, worktree: `${API}-worktrees/rate-limits`, agent: "Codex", name: "Rate limits", report: `state=working:msg=${base64("Running the tests")}` },
];

const changed = (kind: "modified" | "untracked", path: string, patch: string[]): MockFileChange => ({
	change: { area: kind === "modified" ? "unstaged" : "untracked", kind, path, previousPath: null, added: null, removed: null, version: "" },
	patch: [`diff --git a/${path} b/${path}`, ...patch, ""].join("\n"),
});

const CHANGES: MockFileChange[] = [
	changed("modified", "src/auth/login.ts", [
		"index 3b18e51..a9c5f02 100644", "--- a/src/auth/login.ts", "+++ b/src/auth/login.ts",
		"@@ -1,14 +1,17 @@",
		' import { createSession } from "./session";',
		'+import { safeReturnPath } from "./return-path";',
		" ",
		" export async function login(request: Request) {",
		" \tconst form = await request.formData();",
		" \tconst user = await checkPassword(form);",
		"-\tif (!user) return redirect(\"/login\");",
		"+\tconst next = safeReturnPath(request.url);",
		"+\tif (!user) return redirect(`/login?next=${next}`);",
		" ",
		" \tconst session = await createSession(user);",
		"-\treturn redirect(\"/\", {",
		"+\treturn redirect(next, {",
		" \t\theaders: { \"Set-Cookie\": session.cookie },",
		" \t});",
		" }",
	]),
	changed("untracked", "src/auth/return-path.ts", [
		"new file mode 100644", "index 0000000..5fe505c", "--- /dev/null", "+++ b/src/auth/return-path.ts",
		"@@ -0,0 +1,5 @@",
		"+/** Where to go after login: a page of this site, or home. */",
		"+export function safeReturnPath(url: string): string {",
		"+\tconst next = new URL(url).searchParams.get(\"next\") ?? \"/\";",
		"+\treturn next.startsWith(\"/\") && !next.startsWith(\"//\") ? next : \"/\";",
		"+}",
	]),
	changed("untracked", "tests/login.test.ts", [
		"new file mode 100644", "index 0000000..8c1d2e3", "--- /dev/null", "+++ b/tests/login.test.ts",
		"@@ -0,0 +1,4 @@",
		"+test(\"goes back to the page that asked for login\", async () => {",
		"+\tconst answer = await login(form(\"/login?next=/cart\"));",
		"+\texpect(answer.headers.get(\"location\")).toBe(\"/cart\");",
		"+});",
	]),
];

const pull = (number: number, title: string, passing: boolean, over: Partial<PullRequest> = {}): PullRequest => ({
	number, title, url: `https://github.com/example/acme-shop/pull/${number}`, state: "open", baseBranch: "main",
	checks: {
		summary: passing ? "passing" : "pending", passing: passing ? 3 : 0, failing: 0, pending: passing ? 0 : 3,
		runs: ["test", "lint", "typecheck"].map(name => ({ name, status: passing ? "passing" as const : "pending" as const, url: null })),
	},
	review: "none", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: true, headCommit: number.toString(16).padStart(40, "a"),
	...over,
});

const engine = createMockEngine(repositories, undefined, {
	sampleAgents, commandMilliseconds: 300,
	// A teammate's branch, on the remote only, for the review scene.
	spareBranches: { [SHOP]: [{ selector: `origin/${REVIEW_BRANCH}`, kind: "remote" }, { selector: "origin/order-emails", kind: "remote" }] },
});

// The mock gives every new worktree a change to README.md. These tasks share no file.
engine.readFileOverlaps = async () => ({ ok: true, overlaps: [], unread: [] });
engine.setWorkflows(SHOP, { ok: true, workflows: [
	{ name: "review", description: "Read the diff, run the tests, write a review", agent: { kind: "command", command: "claude", args: ["Review this branch: read the diff, run the tests, then write a Timber review."] } },
	{ name: "design", description: "Make a mock before any code", agent: { kind: "command", command: "claude", args: ["Design a mock first."] } },
] });

const issue = (key: string, title: string, status: "open" | "in-progress" | "closed", assignee: string | null, labels: string[]) => ({
	tracker: "github" as const, key, url: `https://github.com/example/acme-shop/issues/${key}`, title,
	status: { name: status === "closed" ? "Closed" : "Open", category: status }, assignee, labels,
	worktree: null, pullRequests: [], assignedToMe: assignee === "octo-sam", blockedBy: [], blocked: false, projectStatus: null, milestone: null, generatedBranch: null,
});
engine.setIssueList({ ok: true, outcome: "found", truncated: false, sprint: { name: "Winter release", source: "github-milestone" }, issues: [
	issue("281", "Checkout is slow on phones", "open", "maya", ["bug"]),
	issue("284", "Send a receipt by email", "open", null, ["feature"]),
	issue("286", "Remember the cart between visits", "open", null, ["feature"]),
	issue("289", "Show delivery dates on the product page", "open", "octo-sam", ["feature"]),
	issue("290", "Prices round the wrong way in yen", "open", null, ["bug"]),
] });

function showPulls(created: PullRequest | null): void {
	const entry = (branch: string, pullRequest: PullRequest | null): PullRequestEntry => {
		const path = `${SHOP}-worktrees/${branch}`;
		return pullRequest === null ? { path, branch, outcome: "none" } : { path, branch, outcome: "found", pullRequest };
	};
	const worktrees = [
		{ path: SHOP, branch: "main", outcome: "none" } as PullRequestEntry,
		entry("dark-mode", null),
		entry("faster-search", pull(296, "Search as you type", true, { review: "approved" })),
		entry(NEW_BRANCH, created),
		entry(REVIEW_BRANCH, pull(298, "Sell gift cards", true, { review: "review-required", viewerIsAuthor: false })),
	];
	engine.setPullRequests(SHOP, { ok: true, host: "github", worktrees });
}
showPulls(null);
await engine.savePreferences({
	changesGraph: false, changesBranches: false, changesStashes: false, changesRemotes: false, changesRepository: false, changesReview: false,
	showLanding: false, showOrchestration: true, multiplexers: [], terminal: { ...(await engine.loadPreferences()).terminal, fontSize: 13 },
});

engine.setUsage("codex", { state: "read", windows: [{ label: "5-hour", percentUsed: 27, resetsAt: null, model: null }] });

async function change(which: (path: string) => boolean, over: Partial<Worktree>): Promise<void> {
	const now = await engine.listRepositories();
	engine.setRepositories(now.map(listed => ({ ...listed, worktrees: listed.worktrees.map(found => which(found.path) ? { ...found, ...over } : found) })));
	engine.announceChange(SHOP);
}

const sessionOf = async (branch: string, name: string) => (await engine.listTerminals()).find(session => session.path.endsWith(`/${branch}`) && session.name === name);

Object.assign(window, {
	readmeDemo: {
		/** Print into an agent's terminal, in place of the mock's note about itself. */
		async print(branch: string, name: string, text: string) {
			const session = await sessionOf(branch, name);
			if (session) engine.printInto(session.id, text);
		},
		/** An agent reports what it is at. */
		async report(branch: string, name: string, state: "working" | "done", message: string) {
			const session = await sessionOf(branch, name);
			if (session) engine.agentStatus(session.id, `state=${state}:msg=${base64(message)}`);
		},
		/** The review workflow's agent has written its review. */
		async review() {
			engine.publishReviewRound(REVIEW_WORKTREE, REVIEW);
			engine.markNewReview(SHOP, REVIEW_BRANCH, 1, "octo-sam");
		},
		/** The setup terminal has done its work. */
		async closeSetup(branch: string) {
			const session = await sessionOf(branch, "Setup");
			if (session) await engine.closeTerminal(session.id);
		},
		/** The agent's edits land in its worktree. */
		edit() {
			engine.setChanges(NEW_WORKTREE, { modified: ["src/auth/login.ts"], untracked: ["src/auth/return-path.ts", "tests/login.test.ts"] });
			engine.setFileChanges(NEW_WORKTREE, CHANGES);
			engine.announceChange(SHOP);
		},
		/** The commit took every change. */
		committed() {
			engine.setHeadSubject(NEW_WORKTREE, PULL_REQUEST_TITLE);
			engine.setChanges(NEW_WORKTREE, { modified: [], untracked: [] });
			engine.announceChange(SHOP);
		},
		/** Opening the pull request published the branch. */
		async published() {
			const sync: Worktree["sync"] = { kind: "tracking", upstream: `origin/${NEW_BRANCH}`, remote: "origin", upstreamRef: `refs/heads/${NEW_BRANCH}`, ahead: 0, behind: 0 };
			await change(path => path === NEW_WORKTREE, { sync, baseCounts: { kind: "counted", ahead: 1, behind: 0 } });
		},
		/** The attempts were made by Timber, which saved a base for each. */
		attempts: () => change(path => path.includes("/arena-"), { base: { kind: "assigned", ref: "refs/remotes/origin/main" } }),
		/** Give every terminal one size, so a board's tiles draw their text alike. For when no terminal is open: an open one takes its pane's size. */
		async fit() {
			for (const session of await engine.listTerminals()) engine.resizeTerminal(session.id, 72, 20);
		},
		/** The pull request the demo opened (300 is the number the mock engine gives it), with its checks running or passed. */
		pullRequest(passing: boolean) {
			showPulls(pull(300, PULL_REQUEST_TITLE, passing));
			engine.announcePullRequestsChange(SHOP);
		},
	},
});
await mountTestApp(engine);
