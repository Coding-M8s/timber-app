/**
 * How agents in the app's sessions review (issue 775): "Agents write reviews
 * as Timber reviews" and "Publish agent reviews without asking". Pure. Kept
 * in the app's preferences (the `agentReviews` preference), for every
 * repository.
 *
 * Each new session gets both as variables (see `sessionEnvironment` in
 * src/bun/terminals.ts), which Timber's review guide reads
 * (`timber skills get review`, Coding-M8s/timber#311). A running session
 * keeps the values it started with.
 *
 * Timber reviews are on by default and publishing without asking is off. A
 * saved value that cannot be read whole takes the defaults, so nothing here
 * ever publishes without asking by accident.
 */
export interface AgentReviewSetting {
	/** Agents write every branch or pull request review as a Timber review. */
	timberReviews: boolean;
	/**
	 * Agents publish the Timber review they wrote without asking first. Kept
	 * as chosen while `timberReviews` is off, though sessions are then told to
	 * ask, so turning Timber reviews on again brings the choice back.
	 */
	publishWithoutAsking: boolean;
}

/** Whether agents write Timber reviews: `on` or `off`. */
export const AGENT_REVIEWS_VARIABLE = "TIMBER_AGENT_REVIEWS";
/** Whether agents publish a Timber review without asking: `auto` or `ask`. */
export const REVIEW_PUBLISH_VARIABLE = "TIMBER_REVIEW_PUBLISH";

/** The variables a session gets for the setting, by name. */
export interface AgentReviewVariables {
	[AGENT_REVIEWS_VARIABLE]: "on" | "off";
	[REVIEW_PUBLISH_VARIABLE]: "auto" | "ask";
}

export function defaultAgentReviewSetting(): AgentReviewSetting {
	return { timberReviews: true, publishWithoutAsking: false };
}

/** The setting from a value that came from outside, or undefined when any of it cannot be read. */
export function readAgentReviewSetting(value: unknown): AgentReviewSetting | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const { timberReviews, publishWithoutAsking } = value as Record<string, unknown>;
	if (typeof timberReviews !== "boolean" || typeof publishWithoutAsking !== "boolean") return undefined;
	return { timberReviews, publishWithoutAsking };
}

export function sameAgentReviewSetting(one: AgentReviewSetting, other: AgentReviewSetting): boolean {
	return one.timberReviews === other.timberReviews && one.publishWithoutAsking === other.publishWithoutAsking;
}

export function writeAgentReviewSetting(setting: AgentReviewSetting): unknown {
	return { timberReviews: setting.timberReviews, publishWithoutAsking: setting.publishWithoutAsking };
}

/** What a new session is told: publishing without asking only while agents write Timber reviews. */
export function agentReviewVariables(setting: AgentReviewSetting): AgentReviewVariables {
	return {
		[AGENT_REVIEWS_VARIABLE]: setting.timberReviews ? "on" : "off",
		[REVIEW_PUBLISH_VARIABLE]: setting.timberReviews && setting.publishWithoutAsking ? "auto" : "ask",
	};
}
