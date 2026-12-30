import type { Engine } from "../shared/engine";
import type { LandingAnswer, LandingApproveRequest, LandingChangeRequest, LandingStartRequest } from "../shared/landing";
import { LANDING_OFF } from "../shared/phone/landing-params";
import type { Preferences } from "../shared/preferences";
import { type WhyNot, notListed } from "./repository-list";

/**
 * Landing as a phone may use it (issue 1549). The work and every rule of it
 * are the window's own, in the one runner (./landing.ts), which refuses a
 * second start or approval and checks the commit and the command shown. What
 * is here narrows a phone's reach: nothing while Landing is off or for a
 * repository that is not in the list, asked at each request, and a write only
 * while the phone is still there.
 */

type Shared = Pick<Engine, "readLandingLook" | "readLanding" | "readLandingMerge" | "planLanding" | "suggestLandingCheck" | "startLanding" | "changeLanding" | "approveLanding">;

/** What a phone is told of Mass-merge, from the preferences. */
export const landingLookOf = ({ showLanding, landingColors }: Pick<Preferences, "showLanding" | "landingColors">) => ({ shown: showLanding, colors: landingColors });

/** The same from what the settings file holds, where nothing saved yet means the defaults: Mass-merge is on. */
export const savedLandingLook = (saved: Partial<Pick<Preferences, "showLanding" | "landingColors">> | undefined) =>
	landingLookOf({ showLanding: saved?.showLanding ?? true, landingColors: saved?.landingColors ?? {} });

export interface PhoneLandingParts {
	repositories: { includes(path: string): Promise<boolean> };
	/** For the repository's saved check: a phone reads no preferences. */
	preferences: { load(): Promise<Pick<Preferences, "landingChecks">> };
}

/** Why a phone may not ask about this repository's landing now, or null. */
async function whyNot(shared: Shared, parts: PhoneLandingParts, repository: string): Promise<string | null> {
	if (!(await shared.readLandingLook()).shown) return LANDING_OFF;
	return await parts.repositories.includes(repository) ? null : notListed(repository);
}

async function write<Request extends { repository: string }>(shared: Shared, parts: PhoneLandingParts, request: Request, whyGone: WhyNot, run: (request: Request) => Promise<LandingAnswer>): Promise<LandingAnswer> {
	const why = await whyNot(shared, parts, request.repository);
	if (why !== null) return { outcome: "refused", message: why };
	// Those reads can take a while: the phone may be removed by now, or the permission off.
	const gone = whyGone();
	return gone === null ? run(request) : { outcome: "refused", message: `${gone} Nothing was done.` };
}

/** The repository's saved check, which the window's Pick shows first, else what the window suggests. */
async function checkFor(shared: Shared, parts: PhoneLandingParts, repository: string): Promise<string | null> {
	if (await whyNot(shared, parts, repository) !== null) return null;
	const { landingChecks } = await parts.preferences.load();
	return Object.hasOwn(landingChecks, repository) ? landingChecks[repository]! : shared.suggestLandingCheck(repository);
}

export interface PhoneLandingHandlers extends Pick<Engine, "readLanding" | "readLandingMerge" | "planLanding" | "suggestLandingCheck"> {
	/** `whyGone` is asked right before the change, and its reason stops it. */
	startLanding(request: LandingStartRequest, whyGone: WhyNot): Promise<LandingAnswer>;
	changeLanding(request: LandingChangeRequest, whyGone: WhyNot): Promise<LandingAnswer>;
	approveLanding(request: LandingApproveRequest, whyGone: WhyNot): Promise<LandingAnswer>;
}

export const landingHandlers = (shared: Shared, parts: PhoneLandingParts): PhoneLandingHandlers => ({
	readLanding: async repository => await whyNot(shared, parts, repository) === null ? shared.readLanding(repository) : null,
	readLandingMerge: async request => {
		const why = await whyNot(shared, parts, request.repository);
		return why === null ? shared.readLandingMerge(request) : { outcome: "failed", message: why };
	},
	planLanding: async request => {
		const why = await whyNot(shared, parts, request.repository);
		return why === null ? shared.planLanding(request) : { outcome: "failed", message: why };
	},
	suggestLandingCheck: repository => checkFor(shared, parts, repository),
	startLanding: (request, whyGone) => write(shared, parts, request, whyGone, asked => shared.startLanding(asked)),
	changeLanding: (request, whyGone) => write(shared, parts, request, whyGone, asked => shared.changeLanding(asked)),
	approveLanding: (request, whyGone) => write(shared, parts, request, whyGone, asked => shared.approveLanding(asked)),
});
