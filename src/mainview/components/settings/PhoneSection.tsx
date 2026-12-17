import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { describePhoneState, qrPath } from "../../phone-settings-format";
import { useStore } from "../../store/react";
import type { PairedPhone, PhoneBridgeStatus, PhoneOffer, PhonePermission, PhoneTrigger } from "../../../shared/phone/settings";

export interface PhoneSectionViewProps {
	status: PhoneBridgeStatus;
	/** The pairing link now on offer, or null before one is made. */
	offer: PhoneOffer | null;
	phones: readonly PairedPhone[];
	/** The moment "last seen" is told against. */
	now: number;
	/** What went wrong with the last action, in plain words, or null. */
	problem: string | null;
	/** What the last action did that is not a problem, such as a test sent, or null. */
	note?: string | null;
	/** Show the Wi-Fi link in the QR code and Copy link, though an https one is on offer. */
	useWifi?: boolean;
	onSwitchLink?: () => void;
	onToggle: (enabled: boolean) => void;
	onCopyLink: () => void;
	onNewCode: () => void;
	onRevoke: (id: string) => void;
	/** Notify phones for one trigger (an agent needs the person, an agent finishes, a terminal rings its bell), or stop. */
	onNotify: (trigger: PhoneTrigger, enabled: boolean) => void;
	/** Let phones do something they may not do until it is chosen, or stop. */
	onPermission: (permission: PhonePermission, enabled: boolean) => void;
	/** Send a test notification to a phone that has them on. */
	onTest: (id: string) => void;
}

/** The link the QR code and Copy link use: the https one when the offer has it, unless the Wi-Fi one is asked for. */
export function shownLink(offer: PhoneOffer, useWifi: boolean): string {
	return useWifi && offer.wifiLink !== null ? offer.wifiLink : offer.link;
}

function QrCode({ link }: { link: string }) {
	const { path, size } = useMemo(() => qrPath(link), [link]);
	return (
		<svg className="phone-qr" role="img" aria-label="QR code to pair a phone" viewBox={`0 0 ${size} ${size}`} width="152" height="152" shapeRendering="crispEdges">
			<path d={path} fill="#000" />
		</svg>
	);
}

function Addresses({ status }: { status: PhoneBridgeStatus }) {
	if (!status.running) return null;
	return (
		<>
			{status.secureAddress !== null && <span className="phone-address mono">{`https://${status.secureAddress}`}</span>}
			{status.address !== null && <span className="phone-address mono">{status.address}</span>}
		</>
	);
}

function SwitchRow({ status, onToggle }: Pick<PhoneSectionViewProps, "status" | "onToggle">) {
	const switchId = useId();
	return (
		<div className="phone-switch">
			<label className="phone-switch-label" htmlFor={switchId}>
				<input id={switchId} type="checkbox" className="phone-checkbox" checked={status.enabled} onChange={event => onToggle(event.currentTarget.checked)} />
				<span>Let phones connect</span>
				<Addresses status={status} />
			</label>
			{status.problem !== null && <p className="field-error phone-problem">{status.problem}</p>}
		</div>
	);
}

/** Each trigger's field in the status and its label, in the order Settings lists them. */
const NOTIFY_ROWS: readonly { trigger: PhoneTrigger; field: "notify" | "notifyDone" | "notifyBell"; label: string }[] = [
	{ trigger: "needs-you", field: "notify", label: "Notify phones when an agent needs you" },
	{ trigger: "done", field: "notifyDone", label: "Notify phones when an agent finishes" },
	{ trigger: "bell", field: "notifyBell", label: "Notify phones when a terminal rings its bell" },
];

/** One Notify phones check: its own switch, which needs Let phones connect. */
function NotifyCheck({ status, onNotify, row }: Pick<PhoneSectionViewProps, "status" | "onNotify"> & { row: typeof NOTIFY_ROWS[number] }) {
	const notifyId = useId();
	return (
		<label className="phone-switch-label" htmlFor={notifyId}>
			<input id={notifyId} type="checkbox" className="phone-checkbox" checked={status[row.field]} disabled={!status.enabled} onChange={event => onNotify(row.trigger, event.currentTarget.checked)} />
			<span>{row.label}</span>
		</label>
	);
}

/** Notify phones: three checks under Let phones connect, which they need, and what a phone does to turn its own notifications on. */
function NotifyRow({ status, onNotify }: Pick<PhoneSectionViewProps, "status" | "onNotify">) {
	return (
		<div className="phone-switch">
			{NOTIFY_ROWS.map(row => <NotifyCheck key={row.trigger} status={status} onNotify={onNotify} row={row} />)}
			<p className="phone-copy">A phone turns notifications on in its own Timber page, opened from the HTTPS address and added to the home screen.</p>
		</div>
	);
}

