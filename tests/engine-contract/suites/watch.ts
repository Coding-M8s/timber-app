import { describe, expect, test } from "bun:test";
import { WATCH_NOT_LISTED, noWatchJob, watchRunRefused } from "../../../src/shared/watch";
import { CONTRACT_WATCH, type EngineFactory, onScene } from "../engines";

/** The jobs of watch bots (issue 1553): `readWatchJobs` and `runWatchJob`, over the same bot in both engines. */
export function watchSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: the jobs of watch bots`, () => {
		const { scene, engine, readOnly } = onScene(factory);
		const { bot, job } = CONTRACT_WATCH;
		const read = async () => (await engine().readWatchJobs(scene().primary))[bot]?.[job];

		test("readWatchJobs gives a connected bot's job its next run", async () => {
			expect(await readOnly(read)).toEqual({ lastRunAt: null, nextRunAt: expect.any(Number), failure: null, failedSources: [], running: false });
			expect((await read())!.nextRunAt!).toBeGreaterThan(Date.now());
		});

		test("readWatchJobs of a repository not in the list has none", async () => {
			expect(await readOnly(() => engine().readWatchJobs(scene().unlisted))).toEqual({});
		});

		test("runWatchJob refuses a repository, bot, or job it does not have", async () => {
			const run = (...asked: [string, string, string]) => readOnly(() => engine().runWatchJob(...asked));
			expect(await run(scene().unlisted, bot, job)).toEqual(watchRunRefused(WATCH_NOT_LISTED));
			expect(await run(scene().primary, "nobody", job)).toEqual(watchRunRefused("nobody is not listed for this repository now."));
			expect(await run(scene().primary, bot, "nightly")).toEqual(watchRunRefused(noWatchJob(bot, "nightly")));
		});

		test("runWatchJob runs the job, which is then told as run", async () => {
			expect(await engine().runWatchJob(scene().primary, bot, job)).toEqual({ ok: true });
			for (let attempt = 0; attempt < 2000 && ((await read())?.lastRunAt == null || (await read())?.running === true); attempt += 1) await Bun.sleep(5);
			expect(await read()).toMatchObject({ lastRunAt: expect.any(Number), failure: null, running: false });
		});
	});
}
