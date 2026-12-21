import { useId, useState } from "react";
import { type AgentId, type AgentKeyUsage, agentById } from "../../../shared/agent-registry";
import type { AgentUsageKeys } from "../../../shared/agent-usage";
import { UnlockKeysFor } from "./UnlockKeys";

/** What the key fields are given: which agents have a key, and saving or removing one. */
export interface UsageKeyProps {
	keys: AgentUsageKeys | null;
	/** Save a key, or remove it with null. Answers the engine's answer, or null when it could not be asked. */
	onSet: (agent: AgentId, key: string | null) => Promise<AgentUsageKeys | null>;
}

/**
 * The agents whose key field shows: those of the rows shown whose plan
 * limits are read with a key, in the rows' order, then any other with a key
 * saved, so a key outlives its rows only where it can still be removed.
 */
export function keyAgentsOf(rows: readonly { limits: { agent: AgentId; source: "client" | "key" } | null }[], saved: readonly AgentId[] = []): AgentId[] {
	return [...new Set([...rows.flatMap(row => row.limits?.source === "key" ? [row.limits.agent] : []), ...saved])];
}

/**
 * The API key of an agent whose plan limits are read with one (issues 556
 * and 1062), such as Cursor's or OpenCode's: pasted and saved at once, apart from the section's
 * Save, since it is kept by the main process in a file of its own and never
 * comes back to the window. Once saved it says so and can be removed, which
 * clears its reading.
 */
export function AgentUsageKeyField({ agent, keys, onSet }: { agent: AgentId } & UsageKeyProps) {
	const id = useId();
	const definition = agentById(agent);
	const recipe = definition.usage as AgentKeyUsage;
	// The key as typed lives only here, and is cleared once saved.
	const [typed, setTyped] = useState("");
	const [busy, setBusy] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const saved = keys?.agents.includes(agent) === true;
	const set = async (key: string | null) => {
		setBusy(true);
		setProblem(null);
		const answer = await onSet(agent, key);
		setBusy(false);
		if (answer === null) setProblem("The key could not be saved. Try again.");
		else if (answer.problem !== null) setProblem(answer.problem);
		else setTyped("");
	};
	const fileProblem = keys?.problem ?? null;
	return (
		<div className="field agent-usage-key">
			{saved
				? <p className="field-label">{definition.label} API key for plan limits</p>
				: <label className="field-label" htmlFor={`${id}-key`}>{definition.label} API key for plan limits</label>}
			{saved ? (
				<div className="agent-usage-key-row">
					<p className="field-hint" role="status">Key saved.</p>
					<button type="button" className="text-button" disabled={busy} onClick={() => void set(null)}>Remove key</button>
				</div>
			) : (
				<div className="agent-usage-key-row">
					<input
						id={`${id}-key`}
						className="field-input mono"
						type="password"
						spellCheck={false}
						autoComplete="off"
						aria-describedby={`${id}-hint`}
						aria-invalid={problem !== null}
						value={typed}
						onChange={event => setTyped(event.target.value)}
					/>
					<button type="button" className="text-button" disabled={busy || typed.trim() === ""} onClick={() => void set(typed)}>Save key</button>
				</div>
			)}
			{(problem ?? fileProblem) !== null && <p className="field-error" role="alert">{problem ?? fileProblem}</p>}
			{fileProblem !== null && <UnlockKeysFor part="agents" problem={fileProblem} onUnlocked={() => setProblem(null)} />}
			<p id={`${id}-hint`} className="field-hint">
				{definition.name} has no command that prints its plan limits, so the app asks {definition.label} for them with an API key you make in {recipe.keyFrom}. To show none, turn off Show plan limits on its row.
				The key is kept in your system keyring, or in a file only you can read when there is no usable one (Settings, About says which), and is sent only to {definition.label}, at most every 5 minutes. The app never reads {definition.name}'s own sign-in.
				Removing the key clears its last reading.
			</p>
		</div>
	);
}
