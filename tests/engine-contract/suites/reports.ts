import { describe, expect, test } from "bun:test";
import { type EngineFactory, onScene } from "../engines";

/** Problem reports (issue 1188): `listPhoneReports` answers what paired phones sent, the newest first, and reads only. */
export function reportsSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: phone problem reports`, () => {
		const { engine, readOnly, receiveReport } = onScene(factory);

		test("listPhoneReports answers no reports, then each one a phone sent, the newest first, with the path of its file", async () => {
			expect(await readOnly(() => engine().listPhoneReports())).toEqual([]);
			receiveReport("Aphone", "The screen did not turn");
			await Bun.sleep(5);
			receiveReport("Aphone", "");
			const reports = await readOnly(() => engine().listPhoneReports());
			expect(reports.map(({ phone, note, screenshot }) => ({ phone, note, screenshot }))).toEqual([
				{ phone: "Aphone", note: "", screenshot: false },
				{ phone: "Aphone", note: "The screen did not turn", screenshot: false },
			]);
			for (const { id, path } of reports) expect(path.replaceAll("\\", "/")).toContain(`/phone-reports/${id}/report.md`);
		});
	});
}
