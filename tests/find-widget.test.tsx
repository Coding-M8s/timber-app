import { describe, expect, test } from "bun:test";
import type { KeyboardEvent, ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FindWidget, type FindWidgetProps } from "../src/mainview/components/FindWidget";

/*
 * The find widget (issue 1661) as drawn: which fields, switches, and buttons
 * it has where a file can be replaced in, where it is only read, and where
 * there is no editor to select in.
 */

const nothing = () => {};

function props(change: Partial<FindWidgetProps> = {}): FindWidgetProps {
	return {
		label: "Search a.ts", field: null, query: "a", onQuery: nothing, onKey: nothing,
		switches: { caseSensitive: true, wholeWord: false, regex: false }, onSwitch: nothing,
		matches: "1 of 2", found: true, onStep: nothing, onClose: nothing,
		scope: { on: false, disabled: false, toggle: nothing },
		replace: { shown: true, onShow: nothing, value: "b", onChange: nothing, onKey: nothing, preserveCase: false, onPreserveCase: nothing, onOne: nothing, onAll: nothing, disabled: false },
		...change,
	};
}

/** The names of the widget's buttons. */
const names = (change: Partial<FindWidgetProps> = {}) => [...renderToStaticMarkup(<FindWidget {...props(change)} />).matchAll(/<button[^>]*?aria-label="([^"]+)"/g)].map(found => found[1]);

describe("the find widget", () => {
	test("has the switches in its fields and icon buttons beside them", () => {
		expect(names()).toEqual(["Hide replace", "Match case", "Whole word", "Use regular expression", "Previous match", "Next match", "Find in selection", "Close", "Preserve case", "Replace", "Replace all"]);
	});

	test("has no arrow or replace row where nothing can be replaced, and no selection button without an editor", () => {
		expect(names({ replace: null, scope: null })).toEqual(["Match case", "Whole word", "Use regular expression", "Previous match", "Next match", "Close"]);
	});

	test("Alt chords in a field turn its switches, and other keys go on to the field", () => {
		const turned: string[] = [];
		const passed: string[] = [];
		const all = props({
			onSwitch: (name, on) => turned.push(`${name} ${on}`),
			onKey: event => passed.push(event.key),
			scope: { on: false, disabled: false, toggle: () => turned.push("scope") },
		});
		all.replace!.onPreserveCase = on => turned.push(`preserveCase ${on}`);
		// The find field of the drawn widget: the input of the box the widget's second part makes.
		const widget = FindWidget(all) as ReactElement<{ children: ReactElement<{ children: ReactElement[] }> }>;
		const box = widget.props.children.props.children[1] as ReactElement<FindWidgetProps>;
		const input = (box.type as (given: FindWidgetProps) => ReactElement<{ children: ReactElement<{ onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void }>[] }>)(box.props).props.children[0]!;
		const press = (code: string, altKey = true) => input.props.onKeyDown({
			key: code, preventDefault: nothing, nativeEvent: { code, altKey, ctrlKey: false, metaKey: false, shiftKey: false },
		} as unknown as KeyboardEvent<HTMLInputElement>);
		for (const code of ["KeyC", "KeyW", "KeyR", "KeyP", "KeyL"]) press(code);
		press("Enter", false);
		expect(turned).toEqual(["caseSensitive false", "wholeWord true", "regex true", "preserveCase true", "scope"]);
		expect(passed).toEqual(["Enter"]);
	});
});
