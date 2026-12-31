import { type ReactNode, type RefObject, type SubmitEvent, useEffect, useId, useRef, useState } from "react";
import type { SlackConnectStartResult } from "../../shared/slack";
import { SLACK_APPS_URL, SLACK_CONNECT_WORDS as WORDS, type SlackConnectShown, slackBasicInfoUrl, slackInstallUrl, slackStartShown, slackTokensProblem } from "../slack-format";
import { useAppState, useStore } from "../store/react";
import { useDialogDismiss, useShownModal } from "./dialog-dismiss";
import { focusFirstTextField } from "./OperationDialog";
import { UnlockKeysFor } from "./settings/UnlockKeys";


/** A pair of tokens as typed. Kept in this dialog only: never in the store, never in a toast or log. */
export interface Pair {
	first: string;
	second: string;
}

const EMPTY: Pair = { first: "", second: "" };

/** One token field: a password field, so the token is not shown or kept by the browser, with where it comes from. */
function TokenField({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (value: string) => void }) {
	const hintId = useId();
	return (
		<label className="field">
			<span className="field-label">{label}</span>
			<input
				className="field-input"
				type="password"
				value={value}
				spellCheck={false}
				autoComplete="off"
				aria-describedby={hint === undefined ? undefined : hintId}
				onChange={event => onChange(event.target.value)}
			/>
			{hint !== undefined && <span id={hintId} className="field-hint">{hint}</span>}
		</label>
	);
}

export interface SlackConnectViewProps {
	bot: string;
	/** A watch bot only posts: its app has a bot token and no app-level token. */
	watch: boolean;
	step: SlackConnectShown;
	config: Pair;
	tokens: Pair;
	running: boolean;
	/** Slack's reason the last step failed, or null. */
	failure: string | null;
	/** Shown under the failure: the button that unlocks the keys, when they are why. */
	unlock?: ReactNode;
	onConfig: (config: Pair) => void;
	onTokens: (tokens: Pair) => void;
	onSubmit: () => void;
	/** Open one of Slack's pages in the browser (`open-link`). */
	onOpen: (url: string) => void;
	onClose: () => void;
}

/** What Connect Slack shows for a given state. It holds no state of its own (see `SlackConnectDialog` below). */
/** The fields of the step shown, each with a button that opens the Slack page its tokens come from. */
function StepFields({ step, watch, config, tokens, onConfig, onTokens, onOpen }: Pick<SlackConnectViewProps, "step" | "watch" | "config" | "tokens" | "onConfig" | "onTokens" | "onOpen">) {
	const link = (label: string, url: string) => (
		<button type="button" className="button quiet slack-connect-link" onClick={() => onOpen(url)}>{label}</button>
	);
	switch (step.step) {
		case "starting":
			return <p className="dialog-note" role="status">{WORDS.starting}</p>;
		case "needs-config":
			return (
				<section className="slack-connect-step" aria-label="Step 1 of 3: your workspace">
					<p className="dialog-note">{WORDS.configIntro}</p>
					{link(WORDS.openApps, SLACK_APPS_URL)}
					<TokenField label={WORDS.configAccess} value={config.first} onChange={first => onConfig({ ...config, first })} />
					<TokenField label={WORDS.configRefresh} value={config.second} onChange={second => onConfig({ ...config, second })} />
				</section>
			);
		case "created":
			return (
				<section className="slack-connect-step" aria-label="Steps 2 and 3 of 3: install the app and paste its tokens">
					<p className="dialog-note">{createdIntro(step, watch)}</p>
					{link(WORDS.openSettings, step.settingsUrl)}
					<TokenField label={WORDS.botToken} hint={WORDS.botTokenWhere} value={tokens.first} onChange={first => onTokens({ ...tokens, first })} />
					{link(WORDS.openInstall, slackInstallUrl(step.settingsUrl))}
					{watch ? <p className="dialog-note">{WORDS.invite}</p> : (
						<>
							<TokenField label={WORDS.appToken} hint={WORDS.appTokenWhere} value={tokens.second} onChange={second => onTokens({ ...tokens, second })} />
							{link(WORDS.openBasicInfo, slackBasicInfoUrl(step.settingsUrl))}
						</>
					)}
				</section>
			);
	}
}

