import { describe, expect, test } from "bun:test";
import { type ReactElement, type ReactNode, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LandingFinishView, type LandingFinishViewProps } from "../src/mainview/components/LandingFinishDialog";
import { type FinishRow, finishCommands } from "../src/mainview/landing-finish";
import { landedCloseCommand } from "../src/shared/landing-finish";
import { describeDoneApply } from "../src/shared/timber-done";

/* The Finish merged branches dialog (issue 1552), drawn from its rows alone. */

const PULL = { number: 7, url: "https://github.com/example/app/pull/7" };
const row = (branch: string, change: Partial<FinishRow> = {}): FinishRow =>
	({ branch, kind: "landed", state: "ready", ticked: true, reason: null, worktree: `/w/${branch}`, removes: true, closes: null, note: null, ...change });
const ROWS = [
	row("a", { closes: { number: 12, url: "u" }, note: "A note." }),
	row("b", { ticked: false }),
	row("c", { state: "left", ticked: false, removes: false, reason: "It has commits the mass-merge did not have." }),
	row("own", { kind: "landing" }),
];

function view(change: Partial<LandingFinishViewProps> = {}): LandingFinishViewProps {
	return {
		repository: "app", pullRequest: PULL, rows: ROWS, loading: 0, previews: "preview command", runningSessions: () => 0,
		onTick: () => {}, onTickAll: () => {}, onRefresh: () => {}, onFinish: () => {}, onClose: () => {}, ...change,
	};
}

const draw = (change: Partial<LandingFinishViewProps> = {}) => renderToStaticMarkup(<LandingFinishView {...view(change)} />);
const submit = (markup: string) => markup.match(/<button[^>]*type="submit"[^>]*>|<button[^>]*class="[^"]*danger[^"]*"[^>]*>/)![0];

describe("the Finish merged branches view", () => {
	test("each branch with what would happen, and a left one with its reason and no box", () => {
		const markup = draw();
		expect(markup).toContain("Finish the merged branches of app");
		expect(markup).toContain("To finish (3)");
		expect(markup).toContain("Left alone (1)");
		expect(markup).toContain("Closes its pull request #12 with a comment that links #7.");
		expect(markup).toContain("A note.");
		expect(markup).toContain("It has commits the mass-merge did not have.");
		expect(markup).toContain("The mass-merge&#x27;s own worktree");
		expect(markup.match(/type="checkbox"/g)!.length).toBe(3);
		expect(markup).toContain("Finish 2 branches");
		expect(markup).toContain("preview command");
	});

	test("the commands shown are the closes and then the removals of the ticked rows", () => {
		const commands = finishCommands(ROWS, PULL);
		expect(commands).toBe([landedCloseCommand(12, PULL), describeDoneApply("/w/a"), describeDoneApply("/w/own")].join("\n"));
		expect(draw()).toContain(renderToStaticMarkup(<>{commands}</>));
	});

	test("Finish is off while a preview is loading and when nothing is ticked", () => {
		expect(submit(draw())).not.toContain("disabled");
		expect(submit(draw({ loading: 1 }))).toContain("disabled");
		expect(submit(draw({ rows: ROWS.map(one => ({ ...one, ticked: false })) }))).toContain("disabled");
	});

	test("unticking a box tells its branch", () => {
		const told: [string, boolean][] = [];
		const boxes: ((event: { target: { checked: boolean } }) => void)[] = [];
		// Walk the view's elements, running its own row components, to reach each box's handler without a window.
		const walk = (node: ReactNode): void => {
			if (Array.isArray(node)) return node.forEach(walk);
			if (!isValidElement(node)) return;
			const { type, props } = node as ReactElement<Record<string, unknown>>;
			if (typeof type === "function" && type.name === "ReadyRow") return walk((type as (given: unknown) => ReactNode)(props));
			if (props.type === "checkbox") boxes.push(props.onChange as (typeof boxes)[number]);
			walk(props.children as ReactNode);
		};
		walk(LandingFinishView(view({ onTick: (branch, ticked) => told.push([branch, ticked]) })));
		boxes[0]!({ target: { checked: false } });
		expect(told).toEqual([["a", false]]);
	});
});
