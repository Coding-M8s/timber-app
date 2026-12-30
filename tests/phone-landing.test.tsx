import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createMockEngine } from "../src/mainview/engine/mock";
import { applyLandingSample, landingSampleBranches, landingSampleRepository } from "../src/mainview/engine/mock-landing-sample";
import { landingRowWords } from "../src/phone/landing";
import { createPhoneLanding } from "../src/phone/landing-reads";
import { appearanceTheme } from "../src/phone/appearance";
import { LandingConflictScreen } from "../src/phone/screens/LandingConflictScreen";
import { LandingPage, type LandingPageProps, LandingScreen } from "../src/phone/screens/LandingScreen";
import type { Landing } from "../src/shared/landing";
import type { LandingLook } from "../src/shared/landing-colors";
import type { PhoneEngine } from "../src/shared/phone/methods";
import { APPROVE_TOO_LONG } from "../src/shared/phone/landing-params";
import { PERMISSION_REFUSED, type PhonePermissions } from "../src/shared/phone/settings";
import type { LandingView } from "../src/shared/preferences";

/**
 * The phone's Landing screen (issue 1549) drawn from the mock engine's own
 * landing: each page's words and buttons, List and Cards, and what a phone
 * that may not approve sees.
 */

const REPOSITORY = landingSampleRepository.path;
const ALLOWED: PhonePermissions = { conflicts: true, edit: true, repositories: true, issues: true, removal: true, landings: true };

const textOf = (markup: string) => markup.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
const actions = (markup: string) => [...markup.matchAll(/data-action="([^"]+)"/g)].map(found => found[1]!);
const disabled = (markup: string, action: string) => new RegExp(`<button[^>]*data-action="${action}"[^>]*disabled`).test(markup);

