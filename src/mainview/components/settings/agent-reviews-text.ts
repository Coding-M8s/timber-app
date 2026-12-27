/** The words of Settings, Agents, Agent reviews (issue 775), so tests and the Settings search read the same text. */
export const AGENT_REVIEWS_TEXT = {
	title: "Agent reviews",
	description: "How agents in the app's sessions review a branch, a pull request, or a diff, for every repository. Changes apply to sessions opened after them; running sessions keep what they started with, and so does a tmux or Zellij server already running, until it ends.",
	timberReviews: "Agents write reviews as Timber reviews",
	timberReviewsHint: "Agents follow Timber's review guide and write each review as a Timber review, which you can open in the Review tab. Off, they review the usual way, and write a Timber review only when you ask for one.",
	publish: "Publish agent reviews without asking",
	publishHint: "Agents publish the Timber review they wrote to the review remote without asking first. Anyone with access to the repository can read a published review. Off, they show you the verdict and findings and publish only after you agree, the review loop's reviewer too, so each of its rounds waits for you.",
	publishOff: "Needs \"Agents write reviews as Timber reviews\" on.",
} as const;
