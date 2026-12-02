import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RunSetupDialogView, type RunSetupDialogViewProps } from "../src/mainview/components/RunSetupDialog";
import { RUN_SETUP_NOTE } from "../src/mainview/setup-format";
import type { Worktree } from "../src/shared/model";

const PATH = "/work/timber-worktrees/feat-x";
const worktree: Worktree = {
	id: "id:feat", path: PATH, canonicalPath: PATH, branch: "feat/x", head: null, primary: false, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
};
const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("'", "&#x27;");

function render(change: Partial<RunSetupDialogViewProps> = {}) {
	return renderToStaticMarkup(
		<RunSetupDialogView
			worktree={worktree}
			path={PATH}
			submission={{ running: false, failure: null }}
			onSubmit={() => {}}
			onClose={() => {}}
			{...change}
		/>,
	);
}

describe("Run setup (issue 527)", () => {
	test("says what it does and shows the command before it runs", () => {
		const markup = render();
		expect(markup).toContain("Run setup in feat/x");
		expect(markup).toContain(escaped(RUN_SETUP_NOTE));
		expect(markup).toContain(`<pre class="dialog-command" aria-label="Command that will run">timber open --setup --no-editor --no-agent -- ${PATH}</pre>`);
		expect(markup).not.toContain('name="workflow"');
		expect(markup).not.toContain("--workflow");
	});

	test("a missing folder, or a worktree that left the list, cannot run", () => {
		expect(render({ worktree: { ...worktree, pathExists: false } })).toContain("The worktree&#x27;s folder is missing, so there is nothing to set up.");
		expect(render({ worktree: { ...worktree, pathExists: false } })).toMatch(/<button type="submit"[^>]*disabled/);
		const removing = render({ removing: true });
		expect(removing).toContain("Timber is removing this worktree.");
		expect(removing).toMatch(/<button type="submit"[^>]*disabled/);
		const gone = render({ worktree: null });
		expect(gone).toContain(`${PATH} is no longer in the list`);
		expect(gone).toMatch(/<button type="submit"[^>]*disabled/);
	});
});
