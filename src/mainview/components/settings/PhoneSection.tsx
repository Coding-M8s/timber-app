import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { PHONE_GROUPS, describePhoneState, qrPath } from "../../phone-settings-format";
import { useStore } from "../../store/react";
import type { SavedPhoneReport } from "../../../shared/phone/reports";
import type { PairedPhone, PhoneBridgeStatus, PhoneOffer, PhonePermission, PhoneTrigger } from "../../../shared/phone/settings";
import { SettingsCard, SettingsGroup, SettingsPage, SettingsRows } from "./SettingsSection";
import { UnlockKeysFor } from "./UnlockKeys";

export interface PhoneSectionViewProps {
	status: PhoneBridgeStatus;
	/** The pairing link now on offer, or null before one is made. */
	offer: PhoneOffer | null;
	phones: readonly PairedPhone[];
	/** The problem reports phones sent, the newest first. */
	reports: readonly SavedPhoneReport[];
	onCopyPath: (path: string) => void;
	/** The moment "last seen" is told against. */
	now: number;
	/** What went wrong with the last action, in plain words, or null. */
	problem: string | null;
	/** Shown under what went wrong: the button that unlocks the keys, when they are why. */
	unlock?: ReactNode;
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

/** Where a phone reaches this desktop while the bridge runs: the https address, then the Wi-Fi one. */
function Addresses({ id, status }: { id: string; status: PhoneBridgeStatus }) {
	if (!status.running) return null;
	return (
		<div id={id} className="phone-lines">
			{status.secureAddress !== null && <span className="field-hint mono">{`https://${status.secureAddress}`}</span>}
			{status.address !== null && <span className="field-hint mono">{status.address}</span>}
		</div>
	);
}

/**
 * The one place the section says what went wrong: why the bridge does not
 * run, and how the last action failed. The buttons that can fail sit further
 * down, so a new failure brings this into view. That includes a code that
 * could not be renewed when it ran out, which nobody pressed: it is rare and
 * told once. The keyboard stays on the button that was pressed.
 */
function Problems({ bridgeProblemId, status, problem, unlock }: Pick<PhoneSectionViewProps, "status" | "problem" | "unlock"> & { bridgeProblemId: string }) {
	const place = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (problem !== null) place.current?.scrollIntoView({ block: "nearest" });
	}, [problem]);
	if (status.problem === null && problem === null) return null;
	return (
		<div ref={place} className="phone-lines">
			{status.problem !== null && <p id={bridgeProblemId} className="field-error">{status.problem}</p>}
			{problem !== null && problem !== status.problem && <p className="field-error" role="alert">{problem}</p>}
			{unlock}
		</div>
	);
}

/** Connection: the switch, the addresses, and what went wrong, in one row of the panel. */
function ConnectionGroup({ status, problem, unlock, onToggle }: Pick<PhoneSectionViewProps, "status" | "problem" | "unlock" | "onToggle">) {
	const bridgeProblemId = useId();
	const addressesId = useId();
	const describedBy = [status.running ? addressesId : null, status.problem === null ? null : bridgeProblemId].filter(id => id !== null).join(" ");
	return (
		<SettingsGroup title={PHONE_GROUPS.connection}>
			<SettingsRows>
				<div className="field">
					<label className="check">
						<input type="checkbox" role="switch" checked={status.enabled} aria-describedby={describedBy === "" ? undefined : describedBy} onChange={event => onToggle(event.currentTarget.checked)} />
						<span className="check-text">Let phones connect</span>
					</label>
					<Addresses id={addressesId} status={status} />
					{status.running && status.secureProblem !== null && <span className="field-hint">{status.secureProblem}</span>}
					<Problems bridgeProblemId={bridgeProblemId} status={status} problem={problem} unlock={unlock} />
				</div>
			</SettingsRows>
		</SettingsGroup>
	);
}

/** Each trigger's field in the status and its label, in the order Settings lists them. */
const NOTIFY_ROWS: readonly { trigger: PhoneTrigger; field: "notify" | "notifyDone" | "notifyBell"; label: string }[] = [
	{ trigger: "needs-you", field: "notify", label: "Notify phones when an agent needs you" },
	{ trigger: "done", field: "notifyDone", label: "Notify phones when an agent finishes" },
	{ trigger: "bell", field: "notifyBell", label: "Notify phones when a terminal rings its bell" },
];

/** One switch that needs Let phones connect, with its hint when it has one. */
function PhoneSwitch({ label, hint, checked, enabled, onChange }: { label: string; hint?: string; checked: boolean; enabled: boolean; onChange: (checked: boolean) => void }) {
	const hintId = useId();
	return (
		<div className="field">
			<label className="check">
				<input type="checkbox" role="switch" checked={checked} disabled={!enabled} aria-describedby={hint === undefined ? undefined : hintId} onChange={event => onChange(event.currentTarget.checked)} />
				<span className="check-text">{label}</span>
			</label>
			{hint !== undefined && <span id={hintId} className="field-hint">{hint}</span>}
		</div>
	);
}

