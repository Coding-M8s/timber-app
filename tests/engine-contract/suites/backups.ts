import { beforeAll, describe, expect, test } from "bun:test";
import type { BackupList } from "../../../src/shared/backups";
import { LEFTOVER, makeLeftover } from "../../support/timber";
import { type EngineFactory, onScene } from "../engines";

/**
 * Recovery backups: `readBackups` of a repository whose backup storage holds
 * the leftover of an interrupted backup, and `deleteBackup` of it and of what
 * is not there. `removesLeftovers` says whether the engine's Timber can
 * remove one: the pinned release cannot yet, so those cases are skipped there.
 */
export function backupsSuite(engineName: string, factory: EngineFactory, { removesLeftovers }: { removesLeftovers: boolean }): void {
	describe(`${engineName}: recovery backups`, () => {
		const { scene, engine, readOnly } = onScene(factory);
		beforeAll(() => void makeLeftover(scene().primary));

		const listed = async (): Promise<Extract<BackupList, { state: "listed" }>> => {
			const list = await engine().readBackups(scene().primary);
			if (list.state !== "listed") throw new Error(`Not listed: ${JSON.stringify(list)}`);
			return list;
		};
		const digest = "0".repeat(64);
		const unknown = "20260101T000000Z-ffffffff";

		test("readBackups names the leftover of an interrupted backup under what is not usable, and says whether Timber removes it", async () => {
			const list = await readOnly(listed);
			expect(list.backups).toEqual([]);
			expect(list.notUsable.map(({ name, removable }) => ({ name, removable }))).toEqual([{ name: LEFTOVER, removable: removesLeftovers }]);
		});

		test("readBackups and deleteBackup of a repository not in the list run nothing", async () => {
			const repository = scene().unlisted;
			await readOnly(async () => {
				expect(await engine().readBackups(repository)).toEqual({ state: "failed", message: `${repository} is not a repository in the app's list.` });
				expect(await engine().deleteBackup({ repository, id: unknown, recordSha256: digest })).toMatchObject({ outcome: "failed", ran: false });
				expect(await engine().deleteBackup({ repository, name: LEFTOVER })).toMatchObject({ outcome: "failed", ran: false });
			});
		});

		test("deleteBackup of a backup that is not there is refused and changes nothing", async () => {
			expect(await readOnly(() => engine().deleteBackup({ repository: scene().primary, id: unknown, recordSha256: digest }))).toMatchObject({ outcome: "refused" });
		});

		test.skipIf(!removesLeftovers)("deleteBackup by a name that is not there is refused and changes nothing", async () => {
			expect(await readOnly(() => engine().deleteBackup({ repository: scene().primary, name: `.incomplete-${unknown}` }))).toMatchObject({ outcome: "refused" });
		});

		test.skipIf(!removesLeftovers)("deleteBackup by the leftover's name removes it, and it leaves the list", async () => {
			expect(await engine().deleteBackup({ repository: scene().primary, name: LEFTOVER })).toEqual({ outcome: "deleted" });
			expect((await listed()).notUsable).toEqual([]);
		});
	});
}
