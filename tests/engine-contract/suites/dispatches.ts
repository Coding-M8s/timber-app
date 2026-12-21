import { describe, expect, test } from "bun:test";
import type { DispatchIssue, DispatchRequest } from "../../../src/shared/dispatch";
import { type EngineFactory, onScene } from "../engines";

const issue = (change: Partial<DispatchIssue> = {}): DispatchIssue => ({ tracker: "github", key: "51", workflow: null, agent: "Plain", ...change });

/**
 * Dispatch (issue 1091): what `dispatchIssues` refuses before anything runs,
 * said the same by both engines, and what `readDispatches` answers. A
 * dispatch that runs needs an issue in a tracker, which the scene has not:
 * tests/dispatch-runner.test.ts covers what it does.
 */
export function dispatchesSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: dispatch`, () => {
		const { scene, engine, readOnly } = onScene(factory);

		test("nothing is in line, failed, or dispatched at first, and a repository not in the list has no answer", async () => {
			const repository = scene().primary;
			expect(await readOnly(() => engine().readDispatches(repository))).toEqual({ repository, starting: [], failures: [], workers: [] });
			expect(await engine().readDispatches("/not/listed")).toBeNull();
		});

		test("a request that cannot start whole is refused with why, and starts nothing", async () => {
			const repository = scene().primary;
			const ask = (issues: unknown[], path = repository) => readOnly(() => engine().dispatchIssues({ repository: path, issues } as DispatchRequest));
			const incomplete = { outcome: "refused" as const, message: "The request names no issues this app can dispatch. Nothing was started." };
			for (const issues of [[], [issue({ key: "not a key" })], [issue({ workflow: "--no-agent" })], [issue(), issue()], [{ key: "51" }]]) expect(await ask(issues)).toEqual(incomplete);
			expect(await ask([issue()], "/not/listed")).toEqual({ outcome: "refused", message: "/not/listed is not a repository in this app's list. Nothing was started." });
			expect(await ask([issue(), issue({ key: "52", agent: "Nobody" })])).toEqual({ outcome: "refused", message: "There is no agent named Nobody in Settings, Agents. Nothing was started." });
			expect(await ask([issue({ workflow: "gone" })])).toEqual({ outcome: "refused", message: "This repository has no workflow named gone. Nothing was started." });
			expect(await ask([issue({ workflow: "explore", agent: null })])).toEqual({ outcome: "refused", message: "The explore workflow sets no agent, and none was picked for 51. Nothing was started." });
			expect(await ask([issue({ agent: null })])).toEqual({ outcome: "refused", message: "No agent was picked for 51. Nothing was started." });
			expect((await engine().readDispatches(repository))?.starting).toEqual([]);
		});
	});
}