/** Each permission's label and what it lets a paired phone do, in the order Settings lists them. */
const PERMISSION_ROWS: readonly { permission: PhonePermission; label: string; copy: string }[] = [
	{ permission: "conflicts", label: "Let phones resolve merge conflicts", copy: "A paired phone can keep one side of a conflicted file, then continue or abort the merge or rebase." },
	{ permission: "edit", label: "Let phones edit files", copy: "A paired phone can change and save any text file of a listed worktree, ignored files such as .env included, but not Git's own files under .git." },
	{ permission: "repositories", label: "Allow adding and removing repositories from phones", copy: "A paired phone can browse the names of folders in your home folder, hidden ones left out, add a repository it finds there, and remove one from the list. It can open terminals in a repository it adds, so turn this on only for phones you trust." },
	{ permission: "removal", label: "Allow Done and Discard from phones", copy: "A paired phone can remove a worktree with Done, which deletes its folder, its local branch, and its uncommitted changes and ends its sessions, and throw changed files away with Discard. Each shows its command first." },
];

/** One thing phones may do once it is allowed here: its own switch, which needs Let phones connect. */
function PermissionRow({ status, onPermission, row }: Pick<PhoneSectionViewProps, "status" | "onPermission"> & { row: typeof PERMISSION_ROWS[number] }) {
	const permissionId = useId();
	return (
		<div className="phone-switch">
			<label className="phone-switch-label" htmlFor={permissionId}>
				<input id={permissionId} type="checkbox" className="phone-checkbox" checked={status.permissions[row.permission]} disabled={!status.enabled} onChange={event => onPermission(row.permission, event.currentTarget.checked)} />
				<span>{row.label}</span>
			</label>
			<p className="phone-copy">{row.copy}</p>
		</div>
	);
}

function Problems({ status, problem, note }: Pick<PhoneSectionViewProps, "status" | "problem" | "note">) {
	return (
		<>
			{status.running && status.secureProblem !== null && <p className="phone-copy phone-note">{status.secureProblem}</p>}
			{problem !== null && problem !== status.problem && <p className="field-error phone-problem" role="alert">{problem}</p>}
			{note != null && <p className="phone-copy phone-note" role="status">{note}</p>}
		</>
	);
}

/** What the pair panel and its buttons need; the optional ones may be passed as undefined. */
interface PairProps extends Pick<PhoneSectionViewProps, "status" | "offer" | "onCopyLink" | "onNewCode"> {
	useWifi: boolean;
	onSwitchLink: (() => void) | undefined;
}

function PairButtons({ status, offer, useWifi, onSwitchLink, onCopyLink, onNewCode }: PairProps) {
	const canSwitch = offer !== null && offer.wifiLink !== null && status.secureAddress !== null && onSwitchLink !== undefined;
	return (
		<div className="phone-buttons">
			<button type="button" className="phone-button" disabled={offer === null} onClick={onCopyLink}>Copy link</button>
			<button type="button" className="phone-button" onClick={onNewCode}>New code</button>
			{canSwitch && <button type="button" className="phone-button" onClick={onSwitchLink}>{useWifi ? "Use HTTPS address" : "Use Wi-Fi address"}</button>}
		</div>
	);
}

function PairPanel({ status, offer, useWifi, onSwitchLink, onCopyLink, onNewCode }: PairProps) {
	return (
		<div className="phone-pair">
			{/* Black on white in every theme, so any phone camera reads it; the colors live here, beside the code, since the stylesheet has none of its own. */}
			<div className="phone-qr-tile" style={{ background: "#fff" }}>{offer !== null && <QrCode link={shownLink(offer, useWifi)} />}</div>
			<div className="phone-pair-text">
				<h4 className="phone-subtitle">Pair a phone</h4>
				<p className="phone-copy">Open Timber on the phone and scan this code. It holds this desktop's key, so the phone only talks to this desktop. A new code is made for each phone.</p>
				{offer !== null && (
					<p className="phone-copy">Or type this code in the Timber app: <span className="mono phone-code">{offer.code}</span></p>
				)}
				{status.fingerprint !== null && (
					<div className="phone-key">
						<span className="phone-copy">This desktop's key</span>
						<span className="mono phone-fingerprint">{status.fingerprint}</span>
					</div>
				)}
				<PairButtons status={status} offer={offer} useWifi={useWifi} onSwitchLink={onSwitchLink} onCopyLink={onCopyLink} onNewCode={onNewCode} />
			</div>
		</div>
	);
}

