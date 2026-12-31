import { type MouseEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ContainersList, type ContainersListProps } from "../../mainview/components/ContainersList";
import type { ContainerChoice } from "../../mainview/container-action-format";
import { type ContainerMenuSubject, type ContainersPanelModel, chooseFromContainerMenu } from "../../mainview/containers-format";
import type { Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { messageOf } from "../../shared/error-message";
import type { BrowserClipboard } from "../clipboard";
import { type Picked, actionSheet, menuRows, phoneContainersModel, pickedContainers } from "../containers-plan";
import { useBackCloses } from "../use-back-closes";
import type { ContainersState } from "../use-containers";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import { ActionRows } from "./ActionRows";
import { ActionSheet } from "./ActionSheet";
import { PullStrip } from "./parts";

export interface ContainersPanelProps {
	engine: PhoneEngine;
	/** The path of the repository's primary checkout. */
	repository: string;
	/** Its worktrees, in the order the Workspace list shows them. */
	worktrees: readonly Worktree[];
	containers: ContainersState;
	/** Whether this phone may remove, as Done and Discard may (Settings, Phone on the desktop). */
	removal: boolean;
	clipboard: BrowserClipboard | undefined;
}

/**
 * The sheets of the view: a line's menu, then the action picked from it. What
 * the window's store does for a menu is done here as a phone does it, and
 * nothing runs from a menu or a button: an action opens its sheet.
 */
function useContainerSheets(engine: PhoneEngine, repository: string, clipboard: BrowserClipboard | undefined) {
	const [menuOf, setMenuOf] = useState<ContainerMenuSubject | null>(null);
	const [picked, setPicked] = useState<{ of: Picked; choice: ContainerChoice | null } | null>(null);
	const [copied, setCopied] = useState<{ text: string; problem: boolean } | null>(null);
	useBackCloses(menuOf !== null || picked !== null, () => {
		setMenuOf(null);
		setPicked(null);
		return true;
	});
	/** Open the sheet of an action, reading its containers first when none are named. */
	const pick = (of: Picked) => {
		if ("containers" in of) return setPicked({ of, choice: pickedContainers(of, undefined) });
		const asked = { of, choice: null };
		setPicked(asked);
		const chosen = (choice: ContainerChoice) => setPicked(now => now === asked ? { of, choice } : now);
		engine.readContainers({ repository }).then(
			result => chosen(pickedContainers(of, result)),
			(error: unknown) => chosen({ ok: false, message: messageOf(error) }),
		);
	};
	const choose = (subject: ContainerMenuSubject, label: string) => {
		setMenuOf(null);
		setCopied(null);
		void chooseFromContainerMenu({
			openLink: async () => {},
			copyText: text => clipboard?.copy(text) ?? Promise.resolve(false),
			showToast: (text, problem = false) => setCopied({ text, problem }),
			openDialog: request => {
				if (request.kind === "container-action") pick({ action: request.action, target: request.target });
			},
			actOnContainers: async ({ action, containers }) => pick({ action, containers }),
		}, repository, subject, label);
	};
	const openMenu = (subject: ContainerMenuSubject) => {
		setCopied(null);
		setMenuOf(subject);
	};
	const clearCopied = () => setCopied(null);
	return { menuOf, setMenuOf, openMenu, picked, setPicked, copied, clearCopied, choose };
}

type ListProps = Pick<ContainersListProps, "menuOf" | "onMenu" | "onRun" | "onDismiss">;

/** The window's list, or one line that says why there is none. */
function Body({ model, failed, ...list }: ListProps & { model: ContainersPanelModel; failed: boolean }) {
	if (model.kind === "problem") return <p className="empty">{model.message}</p>;
	if (model.kind === "reading") return !failed && <p className="empty" data-loading="true">Reading the containers</p>;
	// No address opens on a phone, so nothing calls `onOpen`.
	return <ContainersList model={model} headingMore onOpen={() => {}} {...list} />;
}

/**
 * The Containers view (issue 1621): the window's own list. A menu is a sheet,
 * and every action shows its Docker command in a sheet before it runs, as a
 * phone has no tooltip to show it in.
 */
export function ContainersPanel({ engine, repository, worktrees, containers, removal, clipboard }: ContainersPanelProps) {
	const scroller = useRef<HTMLDivElement>(null);
	const { menuOf, setMenuOf, openMenu, picked, setPicked, copied, clearCopied, choose } = useContainerSheets(engine, repository, clipboard);
	const { pull, touch } = usePull(scroller, () => {
		clearCopied();
		containers.load();
	});
	useKeepPlace(scroller);
	useLayoutEffect(() => {
		if (scroller.current) scroller.current.scrollTop = containers.scrollTop.current;
	}, [containers.scrollTop]);
	const { read } = containers;
	const model = useMemo(
		() => phoneContainersModel(read.result?.answer, { worktrees, now: Date.now(), acting: containers.containerActions, problems: containers.containerProblems }),
		[read, worktrees, containers.containerActions, containers.containerProblems],
	);
	return (
		<>
			{copied !== null && <p className={copied.problem ? "repository-problem" : "empty"} role="status">{copied.text}</p>}
			<div ref={scroller} className="scroller containers-view" data-panel="containers" role="region" aria-label="Containers" onScroll={event => { containers.scrollTop.current = event.currentTarget.scrollTop; }} {...touch}>
				<PullStrip refreshing={read.reading && read.result !== null} pull={pull} />
				{read.problem !== null && <p className="repository-problem" role="alert">{read.problem}</p>}
				<Body model={model} failed={read.problem !== null} menuOf={menuOf?.name ?? null} onMenu={openMenu} onRun={choose} onDismiss={containers.dismiss} />
			</div>
			{menuOf !== null && <MenuSheet subject={menuOf} removal={removal} onChoose={label => choose(menuOf, label)} onClose={() => setMenuOf(null)} />}
			{picked !== null && (
				<ActionContainersSheet
					{...actionSheet(picked.of, picked.choice, worktrees, removal)}
					connected={containers.connected}
					onRun={chosen => {
						setPicked(null);
						containers.act(picked.of.action, chosen);
					}}
					onCancel={() => setPicked(null)}
				/>
			)}
		</>
	);
}

/** A container's or group's menu, as a sheet. */
function MenuSheet({ subject, removal, onChoose, onClose }: { subject: ContainerMenuSubject; removal: boolean; onChoose: (label: string) => void; onClose: () => void }) {
	const tapped = (event: MouseEvent) => {
		if (event.target === event.currentTarget) onClose();
	};
	// A line's first word on itself is its name, which the title says.
	const details = subject.details?.split("\n").slice(1).join("\n");
	return (
		<div className="sheet-backdrop" data-sheet="container-menu" onClick={tapped}>
			<div className="sheet" role="dialog" aria-label={`Actions for ${subject.label}`}>
				<h2 className="sheet-title">{subject.label}</h2>
				{details !== undefined && <p className="sheet-note containers-details">{details}</p>}
				<div className="sheet-rows">
					<ActionRows rows={menuRows(subject.entries, removal)} busy={false} onChoose={onChoose} />
				</div>
				<button type="button" className="button-second" data-action="cancel" onClick={onClose}>Cancel</button>
			</div>
		</div>
	);
}

type ActionContainersSheetProps = ReturnType<typeof actionSheet> & {
	connected: boolean;
	onRun: (containers: ReturnType<typeof actionSheet>["containers"]) => void;
	onCancel: () => void;
};

/** What an action runs and on what, before it runs. It closes on Run, and the rows say how it goes. */
function ActionContainersSheet({ title, notes, containers, command, blocker, runLabel, danger, connected, onRun, onCancel }: ActionContainersSheetProps) {
	const names = containers.length > 0 && (
		<ul className="removal-list" aria-label="Containers">
			{containers.map(({ id, name }) => <li key={id} className="removal-item"><span className="removal-name">{name}</span></li>)}
		</ul>
	);
	return (
		<ActionSheet
			name="containers" title={title} notes={notes} fields={names} command={command}
			blocker={connected ? blocker : "Not connected."} outcome={null} running={false} runLabel={runLabel} danger={danger}
			onRun={() => onRun(containers)} onCancel={onCancel}
		/>
	);
}
