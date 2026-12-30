// A repository with enough finished branches to show a landing (issue 1538): two conflicts merged by structure, one
// refused, one branch that breaks the check with another, and one that has uncommitted changes. The web demo lists it;
// a test asks for it: `createMockEngine([landingSampleRepository])`, then `applyLandingSample(engine)`.

import type { Repository, Worktree } from "../../shared/model";
import { sampleRepositories } from "./mock";
import type { LandingControls, MockLandingConflict } from "./mock-landing";

const PATH = "/work/timber-landing";
/** A clean worktree, and one with changes that are not committed, of the usual sample. */
const [primary, , clean, changed] = sampleRepositories[0]!.worktrees as [Worktree, Worktree, Worktree, Worktree];

/** The finished branches, in the order they are chosen. */
export const landingSampleBranches = [
	"feat/github-issue-lookup", "fix/sidebar-search", "feat/linked-issue-header", "fix/explain-arena", "fix/login-behind-proxy", "feat/saved-base",
	"fix/windows-paths", "feat/compact-rows", "docs/arena-guide", "feat/arena-names", "docs/tags-guide", "fix/stale-ports",
];
const UNCOMMITTED = "fix/login-behind-proxy";

function placed(from: Worktree, branch: string): Worktree {
	const path = branch === "main" ? PATH : `${PATH}-worktrees/${branch.replaceAll("/", "-")}`;
	return { ...from, branch, path, canonicalPath: path, id: `landing-sample:${branch}` };
}

export const landingSampleRepository: Repository = {
	...sampleRepositories[0]!,
	path: PATH,
	name: "timber-mass-merge",
	worktrees: [placed(primary, "main"), ...landingSampleBranches.map(branch => placed(branch === UNCOMMITTED ? changed : clean, branch))],
};

const FIELDS = 'export const ISSUE_FIELDS = [\n\t"title",\n\t"state",\n];\n';
const WORDS = "# Words\n\n- Chop: a saved prompt.\n- Worktree: a folder with its own branch.\n";

const conflicts: MockLandingConflict[] = [
	{
		branch: "feat/linked-issue-header", with: "feat/github-issue-lookup", files: ["src/shared/issue-fields.ts"],
		texts: [{ path: "src/shared/issue-fields.ts", base: FIELDS, ours: FIELDS.replace('"state",\n', '"state",\n\t"number",\n'), theirs: FIELDS.replace('"state",\n', '"state",\n\t"link",\n') }],
	},
	{
		branch: "docs/tags-guide", with: "docs/arena-guide", files: ["docs/guide.md"],
		texts: [{ path: "docs/guide.md", base: WORDS, ours: `${WORDS}- Arena: one task, several agents.\n`, theirs: `${WORDS}- Tag: a label of your own.\n` }],
	},
	{
		branch: "feat/compact-rows", with: "feat/saved-base", files: ["src/mainview/row.css"],
		texts: [{ path: "src/mainview/row.css", base: ".row {\n\theight: 32px;\n}\n", ours: ".row {\n\theight: 28px;\n}\n", theirs: ".row {\n\theight: 24px;\n}\n" }],
	},
];

/** Sets the sample's conflicts and the branch that breaks the check on a mock that lists `landingSampleRepository`. */
export function applyLandingSample(engine: Pick<LandingControls, "setLandingConflicts" | "breakLanding">): void {
	engine.setLandingConflicts(PATH, conflicts);
	engine.breakLanding(PATH, "feat/arena-names", ["fix/explain-arena"]);
}