async function made() {
	const mock = createMockEngine([landingSampleRepository]);
	applyLandingSample(mock);
	await mock.savePreferences({ showLanding: true });
	let hearLook: (look: LandingLook) => void = () => {};
	const engine = { ...mock, onLandingLookChanged: (listener: typeof hearLook) => (hearLook = listener, () => {}) } as unknown as PhoneEngine;
	const store = createPhoneLanding();
	store.open(engine);
	store.listed([REPOSITORY]);
	const pullRequests = await mock.readPullRequests(REPOSITORY);

	const propsOf = (view: LandingView, permissions: PhonePermissions): LandingPageProps => ({
		engine, store, repository: landingSampleRepository, sessions: [], pullRequests, status: "connected", view, permissions,
		onView: () => {}, onBack: () => {}, onOpen: () => {}, onConflict: () => {},
	});
	const draw = (view: LandingView = "list", permissions: PhonePermissions = ALLOWED) => renderToStaticMarkup(<LandingPage {...propsOf(view, permissions)} />);
	/** The screen as the app draws it, which gives the page the colors picked at the desktop. */
	const colored = (view: LandingView) => {
		const markup = renderToStaticMarkup(<LandingScreen {...propsOf(view, ALLOWED)} theme={appearanceTheme("dark", true)} />);
		return [...new Set([...markup.matchAll(/--landing-fill:(#[0-9a-f]{6})/g)].map(found => found[1]!))];
	};
	const landing = () => store.of(REPOSITORY).landing as Landing;
	const start = async (check = "bun test") => {
		const answer = await mock.planLanding({ repository: REPOSITORY, branches: landingSampleBranches });
		if (answer.outcome !== "planned") throw new Error(answer.message);
		const { branches, main, branch, command } = answer.plan;
		store.keep(REPOSITORY, { started: { conflicts: answer.plan.conflicts, branches: landingSampleBranches } });
		await mock.startLanding({ repository: REPOSITORY, branches, main, branch, command, check });
	};
	const step = () => mock.stepLanding(REPOSITORY);
	const settled = () => mock.landingSettled(REPOSITORY);
	/** Step a held landing until it is in `phase`, or has ended. */
	const until = async (phase: Landing["phase"]) => {
		for (let stage = 0; stage < 80 && landing().phase !== phase; stage++) await step();
		expect(landing().phase).toBe(phase);
	};
	const show = (view: "review" | "approve") => store.showPage(REPOSITORY, landing().id, view);
	return { mock, store, draw, colored, hearLook: (look: LandingLook) => hearLook(look), landing, start, settled, until, show };
}

describe("the phone's Landing screen", () => {
	test("Pick lists the worktrees with the ready ones ticked, and offers no start to a phone that may not", async () => {
		const app = await made();
		for (let round = 0; round < 20; round++) await Promise.resolve();
		const pick = app.draw();
		expect(textOf(pick)).toContain("Finished worktrees");
		expect(textOf(pick)).toContain("Cannot be merged");
		expect(textOf(pick)).toContain("It has uncommitted changes");
		expect(actions(pick)).toEqual(["land"]);
		expect(disabled(pick, "land")).toBe(true);
		expect(pick).toContain('type="checkbox"');

		const off = app.draw("list", { ...ALLOWED, landings: false });
		expect(textOf(off)).toContain(PERMISSION_REFUSED.landings);
		expect(actions(off)).toEqual([]);
		expect(off).not.toContain("Check command");
	});

	test("Run gives a branch the same number and state in List and in Cards, through every phase", async () => {
		const app = await made();
		app.mock.holdLanding(true);
		await app.start();
		const planning = app.draw();
		expect(textOf(planning)).toContain("Planning");
		expect(textOf(planning)).toContain("Picked");
		expect(actions(planning)).toEqual(["stop"]);

		await app.until("combining");
		const list = app.draw();
		const cards = app.draw("cards");
		for (const each of app.landing().order) {
			const number = app.landing().order.indexOf(each) + 1;
			const row = new RegExp(`<span class="crew-plan-number">${number}</span><button[^>]*>${each}</button>`);
			expect(list).toMatch(row);
			expect(cards).toContain(`aria-label="${number}. ${each}: `);
		}
		// The window's row of seven steps over the tiles, in place of the phases line.
		expect(cards.match(/data-step="/g)).toHaveLength(7);
		expect(cards).not.toContain("landing-phases");
		expect(off(app.draw("list", { ...ALLOWED, landings: false }))).toEqual([]);

		await app.until("searching");
		expect(textOf(app.draw())).toContain("What the last failed check printed");
		expect(textOf(app.draw())).toContain("Steps");

		await app.mock.changeLanding({ repository: REPOSITORY, id: app.landing().id, action: "stop" });
		await app.settled();
		expect(actions(app.draw())).toEqual(["continue", "again", "forget"]);
		expect(textOf(app.draw())).toContain("Done removes them");
	});

	test("ready, Review with each branch once in one grid, Approve, and the opened pull request", async () => {
		const app = await made();
		await app.start();
		await app.settled();
		expect(app.landing().phase).toBe("ready");
		expect(actions(app.draw())).toEqual(["again", "forget", "review"]);
		expect(actions(app.draw("list", { ...ALLOWED, landings: false }))).toEqual(["review"]);

		app.show("review");
		const review = app.draw("cards");
		expect(textOf(review)).toContain("Set aside");
		expect(textOf(review)).toContain("Resolved conflicts");
		expect(review.match(/class="landing-board"/g)).toHaveLength(1);
		expect(review).not.toContain("landing-rail");
		for (const branch of app.landing().order) expect(review.match(new RegExp(`aria-label="\\d+\\. ${branch}: `, "g")) ?? []).toHaveLength(1);
		expect(actions(review)).toEqual(["again", "forget", "approve"]);

		app.show("approve");
		const approve = app.draw();
		expect(textOf(approve)).toContain("Runs on the desktop");
		expect(textOf(approve)).toContain("timber pr ");
		expect(textOf(approve)).toContain(`Approve ${app.landing().landed.length} branches`);
		expect(actions(approve)).toEqual(["back", "approve"]);
		expect(disabled(approve, "approve")).toBe(false);

		app.store.keep(REPOSITORY, { body: "x".repeat(30_000) });
		const long = app.draw();
		expect(textOf(long)).toContain(APPROVE_TOO_LONG);
		expect(disabled(long, "approve")).toBe(true);
		app.store.keep(REPOSITORY, { body: "B" });

		await app.store.approve({ repository: REPOSITORY, id: app.landing().id, commit: app.landing().commit!, title: "T", body: "B", command: "not the command" });
		const refused = app.draw();
		expect(refused).toContain('role="alert"');
		expect(actions(refused)).toEqual(["again", "back", "approve"]);
	});

	test("an approval shows the last steps, then the pull request with its link and New landing", async () => {
		const app = await made();
		await app.start();
		await app.settled();
		app.show("approve");
		const { landingPullRequestCommand } = await import("../src/shared/landing");
		const landing = app.landing();
		await app.store.approve({ repository: REPOSITORY, id: landing.id, commit: landing.commit!, title: "T", body: "B", command: landingPullRequestCommand(landing, "T", "B") });
		await app.settled();
		expect(app.landing().phase).toBe("opened");
		const opened = app.draw();
		expect(textOf(opened)).toContain("Open in browser");
		expect(textOf(opened)).toContain("one commit each");
		expect(textOf(opened)).toContain("Main is not changed");
		expect(opened).toContain(`href="${app.landing().pullRequest!.url}"`);
		expect(actions(opened)).toEqual(["forget"]);
		expect(textOf(opened)).toContain("New mass-merge");
	});

	test("with no check there is no approval, and it says why", async () => {
		const app = await made();
		await app.start("");
		await app.settled();
		app.show("review");
		expect(textOf(app.draw())).toContain("cannot be approved");
		expect(disabled(app.draw(), "approve")).toBe(true);
	});

	test("the row's words", () => {
		const phase = (value: Landing["phase"]) => ({ phase: value }) as Landing;
		expect([landingRowWords(phase("ready")), landingRowWords(phase("stopped")), landingRowWords(phase("failed")), landingRowWords(phase("combining")), landingRowWords(null)])
			.toEqual(["is ready for your approval", "is stopped", "failed", "", ""]);
	});

	test("a person reads Mass-merge on every page, never land", async () => {
		const app = await made();
		await app.start();
		await app.settled();
		const drawn = [app.draw(), app.draw("cards")];
		for (const page of ["review", "approve"] as const) {
			app.show(page);
			drawn.push(app.draw(), app.draw("cards"), app.draw("list", { ...ALLOWED, landings: false }));
		}
		// Branch names and paths hold the code's name.
		const words = drawn.map(textOf).join("\n").replace(/[\w./-]*(?:landing[/-]|[/-]landing)[\w./-]*/gi, "");
		expect(words).not.toMatch(/\bland(s|ed|ing)?\b/i);
	});

	test("a merged file's screen shows its sides, its rule, and that it is being read", async () => {
		const app = await made();
		await app.start();
		await app.settled();
		const [entry] = app.landing().landed.filter(each => each.merged.length > 0);
		const file = entry!.merged[0]!;
		const markup = renderToStaticMarkup(
			<LandingConflictScreen engine={null} repository={REPOSITORY} id={app.landing().id} branch={entry!.branch} path={file.path} landing={app.landing()} status="connected" onBack={() => {}} />,
		);
		for (const words of ["Ours", "Theirs", "Result", "Read-only", "Reading both sides", file.rules[0]!]) expect(textOf(markup)).toContain(words);
	});

	test("a color picked at the desktop colors the phone's tiles and rows, live", async () => {
		const app = await made();
		await app.start();
		await app.settled();
		app.show("review");
		expect(app.colored("cards")).toContain("#73c991");
		app.hearLook({ shown: true, colors: { good: "#123456" } });
		for (const view of ["list", "cards"] as const) {
			expect(app.colored(view)).toContain("#123456");
			expect(app.colored(view)).not.toContain("#73c991");
		}
	});
});

/** The buttons that send something, which a phone that may not has none of. */
function off(markup: string): string[] {
	return actions(markup).filter(action => action !== "review" && action !== "back");
}
