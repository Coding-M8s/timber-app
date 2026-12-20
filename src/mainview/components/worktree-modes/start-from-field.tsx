import { useEffect, useMemo, useState } from "react";
import type { BaseRead } from "../../../shared/base-ref";
import { confirmsPull } from "../../../shared/pull-confirm-setting";
import { type SyncBaseOffer, type TypedBase, currentRead, describeBaseRead, isPending, syncBaseOffer } from "../../base-read-format";
import { useAppState, useStore } from "../../store/react";
import type { AppStore } from "../../store/store";

/** The base field's read, as a mode takes it. */
export interface BaseField {
	read: BaseRead | null;
	/** The text is not read yet: Create waits for it. */
	pending: boolean;
	reread: () => void;
}

/** A base field with nothing typed, as in a test that draws a mode alone. */
export const NO_BASE_READ: BaseField = { read: null, pending: false, reread: () => {} };

/** How long typing must pause before the field's text is read. */
export const BASE_READ_DELAY_MILLISECONDS = 250;

/**
 * Read what the "Start from" text names, once typing pauses, and again after
 * `reread`. Only the latest read counts. Answers the read for the text as it
 * is now, or null while it is read or when Git could not say, and whether
 * it is still being read, while Create waits.
 */
export function useBaseRead(store: Pick<AppStore, "readBase">, repository: string, text: string): BaseField {
	const [known, setKnown] = useState<TypedBase | null>(null);
	const [round, setRound] = useState(0);
	const trimmed = text.trim();
	useEffect(() => {
		if (trimmed === "") return;
		let current = true;
		const timer = setTimeout(() => {
			void store.readBase({ repository, base: trimmed }).then(read => {
				if (current) setKnown({ text: trimmed, read });
			});
		}, BASE_READ_DELAY_MILLISECONDS);
		return () => {
			current = false;
			clearTimeout(timer);
		};
	}, [store, repository, trimmed, round]);
	return { read: currentRead(text, known), pending: isPending(text, known), reread: () => setRound(value => value + 1) };
}

/**
 * The "Start from" field of New branch and Start work: the text, what it
 * names or the inline error, and Sync base when it is a local branch behind
 * its upstream. Sync base shows its commands before it runs, and asks first
 * when Pull asks in this repository.
 */
export function StartFromField(props: { repository: string; value: string; read: BaseRead | null; disabled: boolean; onChange: (base: string) => void; onSynced: () => void }) {
	const { repository, value, read, disabled, onChange, onSynced } = props;
	const hint = value.trim() === "" ? null : describeBaseRead(read);
	// The backup's name is made once per read, so the commands shown are the ones that run.
	const offer = useMemo(() => syncBaseOffer(repository, read, new Date()), [repository, read]);
	return (
		<div className="start-from">
			<label className="field">
				<span className="field-label">Start from</span>
				<input
					className="field-input"
					name="base"
					value={value}
					placeholder="Timber's configured base"
					autoComplete="off"
					spellCheck={false}
					disabled={disabled}
					aria-invalid={hint?.error === true}
					onChange={event => onChange(event.target.value)}
				/>
			</label>
			{hint?.error
				? <p className="field-error" role="alert">{hint.text}</p>
				: <span className="field-hint">{hint?.text ?? "Optional. A branch, remote branch, tag, or commit to start from instead."}</span>}
			{/* A new offer starts over, so a confirm shown for one never runs another. */}
			{offer && <SyncBase key={offer.commands.join("\n")} offer={offer} disabled={disabled} onSynced={onSynced} />}
		</div>
	);
}

function SyncBase({ offer, disabled, onSynced }: { offer: SyncBaseOffer; disabled: boolean; onSynced: () => void }) {
	const store = useStore();
	const { preferences } = useAppState();
	const [step, setStep] = useState<"offer" | "asking" | "running">("offer");
	const asks = confirmsPull(preferences.pull, offer.request.repository);
	const run = async () => {
		setStep("running");
		await store.syncBase(offer.request);
		setStep("offer");
		onSynced();
	};
	return (
		<div className="start-from-sync" role="group" aria-label="Sync base">
			<p className="field-hint">{offer.text}</p>
			<pre className="dialog-command start-from-commands">{offer.commands.join("\n")}</pre>
			{offer.blocked !== null && <p className="field-error" role="alert">{offer.blocked}</p>}
			{step === "asking"
				? (
					<div className="start-from-ask">
						<span className="field-hint">Run these commands?</span>
						<button type="button" className="text-button" disabled={disabled || offer.blocked !== null} onClick={() => void run()}>Sync base</button>
						<button type="button" className="text-button" onClick={() => setStep("offer")}>Cancel</button>
					</div>
				)
				: (
					<button type="button" className="text-button" disabled={disabled || offer.blocked !== null || step === "running"} onClick={() => asks ? setStep("asking") : void run()}>
						{step === "running" ? "Syncing base" : "Sync base"}
					</button>
				)}
		</div>
	);
}
