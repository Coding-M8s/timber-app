import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { describePhoneState, qrPath } from "../../phone-settings-format";
import { useStore } from "../../store/react";
import type { PairedPhone, PhoneBridgeStatus, PhoneOffer } from "../../../shared/phone/settings";

export interface PhoneSectionViewProps {
	status: PhoneBridgeStatus;
	/** The pairing link now on offer, or null before one is made. */
	offer: PhoneOffer | null;
	phones: readonly PairedPhone[];
	/** The moment "last seen" is told against. */
	now: number;
	/** What went wrong with the last action, in plain words, or null. */
	problem: string | null;
	onToggle: (enabled: boolean) => void;
	onCopyLink: () => void;
	onNewCode: () => void;
	onRevoke: (id: string) => void;
}

function QrCode({ link }: { link: string }) {
	const { path, size } = useMemo(() => qrPath(link), [link]);
	return (
		<svg className="phone-qr" role="img" aria-label="QR code to pair a phone" viewBox={`0 0 ${size} ${size}`} width="152" height="152" shapeRendering="crispEdges">
			<path d={path} fill="#000" />
		</svg>
	);
}

/** Settings, Phone as drawn from its data, so it can be tested without a window. Nothing here is saved with a Save: each action takes effect at once. */
export function PhoneSectionView({ status, offer, phones, now, problem, onToggle, onCopyLink, onNewCode, onRevoke }: PhoneSectionViewProps) {
	const titleId = useId();
	const switchId = useId();
	return (
		<section className="settings-section phone-section" aria-labelledby={titleId}>
			<header className="settings-section-head">
				<h3 id={titleId} className="settings-section-title">Phone</h3>
				<p className="settings-section-text">Watch and control worktrees, sessions, and agents from your phone on the same Wi-Fi.</p>
			</header>
			<div className="phone-switch">
				<label className="phone-switch-label" htmlFor={switchId}>
					<input id={switchId} type="checkbox" className="phone-checkbox" checked={status.enabled} onChange={event => onToggle(event.currentTarget.checked)} />
					<span>Let phones connect</span>
					{status.running && status.address !== null && <span className="phone-address mono">{status.address}</span>}
				</label>
				{status.problem !== null && <p className="field-error phone-problem">{status.problem}</p>}
			</div>
			{problem !== null && problem !== status.problem && <p className="field-error phone-problem" role="alert">{problem}</p>}
			{status.running && (
				<div className="phone-pair">
					{/* Black on white in every theme, so any phone camera reads it; the colors live here, beside the code, since the stylesheet has none of its own. */}
					<div className="phone-qr-tile" style={{ background: "#fff" }}>{offer !== null && <QrCode link={offer.link} />}</div>
					<div className="phone-pair-text">
						<h4 className="phone-subtitle">Pair a phone</h4>
						<p className="phone-copy">Open Timber on the phone and scan this code. It holds this desktop's key, so the phone only talks to this desktop. A new code is made for each phone.</p>
						{status.fingerprint !== null && (
							<div className="phone-key">
								<span className="phone-copy">This desktop's key</span>
								<span className="mono phone-fingerprint">{status.fingerprint}</span>
							</div>
						)}
						<div className="phone-buttons">
							<button type="button" className="phone-button" disabled={offer === null} onClick={onCopyLink}>Copy link</button>
							<button type="button" className="phone-button" onClick={onNewCode}>New code</button>
						</div>
					</div>
				</div>
			)}
			<div className="phone-paired">
				<h4 className="phone-subtitle">Paired phones</h4>
				{phones.length === 0
					? <p className="phone-copy">No phones paired yet.</p>
					: (
						<ul className="phone-list">
							{phones.map(phone => (
								<li key={phone.id} className="phone-row">
									<span className="phone-row-name">
										{phone.name}
										<span className="phone-row-state">{` · ${describePhoneState(phone, now)}`}</span>
									</span>
									<button type="button" className="phone-revoke" aria-label={`Revoke ${phone.name}`} onClick={() => onRevoke(phone.id)}>Revoke</button>
								</li>
							))}
						</ul>
					)}
			</div>
		</section>
	);
}