/** What the last step says: whether the page opened now, and how many tokens it asks for. */
function createdIntro(step: Extract<SlackConnectShown, { step: "created" }>, watch: boolean): string {
	if (watch) return (step.opened ? WORDS.createdWatchIntro : WORDS.resumeWatchIntro)(step.app);
	return (step.opened ? WORDS.createdIntro : WORDS.resumeIntro)(step.app);
}

/** The submit button's words for a step, or null for a step with nothing to send. */
const SUBMIT_LABELS: Readonly<Record<SlackConnectShown["step"], string | null>> = { starting: null, "needs-config": WORDS.createApp, created: WORDS.finish };

/** A new step, or the end of a request that disabled the fields, puts the keyboard in the step's first token field. */
function useStepFocus(fields: RefObject<HTMLFieldSetElement | null>, step: string, running: boolean): void {
	useEffect(() => {
		const shown = fields.current;
		if (running || shown === null || shown.contains(document.activeElement)) return;
		focusFirstTextField(shown.elements as unknown as Iterable<HTMLInputElement>);
	}, [step, running]);
}

/** Cancel, and the step's submit button: dimmed, with why, until both tokens are pasted. */
function ConnectButtons({ label, missing, running, onClose }: { label: string | null; /** Why the step cannot be sent yet, or null. */ missing: string | null; running: boolean; onClose: () => void }) {
	return (
		<footer className="dialog-foot">
			<div className="dialog-buttons">
				<button type="button" className="button quiet" disabled={running} onClick={onClose}>Cancel</button>
				{label !== null && (
					<button type="submit" className="button primary" aria-disabled={missing !== null || running} title={missing ?? undefined}>
						{running ? "Asking Slack" : label}
					</button>
				)}
			</div>
		</footer>
	);
}

export function SlackConnectView(props: SlackConnectViewProps) {
	const { bot, watch, step, config, tokens, running, failure, unlock, onSubmit, onClose } = props;
	const dialog = useRef<HTMLDialogElement>(null);
	const fields = useRef<HTMLFieldSetElement>(null);
	const titleId = useId();
	useShownModal(dialog);
	const dismiss = useDialogDismiss(() => {
		if (!running) onClose();
	}, { kind: "slack-connect", dialog, busy: running });
	useStepFocus(fields, step.step, running);
	const pair = step.step === "needs-config" ? config : tokens;
	const label = SUBMIT_LABELS[step.step];
	// The configuration tokens are two for every bot.
	const missing = slackTokensProblem(pair.first, pair.second, watch && step.step === "created");
	const ready = label !== null && missing === null;
	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (ready && !running) onSubmit();
	};

	return (
		<dialog ref={dialog} className="dialog slack-connect-dialog" aria-labelledby={titleId} data-slack-step={step.step} {...dismiss}>
			<form className="dialog-form" onSubmit={submit}>
				<header className="dialog-head">
					<h2 id={titleId} className="dialog-title">{WORDS.title(bot)}</h2>
				</header>
				<fieldset ref={fields} className="dialog-fields" disabled={running}><StepFields {...props} /></fieldset>
				{failure !== null && <p className="dialog-note slack-connect-failure" role="alert">{failure}</p>}
				{unlock}
				<ConnectButtons label={label} missing={missing} running={running} onClose={onClose} />
			</form>
		</dialog>
	);
}

