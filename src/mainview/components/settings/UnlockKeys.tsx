import { useEffect, useRef, useState } from "react";
import type { KeyPlaces } from "../../../shared/key-places";
import { KEYS_STILL_LOCKED, type KeyPart, UNLOCKING_KEYS, UNLOCK_KEYS_LABEL, keysLocked } from "../../key-places-format";
import { useStore } from "../../store/react";

/**
 * "Unlock keys" (issue 1154): asks the system keyring again for the keys it
 * did not give, which can bring up the system's own prompt, so nothing needs a
 * restart. `part` is the file of keys it is shown for, or none for all.
 */
function UnlockKeysButton({ part, onAnswer }: { part?: KeyPart; onAnswer: (places: KeyPlaces) => void }) {
	const store = useStore();
	const [asking, setAsking] = useState(false);
	const [failed, setFailed] = useState(false);
	const unlock = async () => {
		setAsking(true);
		setFailed(false);
		const places = await store.unlockKeys();
		setAsking(false);
		setFailed(places === null || keysLocked(places, part));
		if (places !== null) onAnswer(places);
	};
	return (
		<>
			<div className="button-row">
				<button type="button" className="button quiet" disabled={asking} onClick={() => void unlock()}>{asking ? UNLOCKING_KEYS : UNLOCK_KEYS_LABEL}</button>
			</div>
			{failed && <p className="field-error" role="alert">{KEYS_STILL_LOCKED}</p>}
		</>
	);
}

/** Unlock keys under the places in Settings, About, while the keyring does not give some of them. */
export function UnlockShownKeys({ places, onAnswer }: { places: KeyPlaces; onAnswer: (places: KeyPlaces) => void }) {
	return keysLocked(places) ? <UnlockKeysButton onAnswer={onAnswer} /> : null;
}

/**
 * Unlock keys beside a problem that locked keys may be the reason of: it asks
 * where the keys are whenever `problem` changes, and shows only while the
 * keyring does not give this part's. `onUnlocked` is called once it does.
 */
export function UnlockKeysFor({ part, problem, onUnlocked }: { part: KeyPart; problem: string | null; onUnlocked?: () => void }) {
	const store = useStore();
	const [locked, setLocked] = useState(false);
	const latest = useRef(0);
	useEffect(() => {
		const ask = ++latest.current;
		if (problem === null) return setLocked(false);
		void store.keyPlaces().then(places => {
			if (ask === latest.current) setLocked(places !== null && keysLocked(places, part));
		});
		return () => void (latest.current += 1);
	}, [store, part, problem]);

	if (!locked) return null;
	return (
		<UnlockKeysButton
			part={part}
			onAnswer={places => {
				if (keysLocked(places, part)) return;
				setLocked(false);
				onUnlocked?.();
			}}
		/>
	);
}
