import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { LandingSettingsView } from "../src/mainview/components/settings/LandingSettings";
import { createMockEngine } from "../src/mainview/engine/mock";
import { applyLandingSample, landingSampleBranches, landingSampleRepository } from "../src/mainview/engine/mock-landing-sample";
import { LANDING_COLOR_TEXT, LANDING_LABEL, LANDING_SETTINGS_TEXT, LANDING_TEXT, describeLandButton, describeLandingNotice, describeSettingsSuggestion } from "../src/mainview/landing-format";
import { KINDS, TONES } from "../src/mainview/landing-states";
import { createAppStore } from "../src/mainview/store/store";
import { type SetAsideReason, describeSetAside, landingPullRequestText } from "../src/shared/landing";
import { manualClock } from "./support/clock";

/** A person reads "Mass-merge" (issue 1558), never "land": the code's name stays in the code. */

const REPOSITORY = landingSampleRepository.path;
const settle = async () => {
	for (let round = 0; round < 20; round++) await Bun.sleep(0);
};

/** The words of a page: its text, and the attributes a person hears or sees. */
const wordsOf = (markup: string) => [
	...[...markup.matchAll(/ (?:aria-label|title|placeholder|value)="([^"]*)"/g)].map(match => match[1]!),
	markup.replace(/<[^>]*>/g, "\n"),
].join("\n");

/** The lines that still say it, once branch names and paths, which hold the code's name, are taken out. */
const landing = (words: string) => words.replace(/[\w./-]*(?:landing[/-]|[/-]landing)[\w./-]*/gi, "").split("\n").filter(line => /\bland(s|ed|ing)?\b/i.test(line));

async function screens(): Promise<string[]> {
	const engine = createMockEngine([landingSampleRepository]);
	applyLandingSample(engine);
	const store = createAppStore(engine, manualClock().schedule);
	store.start();
	await settle();
	const drawn: string[] = [];
	const draw = async () => {
		for (const landingView of ["list", "cards"] as const) {
			await store.savePreferences({ landingView });
			drawn.push(renderToStaticMarkup(createElement(App, { store })));
		}
	};
	const current = () => store.getState().landings[REPOSITORY]!;
	store.openLanding(REPOSITORY);
	await settle();
	await draw();
	const answer = await store.planLanding({ repository: REPOSITORY, branches: landingSampleBranches });
	if (answer.outcome !== "planned") throw new Error(answer.message);
	const { branches, main, branch, command } = answer.plan;
	engine.holdLanding(true);
	await store.startLanding({ repository: REPOSITORY, branches, main, branch, command, check: "bun test" });
	for (let stage = 0; stage < 40 && current().phase !== "ready"; stage++) {
		await engine.stepLanding(REPOSITORY);
		await settle();
		await draw();
	}
	engine.holdLanding(false);
	await engine.landingSettled(REPOSITORY);
	await settle();
	await draw();
	store.showLandingView(REPOSITORY, current().id, "review");
	await draw();
	store.showLandingView(REPOSITORY, current().id, "approve");
	await draw();
	const ready = current();
	const { landingPullRequestCommand } = await import("../src/shared/landing");
	const { title, body } = landingPullRequestText(ready);
	const approved = await store.approveLanding({ repository: REPOSITORY, id: ready.id, commit: ready.commit!, title, body, command: landingPullRequestCommand(ready, title, body) });
	expect(approved.outcome).toBe("done");
	await settle();
	await draw();
	return drawn;
}

describe("the words a person reads", () => {
	test("no screen from Pick to the opened pull request says land", async () => {
		expect([...new Set((await screens()).flatMap(markup => landing(wordsOf(markup))))]).toEqual([]);
	});

	test("neither do the Settings group, the fixed words, the reasons or the pull request", () => {
		const draft = { shown: true, view: "list" as const, checks: {} };
		const settings = renderToStaticMarkup(createElement(LandingSettingsView, { draft, repositories: [{ path: "/a", name: "a" }], onEdit: () => {} }));
		const reasons: SetAsideReason[] = [
			{ kind: "refused", file: "a.ts", why: "Both changed it." },
			{ kind: "breaks-alone" },
			{ kind: "breaks-together", with: ["b"] },
			{ kind: "needs", branch: "b" },
			{ kind: "nothing-to-land" },
		] as SetAsideReason[];
		const entry = { branch: "a", commit: "1".repeat(40), merged: [] };
		const texts = [
			wordsOf(settings), LANDING_LABEL, ...Object.values(LANDING_TEXT), ...Object.values(LANDING_SETTINGS_TEXT),
			...Object.values(LANDING_COLOR_TEXT).flatMap(Object.values), ...Object.values(TONES).flatMap(Object.values), ...Object.values(KINDS).map(kind => kind.word),
			describeSettingsSuggestion("make"), describeLandButton(20), describeLandingNotice("app", "ready", ""), describeLandingNotice("app", "failed", ""),
			...reasons.map(describeSetAside),
			...[[entry], [entry, { ...entry, branch: "b" }]].flatMap(landed => Object.values(landingPullRequestText({ landed, setAside: [], check: "make", commit: entry.commit }))),
		];
		expect(texts.flatMap(landing)).toEqual([]);
		expect(describeLandButton(20)).toBe("Mass-merge 20 branches");
	});
});