/**
 * Connect Slack (issue 672): three steps, each opening Slack's page in the
 * browser. With no configuration token saved for the workspace, its access
 * and refresh tokens are pasted first; then Slack makes the bot's app and its
 * settings page opens; then the app is installed there and its Bot User
 * OAuth Token and an app-level token with `connections:write` are pasted.
 * An app made before is used again, so a bot that waits for its tokens goes
 * straight to the last step, without opening its page again. Slack's reason
 * shows on failure, and the step stays for a retry; a first start that fails
 * offers the configuration tokens, to start over. Cancel works throughout,
 * except while a step is sent. The tokens are passed to the engine and never
 * kept.
 */
export function SlackConnectDialog({ repository, bot }: { repository: string; bot: string }) {
	const store = useStore();
	const state = useAppState();
	// A bot whose app waits for its tokens goes on from them, without opening its page again; any other start makes or reuses the app now and opens it.
	const [resume] = useState(() => state.bots[repository]?.slack[bot]?.state === "connecting");
	const [watch] = useState(() => {
		const list = state.bots[repository]?.list;
		return list?.state === "listed" && list.bots.some(each => each.name === bot && each.settings?.slack?.mode === "watch");
	});
	const [step, setStep] = useState<SlackConnectShown>({ step: "starting" });
	const [config, setConfig] = useState<Pair>(EMPTY);
	const [tokens, setTokens] = useState<Pair>(EMPTY);
	const [running, setRunning] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const open = useRef(true);
	useEffect(() => {
		// Set again on every mount: React mounts twice in development.
		open.current = true;
		return () => {
			open.current = false;
		};
	}, []);
	const close = () => {
		// The tokens go with the dialog.
		setConfig(EMPTY);
		setTokens(EMPTY);
		store.closeDialog();
	};

	/** Show what a start answered (`slackStartShown`), unless the dialog was closed meanwhile. */
	const started = (result: SlackConnectStartResult, opening: boolean, first: boolean) => {
		if (!open.current) return;
		const shown = slackStartShown(result, opening, first);
		setFailure(shown.failure);
		if (shown.step !== null) setStep(shown.step);
		if (shown.open !== null) void store.openLink(shown.open);
	};

	const run = async (act: () => Promise<void>) => {
		setRunning(true);
		try {
			await act();
		} finally {
			if (open.current) setRunning(false);
		}
	};

	// Ask Slack once, as the dialog opens; Cancel works meanwhile. A start that fails offers the configuration tokens, to start over.
	useEffect(() => {
		// Only the answer for the mount that asked is shown: React mounts twice in development.
		let asked = true;
		void store.startSlackConnect(repository, bot).then(result => {
			if (asked) started(result, !resume, true);
		});
		return () => {
			asked = false;
		};
	}, [store, repository, bot]);

	/** The keyring gave the keys: start again, as the dialog did when it opened. */
	const startAgain = () => void run(async () => started(await store.startSlackConnect(repository, bot), !resume, true));
	const sendConfig = async () => {
		const result = await store.startSlackConnect(repository, bot, { configToken: config.first.trim(), refreshToken: config.second.trim() });
		if (result.outcome !== "failed") setConfig(EMPTY);
		started(result, true, false);
	};
	const sendTokens = async () => {
		const result = await store.finishSlackConnect(repository, bot, tokens.first.trim(), tokens.second.trim());
		if (!open.current) return;
		if (result.outcome === "failed") return setFailure(result.message);
		close();
		store.showToast(WORDS.commit(bot));
	};
	const submit = () => void run(step.step === "needs-config" ? sendConfig : sendTokens);

	return (
		<SlackConnectView
			bot={bot}
			watch={watch}
			step={step}
			config={config}
			tokens={tokens}
			running={running}
			failure={failure}
			unlock={<UnlockKeysFor part="slack" problem={failure} onUnlocked={startAgain} />}
			onConfig={next => {
				setConfig(next);
				setFailure(null);
			}}
			onTokens={next => {
				setTokens(next);
				setFailure(null);
			}}
			onSubmit={submit}
			onOpen={url => void store.openLink(url)}
			onClose={close}
		/>
	);
}
