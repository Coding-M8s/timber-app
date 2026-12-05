import type { TimberCredentialStates, TimberCredentialsDraft } from "../shared/timber-config";
import { type GroupOutcome, groupMessages, loginStateWords } from "./timber-settings-format";

/**
 * The Bitbucket login group of Settings, Machine (issue 661): the one login
 * `timber pr` uses for bitbucket.org, saved, replaced, removed, and checked
 * through Timber's settings commands. Pure, so it can be tested without a
 * window. Values go to Timber as typed, and Timber decides what is valid.
 */

/** What was typed in the group. Never filled in from what is saved: Timber never gives a login back. */
export interface BitbucketDraft {
	email: string;
	token: string;
	/** Remove the saved login with the next save. */
	remove: boolean;
}

export const EMPTY_BITBUCKET_DRAFT: BitbucketDraft = { email: "", token: "", remove: false };

/** The field path Timber names a rejected Bitbucket login by. */
export const BITBUCKET_CREDENTIAL_PATH = "credentials.bitbucket";

/** The group's line. A save writes the machine file too, as every save through Timber does, and makes it when there is none. */
export const BITBUCKET_LOGIN_DESCRIPTION = "The Atlassian account email and Bitbucket API token Timber uses to read and open pull requests on bitbucket.org, for every repository on this machine. Saving writes Timber's machine file as timber setup does, and creates it when there is none.";

/** What a Timber that leaves the login out of its settings says instead of the group. */
export const BITBUCKET_LOGIN_UNKNOWN = "This Timber does not say whether a Bitbucket login is saved, so it is not set here. Update Timber, or save one with timber setup in a terminal.";

/**
 * The login a save or a check sends: null to remove the saved one, the email
 * and token as typed when either is, and nothing when neither is. One field
 * left blank is still sent, for Timber to name the login it refuses.
 */
export function bitbucketCredentials(draft: BitbucketDraft): TimberCredentialsDraft {
	if (draft.remove) return { bitbucket: null };
	return draft.email === "" && draft.token === "" ? {} : { bitbucket: { email: draft.email, token: draft.token } };
}

/** The draft as it applies: a remove ticked before a read that found nothing saved removes nothing, as its box is gone. */
export function settledBitbucketDraft(typed: BitbucketDraft, state: NonNullable<TimberCredentialStates["bitbucket"]>["state"]): BitbucketDraft {
	return typed.remove && state !== "saved" ? { ...typed, remove: false } : typed;
}

/** Whether a save would change anything. Both fields empty and nothing to remove changes nothing. */
export function bitbucketChanged(draft: BitbucketDraft): boolean {
	return bitbucketCredentials(draft).bitbucket !== undefined;
}

/** What a check sends: a typed login, or none to check the saved one or the environment's. Removing is not a login to check. */
export function bitbucketCheckCredentials(draft: BitbucketDraft): { credentials?: TimberCredentialsDraft } {
	const credentials = bitbucketCredentials(draft);
	return credentials.bitbucket ? { credentials } : {};
}

/** What is saved for Bitbucket, without anything secret, and whether the environment's login is used instead. */
export function describeBitbucketLogin(login: NonNullable<TimberCredentialStates["bitbucket"]>): string {
	const saved = loginStateWords(login.state);
	return login.environmentOverride ? `${saved} BITBUCKET_EMAIL or BITBUCKET_API_TOKEN is set for the app, and replaces the saved login when Timber runs.` : saved;
}

/** Timber's messages for the token field, and the rest, which the group shows under its fields. */
export function bitbucketMessages(outcome: GroupOutcome): { login: string[]; rest: string[] } {
	if (outcome.state !== "invalid") return { login: [], rest: [] };
	const { at, rest } = groupMessages(outcome.fields, [BITBUCKET_CREDENTIAL_PATH]);
	return { login: at(BITBUCKET_CREDENTIAL_PATH), rest };
}
