import { formatCheck } from "../../shared/phone/check";
import { ConnectionLogButton } from "./ConnectionLogScreen";
import { logo } from "./parts";

export interface CheckScreenProps {
	/** The digits to compare, or null before the computer answered. */
	check: string | null;
	/** Why asking did not work, or null while it goes on. */
	reason: string | null;
	onAgain: () => void;
	onCancel: () => void;
}

/** Shown while this phone asks the computer to allow it (issue 1224): the digits both screens show. */
export function CheckScreen({ check, reason, onAgain, onCancel }: CheckScreenProps) {
	return (
		<main className="screen confirm" data-screen="check">
			<img className="confirm-logo" src={logo} alt="Timber" />
			<h1>Press Allow on your computer</h1>
			{check === null
				? reason === null && <p className="check-note" role="status">Asking your computer…</p>
				: (
					<>
						<p className="check-code mono" data-field="check" role="status">{formatCheck(check)}</p>
						<p className="check-note">Continue only if your computer shows the same digits. If it shows others, press Don't allow there.</p>
					</>
				)}
			{reason !== null && <p className="field-error" role="alert">{reason}</p>}
			<div className="confirm-actions">
				{reason !== null && <button type="button" className="button-main" onClick={onAgain}>Connect again</button>}
				<div className="log-beside">
					<button type="button" className="button-second" onClick={onCancel}>Cancel</button>
					<ConnectionLogButton />
				</div>
			</div>
		</main>
	);
}