function PairedPhones({ phones, now, onRevoke, onTest }: Pick<PhoneSectionViewProps, "phones" | "now" | "onRevoke" | "onTest">) {
	return (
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
									<span className="phone-row-state">{` · ${describePhoneState(phone, now)}${phone.push ? " · Notifications on" : ""}`}</span>
								</span>
								{phone.push && <button type="button" className="phone-button" aria-label={`Send test to ${phone.name}`} onClick={() => onTest(phone.id)}>Send test</button>}
								<button type="button" className="phone-revoke" aria-label={`Revoke ${phone.name}`} onClick={() => onRevoke(phone.id)}>Revoke</button>
							</li>
						))}
					</ul>
				)}
		</div>
	);
}

/** Settings, Phone as drawn from its data, so it can be tested without a window. Nothing here is saved with a Save: each action takes effect at once. */
export function PhoneSectionView({ status, offer, phones, now, problem, note = null, useWifi = false, onSwitchLink, onToggle, onCopyLink, onNewCode, onRevoke, onNotify, onPermission, onTest }: PhoneSectionViewProps) {
	const titleId = useId();
	return (
		<section className="settings-section phone-section" aria-labelledby={titleId}>
			<header className="settings-section-head">
				<h3 id={titleId} className="settings-section-title">Phone</h3>
				<p className="settings-section-text">Watch and control worktrees, sessions, and agents from your phone on the same Wi-Fi, or anywhere through Tailscale.</p>
			</header>
			<SwitchRow status={status} onToggle={onToggle} />
			<NotifyRow status={status} onNotify={onNotify} />
			{PERMISSION_ROWS.map(row => <PermissionRow key={row.permission} status={status} onPermission={onPermission} row={row} />)}
			<Problems status={status} problem={problem} note={note} />
			{status.running && <PairPanel status={status} offer={offer} useWifi={useWifi} onSwitchLink={onSwitchLink} onCopyLink={onCopyLink} onNewCode={onNewCode} />}
			<PairedPhones phones={phones} now={now} onRevoke={onRevoke} onTest={onTest} />
		</section>
	);
}

const NO_STATUS: PhoneBridgeStatus = { enabled: false, running: false, address: null, problem: null, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, removal: false } };

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

type AppStore = ReturnType<typeof useStore>;

/** The pairing code on offer, and asking for a new one. */
function useNewOffer(store: AppStore, alive: React.RefObject<boolean>, report: (problem: string) => void) {
	const [offer, setOffer] = useState<PhoneOffer | null>(null);
	const asking = useRef(false);

	const newOffer = useCallback(async () => {
		if (asking.current) return;
		asking.current = true;
		try {
			const next = await store.newPhoneOffer();
			if (alive.current) setOffer(next);
		} catch (error) {
			if (alive.current) report(`Could not make a pairing code: ${messageOf(error)}`);
		} finally {
			asking.current = false;
		}
	}, [store, alive, report]);

	return { offer, setOffer, newOffer };
}

/** An offer when the bridge runs and none is on offer, and a new one when it runs out. */
function useOfferLifecycle(running: boolean, offer: PhoneOffer | null, setOffer: (offer: PhoneOffer | null) => void, newOffer: () => Promise<void>) {
	useEffect(() => {
		if (!running) return setOffer(null);
		if (offer === null) return void newOffer();
		const timer = setTimeout(() => void newOffer(), Math.max(0, offer.expiresAt - Date.now()));
		return () => clearTimeout(timer);
	}, [running, offer, setOffer, newOffer]);
}