/** Phone notifications: a switch per trigger, and what a phone does to turn its own notifications on. */
function NotifyGroup({ status, onNotify }: Pick<PhoneSectionViewProps, "status" | "onNotify">) {
	return (
		<SettingsGroup title={PHONE_GROUPS.notifications} description="These need Let phones connect. A phone turns notifications on in its own Timber page, opened from the HTTPS address and added to the home screen.">
			<SettingsRows>
				{NOTIFY_ROWS.map(row => <PhoneSwitch key={row.trigger} label={row.label} checked={status[row.field]} enabled={status.enabled} onChange={checked => onNotify(row.trigger, checked)} />)}
			</SettingsRows>
		</SettingsGroup>
	);
}

/** Each permission's label and what it lets a paired phone do, in the order Settings lists them. */
const PERMISSION_ROWS: readonly { permission: PhonePermission; label: string; copy: string }[] = [
	{ permission: "conflicts", label: "Let phones resolve merge conflicts", copy: "A paired phone can keep one side of a conflicted file, then continue or abort the merge or rebase." },
	{ permission: "edit", label: "Let phones edit files", copy: "A paired phone can change and save any text file of a listed worktree, ignored files such as .env included, but not Git's own files under .git." },
	{ permission: "repositories", label: "Allow adding and removing repositories from phones", copy: "A paired phone can browse the names of folders in your home folder, hidden ones left out, add a repository it finds there, and remove one from the list. It can open terminals in a repository it adds, so turn this on only for phones you trust." },
	{ permission: "issues", label: "Allow making and changing issues from phones", copy: "A paired phone can make an issue, comment on one, and assign one, in the repository's tracker and as you. Each shows its command first. Moving an issue needs no permission." },
	{ permission: "wake", label: "Allow waking sleeping sessions from phones", copy: "A worktree's sleeping sessions show on a paired phone, which can start one again as Start does here, an agent back in its conversation. Each shows its command first." },
	{ permission: "removal", label: "Allow Done and Discard from phones", copy: "A paired phone can remove a worktree with Done, which deletes its folder, its local branch, and its uncommitted changes and ends its sessions, and throw changed files away with Discard. Each shows its command first." },
];

/** What phones may do once it is allowed here: a switch per permission. */
function PermissionsGroup({ status, onPermission }: Pick<PhoneSectionViewProps, "status" | "onPermission">) {
	return (
		<SettingsGroup title={PHONE_GROUPS.permissions} description="These need Let phones connect. Each is off until you allow it.">
			<SettingsRows>
				{PERMISSION_ROWS.map(row => <PhoneSwitch key={row.permission} label={row.label} hint={row.copy} checked={status.permissions[row.permission]} enabled={status.enabled} onChange={checked => onPermission(row.permission, checked)} />)}
			</SettingsRows>
		</SettingsGroup>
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
		<div className="button-row">
			<button type="button" className="button quiet" disabled={offer === null} onClick={onCopyLink}>Copy link</button>
			<button type="button" className="button quiet" onClick={onNewCode}>New code</button>
			{canSwitch && <button type="button" className="button quiet" onClick={onSwitchLink}>{useWifi ? "Use HTTPS address" : "Use Wi-Fi address"}</button>}
		</div>
	);
}

function PairGroup({ status, offer, useWifi, onSwitchLink, onCopyLink, onNewCode }: PairProps) {
	return (
		<SettingsGroup title={PHONE_GROUPS.pair} description="Open Timber on the phone and scan this code. A new code is made for each phone.">
			<SettingsRows>
				<div className="phone-pair">
					{/* Black on white in every theme, so any phone camera reads it; the colors live here, beside the code, since the stylesheet has none of its own. */}
					<div className="phone-qr-tile" style={{ background: "#fff" }}>{offer !== null && <QrCode link={shownLink(offer, useWifi)} />}</div>
					<div className="phone-pair-text">
						{offer !== null && (
							<p className="phone-pair-line">Or type this code in the Timber app: <span className="mono phone-code">{offer.code}</span></p>
						)}
						{status.fingerprint !== null && (
							<div className="phone-key">
								<p className="phone-pair-line">This desktop's key: <span className="mono">{status.fingerprint}</span></p>
								<p className="field-hint">The code holds this key, so the phone only talks to this desktop.</p>
							</div>
						)}
						<PairButtons status={status} offer={offer} useWifi={useWifi} onSwitchLink={onSwitchLink} onCopyLink={onCopyLink} onNewCode={onNewCode} />
					</div>
				</div>
			</SettingsRows>
		</SettingsGroup>
	);
}

