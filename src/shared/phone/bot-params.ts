import { isBotOperand } from "../bots";
import { MAX_NAME_LENGTH, asRecord, limited, only, path } from "./action-params";

/** A phone turning a bot on or off: the arguments of `Engine.setBotEnabled`. */
export interface BotSwitchRequest {
	repository: string;
	name: string;
	on: boolean;
}

/** Reads what a phone sent to turn a bot on or off (issue 917): exactly a repository, a bot's name, and on or off. Pure; a bad shape throws an Error, which the bridge answers as an error. */
export function readBotSwitchParams(params: unknown): BotSwitchRequest {
	const record = asRecord(params, "a bot's switch");
	only(record, ["repository", "name", "on"], "a bot's switch");
	const name = limited(record, "name", MAX_NAME_LENGTH);
	if (!isBotOperand(name)) throw new Error("The request needs name as a bot's name.");
	if (typeof record.on !== "boolean") throw new Error("The request needs on as true or false.");
	return { repository: path(record, "repository"), name, on: record.on };
}
