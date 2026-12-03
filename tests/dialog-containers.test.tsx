import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import type { DialogRequest } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";

// The dialogs below are drawn by the whole app, from the store, as they first
// open. Their views are tested on their own elsewhere; this checks that each
// dialog reads what it shows from the store and draws it.

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

const REPOSITORY = sampleRepositories[0]!;
const MAIN = REPOSITORY.worktrees.find(worktree => worktree.primary)!;
const title = (text: string) => new RegExp(`<h2 id="[^"]*" class="dialog-title">${text}</h2>`);
const command = (text: string) => `<pre class="dialog-command" aria-label="Command that will run">${text}</pre>`;

async function drawn(request: DialogRequest) {
	const store = createAppStore(createMockEngine(structuredClone(sampleRepositories), sampleTimberStatuses.ready), () => () => {});
	store.start();
	await settle();
	store.openDialog(request);
	return renderToStaticMarkup(<App store={store} />);
}

describe("dialogs drawn from the store", () => {
	test("Pull on a listed worktree shows its command and the box to stop asking", async () => {
		const markup = await drawn({ kind: "sync-action", action: "pull", repository: REPOSITORY.path, worktree: MAIN.id });
		expect(markup).toMatch(title(`Pull ${MAIN.branch}`));
		expect(markup).toContain(`Don&#x27;t ask before pulling in ${REPOSITORY.name}`);
		expect(markup).toContain(command("git fetch origin"));
	});

	test("Pull on a worktree that was never listed draws no dialog", async () => {
		const markup = await drawn({ kind: "sync-action", action: "pull", repository: REPOSITORY.path, worktree: "id:never-listed" });
		expect(markup).not.toContain('class="dialog-title"');
	});

	test("Compare of an arena shows its command while it reads the attempts", async () => {
		const markup = await drawn({ kind: "arena-compare", repository: REPOSITORY.path, arena: "demo" });
		expect(markup).toMatch(title("Compare attempts of arena demo \\(Beta\\)"));
		expect(markup).toContain(command("timber arena pick demo --inspect --json"));
	});

	test("Generate a pull request shows the agent at work, with nothing to publish yet", async () => {
		const markup = await drawn({ kind: "generate-pull-request", repository: REPOSITORY.path, worktree: MAIN.id });
		expect(markup).toMatch(title("Writing the pull request"));
		expect(markup).toContain("is writing the title and description. Nothing is published: you see it first.");
		expect(markup).toMatch(/<button type="submit" class="button primary"[^>]*disabled="">Publish and open<\/button>/);
	});
});