/** The bridge's status and the paired phones, read once and then kept as the main process says they change. */
function usePhoneData(store: AppStore, newOffer: () => Promise<void>, alive: React.RefObject<boolean>) {
	const [status, setStatus] = useState<PhoneBridgeStatus>(NO_STATUS);
	const [phones, setPhones] = useState<PairedPhone[]>([]);
	const [useWifi, setUseWifi] = useState(false);
	const phoneCount = useRef(0);
	const secureAddress = useRef<string | null>(null);

	useEffect(() => {
		alive.current = true;
		void (async () => {
			const [nextStatus, nextPhones] = await Promise.all([store.phoneBridgeStatus(), store.listPhones()]);
			if (!alive.current) return;
			phoneCount.current = nextPhones.length;
			secureAddress.current = nextStatus.secureAddress;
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
		// The https address came up, went, or changed: the offer on screen is of the other scheme, so ask for one again.
		const stopStatus = store.onPhoneStatusChanged(next => {
			const schemeChanged = next.secureAddress !== secureAddress.current;
			secureAddress.current = next.secureAddress;
			setStatus(next);
			if (next.secureAddress === null) setUseWifi(false);
			if (schemeChanged && next.running) void newOffer();
		});
		return () => {
			alive.current = false;
			stop();
			stopStatus();
		};
	}, [store, newOffer, alive]);

	return { status, setStatus, phones, setPhones, phoneCount, secureAddress, useWifi, setUseWifi };
}

/** What each button in the section does, and what it says afterwards. Each takes effect at once. */
function usePhoneActions(store: AppStore, data: ReturnType<typeof usePhoneData>, alive: React.RefObject<boolean>, newOffer: () => Promise<void>, offer: PhoneOffer | null, setProblem: (problem: string | null) => void) {
	const { status, setStatus, phones, setPhones, phoneCount, secureAddress, useWifi } = data;
	const [note, setNote] = useState<string | null>(null);

	/** Run an action: clear what the last one said, and say a failure in the section unless the section is gone. */
	const act = (failed: string, run: () => Promise<void>) => {
		setProblem(null);
		setNote(null);
		void run().catch(error => void (alive.current && setProblem(`${failed}: ${messageOf(error)}`)));
	};

	/** Show a status at once, and put the earlier one back, with the reason, when the main process refuses. */
	const change = (failed: string, shown: PhoneBridgeStatus, ask: () => Promise<PhoneBridgeStatus>) =>
		act(failed, async () => {
			setStatus(shown);
			try {
				const next = await ask();
				if (!alive.current) return;
				secureAddress.current = next.secureAddress;
				setStatus(next);
			} catch (error) {
				setStatus(status);
				throw error;
			}
		});

	return {
		note,
		onToggle: (enabled: boolean) => change("Could not change the phone bridge", { ...status, enabled }, () => store.setPhoneBridge({ enabled })),
		onNotify: (trigger: PhoneTrigger, enabled: boolean) => {
			const field = NOTIFY_ROWS.find(row => row.trigger === trigger)!.field;
			return change("Could not change phone notifications", { ...status, [field]: enabled }, () => store.setPhoneNotify({ trigger, enabled }));
		},
		onPermission: (permission: PhonePermission, enabled: boolean) =>
			change("Could not change what phones may do", { ...status, permissions: { ...status.permissions, [permission]: enabled } }, () => store.setPhonePermission({ permission, enabled })),
		onTest: (id: string) =>
			act("Could not send the test", async () => {
				await store.testPhoneNotify({ id });
				if (alive.current) setNote(`Test notification sent to ${phones.find(phone => phone.id === id)?.name ?? "the phone"}.`);
			}),
		onRevoke: (id: string) =>
			act("Could not revoke the phone", async () => {
				const left = await store.revokePhone({ id });
				if (!alive.current) return;
				phoneCount.current = left.length;
				setPhones(left);
			}),
		onNewCode: () => {
			setProblem(null);
			setNote(null);
			void newOffer();
		},
		onCopyLink: () => {
			if (offer !== null) void store.copyText(shownLink(offer, useWifi));
		},
	};
}

/**
 * Settings, Phone: whether phones may connect, the one-time pairing code, and
 * the paired phones. Each action goes through the store at once and an error
 * is shown in the section. A new code is asked for when the bridge runs and
 * none is on offer, when the one on offer runs out, when New code is pressed,
 * and when a phone pairs with it.
 */
export function PhoneSection() {
	const store = useStore();
	const [now, setNow] = useState(() => Date.now());
	const [problem, setProblem] = useState<string | null>(null);
	const alive = useRef(true);
	const { offer, setOffer, newOffer } = useNewOffer(store, alive, setProblem);
	const data = usePhoneData(store, newOffer, alive);
	useOfferLifecycle(data.status.running, offer, setOffer, newOffer);
	const actions = usePhoneActions(store, data, alive, newOffer, offer, setProblem);

	// "last seen" ages while the section stays open.
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);

	return (
		<PhoneSectionView
			status={data.status}
			offer={offer}
			phones={data.phones}
			now={now}
			problem={problem}
			note={actions.note}
			useWifi={data.useWifi}
			onSwitchLink={() => data.setUseWifi(wifi => !wifi)}
			onToggle={actions.onToggle}
			onNotify={actions.onNotify}
			onPermission={actions.onPermission}
			onTest={actions.onTest}
			onCopyLink={actions.onCopyLink}
			onNewCode={actions.onNewCode}
			onRevoke={actions.onRevoke}
		/>
	);
}
