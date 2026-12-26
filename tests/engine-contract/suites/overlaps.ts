import { describe, expect, test } from "bun:test";
import { type EngineFactory, onScene } from "../engines";
import { OVERLAPPING } from "../scene";

/** The files two worktrees both change: `readFileOverlaps`. */
export function overlapsSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: files two worktrees both change`, () => {
		const { scene, engine, readOnly } = onScene(factory, { overlapping: true });

		const read = (worktrees: string[], repository = scene().primary) => readOnly(() => engine().readFileOverlaps({ repository, worktrees }));

		test("readFileOverlaps names the file both change, and the two that change it", async () => {
			const { primary, linked } = scene();
			expect(await read([primary, linked])).toEqual({ ok: true, overlaps: [{ worktrees: [primary, linked], files: [OVERLAPPING], total: 1 }], unread: [] });
		});

		test("readFileOverlaps of one worktree, or with one that is not listed, shares nothing", async () => {
			const { linked, unlisted } = scene();
			expect(await read([linked, unlisted])).toEqual({ ok: true, overlaps: [], unread: [] });
		});

		test("readFileOverlaps of a repository not in the list is refused", async () => {
			expect(await read([scene().unlisted], scene().unlisted)).toMatchObject({ ok: false });
		});
	});
}