/** One paired phone in a card: its name and buttons, then whether it is connected. */
function PhoneCard({ phone, now, onRevoke, onTest }: Pick<PhoneSectionViewProps, "now" | "onRevoke" | "onTest"> & { phone: PairedPhone }) {
	return (
		<SettingsCard
			fields={(
				<div className="phone-card-line">
					<h5 className="settings-card-title">{phone.name}</h5>
					<div className="button-row">
						{phone.push && <button type="button" className="button quiet" aria-label={`Send test to ${phone.name}`} onClick={() => onTest(phone.id)}>Send test</button>}
						<button type="button" className="button danger" aria-label={`Revoke ${phone.name}`} onClick={() => onRevoke(phone.id)}>Revoke</button>
					</div>
				</div>
			)}
			status={<p className="field-hint">{`${describePhoneState(phone, now)}${phone.push ? " · Notifications on" : ""}`}</p>}
		/>
	);
}

function PairedPhones({ phones, now, note, onRevoke, onTest }: Pick<PhoneSectionViewProps, "phones" | "now" | "note" | "onRevoke" | "onTest">) {
	return (
		<SettingsGroup title={PHONE_GROUPS.paired}>
			{phones.length === 0
				? <p className="settings-group-text">No phones paired yet.</p>
				: (
					<ul className="settings-cards" aria-label={PHONE_GROUPS.paired}>
						{phones.map(phone => <PhoneCard key={phone.id} phone={phone} now={now} onRevoke={onRevoke} onTest={onTest} />)}
					</ul>
				)}
			{note != null && <p className="settings-group-text" role="status">{note}</p>}
		</SettingsGroup>
	);
}

/** The problem reports phones sent (issue 1188): each says who and when, what went wrong, and gives its file's path for an agent. */
function ProblemReports({ reports, onCopyPath }: Pick<PhoneSectionViewProps, "reports" | "onCopyPath">) {
	return (
		<SettingsGroup title={PHONE_GROUPS.reports} description="Sent with Report a problem on a phone: what its page saw, as a file an agent can read.">
			{reports.length === 0
				? <p className="settings-group-text">No reports yet.</p>
				: (
					<ul className="settings-cards" aria-label={PHONE_GROUPS.reports}>
						{reports.map(report => <ReportCard key={report.id} report={report} onCopyPath={onCopyPath} />)}
					</ul>
				)}
		</SettingsGroup>
	);
}

/** One report: its line, then who sent it and when, and its path with Copy path. */
function ReportCard({ report, onCopyPath }: { report: SavedPhoneReport; onCopyPath: (path: string) => void }) {
	const line = report.note === "" ? "No description" : report.note;
	const when = new Date(report.at).toLocaleString();
	return (
		<SettingsCard
			fields={(
				<div className="phone-card-line">
					<h5 className="settings-card-title">{line}</h5>
					<div className="button-row">
						<button type="button" className="button quiet" aria-label={`Copy path of the report from ${report.phone}, ${when}`} onClick={() => onCopyPath(report.path)}>Copy path</button>
					</div>
				</div>
			)}
			status={(
				<div className="phone-lines">
					<p className="field-hint">{`${report.phone} · ${when}${report.screenshot ? " · Screenshot" : ""}`}</p>
					<p className="field-hint mono">{report.path}</p>
				</div>
			)}
		/>
	);
}

/** Settings, Phone as drawn from its data, so it can be tested without a window. Nothing here is saved with a Save: each action takes effect at once. */
export function PhoneSectionView({ status, offer, phones, reports, onCopyPath, now, problem, unlock, note = null, useWifi = false, onSwitchLink, onToggle, onCopyLink, onNewCode, onRevoke, onNotify, onPermission, onTest }: PhoneSectionViewProps) {
	return (
		<SettingsPage title="Phone" description="Watch and control worktrees, sessions, and agents from your phone on the same Wi-Fi, or anywhere through Tailscale.">
			<ConnectionGroup status={status} problem={problem} unlock={unlock} onToggle={onToggle} />
			{status.running && <PairGroup status={status} offer={offer} useWifi={useWifi} onSwitchLink={onSwitchLink} onCopyLink={onCopyLink} onNewCode={onNewCode} />}
			<PairedPhones phones={phones} now={now} note={note} onRevoke={onRevoke} onTest={onTest} />
			<ProblemReports reports={reports} onCopyPath={onCopyPath} />
			<NotifyGroup status={status} onNotify={onNotify} />
			<PermissionsGroup status={status} onPermission={onPermission} />
		</SettingsPage>
	);
}

const NO_STATUS: PhoneBridgeStatus = { enabled: false, running: false, address: null, problem: null, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, wake: false, removal: false } };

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

/** The saved reports, read once and then kept as the main process says they change. */
function usePhoneReports(store: AppStore) {
	const [reports, setReports] = useState<SavedPhoneReport[]>([]);
	useEffect(() => {
		let shown = true;
		void store.listPhoneReports().then(next => void (shown && setReports(next)));
		const stop = store.onPhoneReportsChanged(setReports);
		return () => {
			shown = false;
			stop();
		};
	}, [store]);
	return reports;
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
 * is shown in Connection. A new code is asked for when the bridge runs and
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
	const reports = usePhoneReports(store);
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
			reports={reports}
			onCopyPath={path => void store.copyText(path)}
			now={now}
			problem={problem}
			unlock={<UnlockKeysFor part="phone" problem={data.status.problem} />}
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