const NO_STATUS: PhoneBridgeStatus = { enabled: false, running: false, address: null, problem: null, fingerprint: null };

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

/**
 * Settings, Phone: whether phones may connect, the one-time pairing code, and
 * the paired phones. Each action goes through the store at once and an error
 * is shown in the section. A new code is asked for when the bridge runs and
 * none is on offer, when the one on offer runs out, when New code is pressed,
 * and when a phone pairs with it.
 */
export function PhoneSection() {
	const store = useStore();
	const [status, setStatus] = useState<PhoneBridgeStatus>(NO_STATUS);
	const [offer, setOffer] = useState<PhoneOffer | null>(null);
	const [phones, setPhones] = useState<PairedPhone[]>([]);
	const [problem, setProblem] = useState<string | null>(null);
	const [now, setNow] = useState(() => Date.now());
	const phoneCount = useRef(0);
	const asking = useRef(false);
	const alive = useRef(true);

	const whileAlive = (act: () => void) => {
		if (alive.current) act();
	};

	const newOffer = useCallback(async () => {
		if (asking.current) return;
		asking.current = true;
		try {
			const next = await store.newPhoneOffer();
			whileAlive(() => setOffer(next));
		} catch (error) {
			whileAlive(() => setProblem(`Could not make a pairing code: ${messageOf(error)}`));
		} finally {
			asking.current = false;
		}
	}, [store]);

	useEffect(() => {
		alive.current = true;
		void (async () => {
			const [nextStatus, nextPhones] = await Promise.all([store.phoneBridgeStatus(), store.listPhones()]);
			if (!alive.current) return;
			phoneCount.current = nextPhones.length;
			setStatus(nextStatus);
			setPhones(nextPhones);
		})();
		const stop = store.onPhonesChanged(next => {
			const more = next.length > phoneCount.current;
			phoneCount.current = next.length;
			setPhones(next);
			// The offer was used by the phone that just paired.
			if (more) void newOffer();
		});
		return () => {
			alive.current = false;
			stop();
		};
	}, [store, newOffer]);

	// An offer when the bridge runs and none is on offer, and a new one when it runs out.
	useEffect(() => {
		if (!status.running) {
			setOffer(null);
			return;
		}
		if (offer === null) {
			void newOffer();
			return;
		}
		const wait = Math.max(0, offer.expiresAt - Date.now());
		const timer = setTimeout(() => void newOffer(), wait);
		return () => clearTimeout(timer);
	}, [status.running, offer, newOffer]);

	// "last seen" ages while the section stays open.
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);

	const toggle = async (enabled: boolean) => {
		setProblem(null);
		const before = status;
		setStatus({ ...status, enabled });
		try {
			const next = await store.setPhoneBridge({ enabled });
			if (!alive.current) return;
			setStatus(next);
			// The status shows its own problem, so it is not set again here.
		} catch (error) {
			if (!alive.current) return;
			setStatus(before);
			setProblem(`Could not change the phone bridge: ${messageOf(error)}`);
		}
	};

	return (
		<PhoneSectionView
			status={status}
			offer={offer}
			phones={phones}
			now={now}
			problem={problem}
			onToggle={enabled => void toggle(enabled)}
			onCopyLink={() => {
				if (offer !== null) void store.copyText(offer.link);
			}}
			onNewCode={() => {
				setProblem(null);
				void newOffer();
			}}
			onRevoke={id => {
				setProblem(null);
				void (async () => {
					try {
						const left = await store.revokePhone({ id });
						if (!alive.current) return;
						phoneCount.current = left.length;
						setPhones(left);
					} catch (error) {
						if (alive.current) setProblem(`Could not revoke the phone: ${messageOf(error)}`);
					}
				})();
			}}
		/>
	);
}
