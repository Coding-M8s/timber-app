// What a phone's landing call must pass first (issue 1549, src/bun/phone-landing.ts), and one press on the phone with one in the window at once.
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { createEngineCore } from "../src/bun/engine-core";
import { type PhoneLandingParts, landingHandlers, savedLandingLook } from "../src/bun/phone-landing";
import { notListed } from "../src/bun/repository-list";
import type { Engine } from "../src/shared/engine";
import { LANDING_OFF } from "../src/shared/phone/landing-params";
import { defaultPreferences } from "../src/shared/preferences";
import { fakeEngineParts } from "./support/engine-parts";
import { type World, approval, harness, makeWorld } from "./support/landing";
import { windows } from "./support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, realTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const REPOSITORY = "/work/sample";
const here = () => null;

/** The rules over requests that record what reached them. */
function rules({ on = true, listed = true, checks = {} as Record<string, string> } = {}) {
	const reached: string[] = [];
	const answer = <Answer>(name: string, value: Answer) => async () => (reached.push(name), value);
	const shared = {
		readLandingLook: async () => ({ shown: on, colors: {} }),
		readLanding: answer("read", null),
		readLandingMerge: answer("merge", { outcome: "failed" as const, message: "from the runner" }),
		planLanding: answer("plan", { outcome: "failed" as const, message: "from the runner" }),
		suggestLandingCheck: answer("suggest", "bun run test"),
		startLanding: answer("start", { outcome: "done" as const, landing: null }),
		changeLanding: answer("change", { outcome: "done" as const, landing: null }),
		approveLanding: answer("approve", { outcome: "done" as const, landing: null }),
	};
	const parts: PhoneLandingParts = { repositories: { includes: async () => listed }, preferences: { load: async () => ({ landingChecks: checks }) } };
	return { handlers: landingHandlers(shared, parts), reached };
}

const request = { repository: REPOSITORY } as never;
const WRITES = ["startLanding", "changeLanding", "approveLanding"] as const;

describe("a phone's landing calls (issue 1549)", () => {
	for (const [name, options, message] of [["Landing is off", { on: false }, LANDING_OFF], ["the repository is not listed", { listed: false }, notListed(REPOSITORY)]] as const) {
		test(`nothing reaches the runner while ${name}`, async () => {
			const { handlers, reached } = rules(options);
			expect(await handlers.readLanding(REPOSITORY)).toBeNull();
			expect(await handlers.readLandingMerge(request)).toEqual({ outcome: "failed", message });
			expect(await handlers.planLanding(request)).toEqual({ outcome: "failed", message });
			expect(await handlers.suggestLandingCheck(REPOSITORY)).toBeNull();
			for (const write of WRITES) expect(await handlers[write](request, here)).toEqual({ outcome: "refused", message });
			expect(reached).toEqual([]);
		});
	}

	test("a write asks again right before it runs whether the phone is still there", async () => {
		const { handlers, reached } = rules();
		for (const write of WRITES) expect(await handlers[write](request, () => "This phone was removed.")).toEqual({ outcome: "refused", message: "This phone was removed. Nothing was done." });
		expect(reached).toEqual([]);
		for (const write of WRITES) expect((await handlers[write](request, here)).outcome).toBe("done");
		expect(reached).toEqual(["start", "change", "approve"]);
	});

	test("the repository's saved check wins over the window's suggestion", async () => {
		const saved = rules({ checks: { [REPOSITORY]: "make check" } });
		expect(await saved.handlers.suggestLandingCheck(REPOSITORY)).toBe("make check");
		expect(saved.reached).toEqual([]);
		expect(await rules({ checks: { "/work/other": "make check" } }).handlers.suggestLandingCheck(REPOSITORY)).toBe("bun run test");
	});
});

const worlds: World[] = [];
afterEach(() => worlds.splice(0).forEach(made => made.remove()));

describe.skipIf(realTimber === null || windows)("one press on the phone and one in the window at once (issue 1549)", () => {
	/** The window's and a phone's build over one real runner. */
	function both() {
		const made = makeWorld();
		worlds.push(made);
		made.branch("one", { "one.txt": "x\n" });
		const { landings, asked, finished } = harness(made);
		const parts = fakeEngineParts({
			landings,
			repositories: { includes: async path => path === made.repository },
			preferences: { load: async () => ({ ...defaultPreferences(), showLanding: true }) },
		});
		const window = createEngineCore(parts, { by: "window" });
		const phone = createEngineCore(parts, { by: "phone" });
		return { made, window, phone, asked, finished };
	}

	async function startRequest(window: Engine, repository: string) {
		const planned = await window.planLanding({ repository, branches: ["one"] });
		if (planned.outcome !== "planned") throw new Error(planned.message);
		const { branches, main, branch, command } = planned.plan;
		return { repository, branches, main, branch, command, check: "test -f one.txt" };
	}

	test("start one landing, and approve it once", async () => {
		const { made, window, phone, asked, finished } = both();
		const start = await startRequest(window as unknown as Engine, made.repository);
		const started = await Promise.all([phone.startLanding(start, here), window.startLanding(start)]);
		expect(started.map(answer => answer.outcome).sort()).toEqual(["done", "refused"]);
		const landing = await finished();
		expect(landing.phase).toBe("ready");

		const approve = approval(landing);
		const approved = await Promise.all([phone.approveLanding(approve, here), window.approveLanding(approve)]);
		expect(approved.map(answer => answer.outcome).sort()).toEqual(["done", "refused"]);
		expect(asked).toHaveLength(1);
	});
});

test("a settings file with nothing saved means Mass-merge is on, so a phone is still told of it", () => {
	expect(savedLandingLook(undefined)).toEqual({ shown: true, colors: {} });
	expect(savedLandingLook({ showLanding: false, landingColors: { good: "#123456" } })).toEqual({ shown: false, colors: { good: "#123456" } });
});
