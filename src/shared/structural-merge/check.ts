/**
 * A second look at a merge, from the four texts alone: nothing a side added or
 * removed may be lost, doubled, or moved. It knows nothing of how the merge was
 * made, so a fault there cannot hide itself here. Pure.
 */

import type { Tree } from "@lezer/common";
import { carriedComments } from "./carried";
import { matchLines } from "../../mainview/line-match";
import { changeOf, miscount, tallyTexts, type Change, type Tally } from "./check-count";
import { exitBesideAddition } from "./check-exits";
import { twoOutcomes } from "./check-expects";
import { changedAroundGuard } from "./check-guards";
import { outOfPlace } from "./check-scope";
import { addedTwice, doubledKey, hiddenName, listsOf, lostEntry, lostOrder, replaced, strayAttribute, untagged, unwrapped, type Four, type Lists } from "./check-lists";
import { boundTwice, goneName } from "./check-names";
import { renamesOfFour, squaredTitles } from "./check-renames";
import type { Unit } from "./outline";
import { tokensOf, type Token } from "./check-tokens";
import { readerOf, type Reader } from "./parse";

export interface MergeToCheck {
	path: string;
	base: string;
	ours: string;
	theirs: string;
	merged: string;
}

/** Why the merge is not to be trusted, or null when nothing is wrong with it. */
export function checkMerge({ path, base, ours, theirs, merged }: MergeToCheck, reader: Reader = readerOf(path)): string | null {
	const texts: Four<string> = [base, ours, theirs, merged];
	const { grammar } = reader;
	const outlines = texts.map(reader.outline);
	const sidesParse = outlines.slice(0, 3).every(outline => outline?.ok);
	const result = outlines[3];
	if (sidesParse && result && !result.ok) return `The merged file would not parse at line ${result.line}.`;
	// The trees of Markdown and HTML say little of their words, so the words of their text are counted.
	const trees = texts.map(text => grammar?.id === "markdown" || grammar?.id === "html" ? null : reader.tree(text)) as Four<Tree | null>;
	const places: Four<number[]> = [[], [], [], []];
	const tokens = texts.map((text, index) => tokensOf(text, trees[index]!, places[index])) as Four<Token[]>;
	const units = outlines.every(outline => outline?.ok) ? outlines.map(outline => outline?.ok ? outline.unit : { parts: [] }) as Four<Unit> : null;
	const comments = units && carriedComments([base, ours, theirs], [units[0], units[1], units[2]]);
	const stale = comments && staleComment(comments.reworded, merged);
	if (stale) return stale;
	const lists = units && listsByName(units.map(comments!.cut) as Four<Unit>);
	const words = () => lostWord(tokens, units ? squaredTitles(units) : new Set(), { texts, places });
	if (grammar?.id !== "code") return ofLists(lists, words) ?? (grammar?.id === "html" && lists ? addedTwice(lists) : null);
	return ofLists(lists, words, () => boundTwice(texts, trees as Four<Tree>))
		?? (lists && ofStatements(lists))
		?? goneName(tokens)
		?? changedAroundGuard(base, ours, theirs, trees[0]!)
		?? outOfPlace(texts, trees as Four<Tree>);
}

/** A comment one side reworded must stand once as reworded, and not as it was. */
function staleComment(reworded: readonly { was: string; now: string }[], merged: string): string | null {
	const found = reworded.find(({ was, now }) => merged.includes(was) || merged.split(now).length !== 2);
	return found ? `The merge would not hold the reworded comment "${found.now.slice(0, 60)}" in place of the old one.` : null;
}

/** What the lists and the words show, in the order they say most. */
function ofLists(lists: Four<Lists> | null, words: () => string | null, bound: () => string | null = () => null): string | null {
	if (!lists) return words() ?? bound();
	const plain = lists.map(untagged) as Four<Lists>;
	const filed = unwrapped(lists);
	return replaced(plain) ?? words() ?? lostEntry(filed) ?? lostOrder(filed.map(untagged) as Four<Lists>) ?? strayAttribute(lists) ?? bound() ?? doubledKey(plain) ?? hiddenName(plain);
}

/** What the statements both sides added do to each other. */
const ofStatements = (lists: Four<Lists>) => exitBesideAddition(lists) ?? twoOutcomes(lists);

/** The lists of the four files, a renamed test under the title base gave it. */
function listsByName(units: Four<Unit>): Four<Lists> {
	const renames = renamesOfFour(units);
	return units.map((unit, index) => listsOf(unit, renames[index]!)) as Four<Lists>;
}

/** Where the tokens of the four texts stand in them. */
interface Placed {
	texts: Four<string>;
	places: Four<number[]>;
}

/** The counted things of each line of a text; one that runs over lines is of its first. */
function thingsByLine(text: string, tokens: readonly Token[], places: readonly number[], counted: (token: Token) => boolean): string[][] {
	const lines: string[][] = text.split("\n").map(() => []);
	let line = 0;
	let end = text.indexOf("\n");
	tokens.forEach((token, index) => {
		while (end >= 0 && places[index]! > end) {
			line++;
			end = text.indexOf("\n", end + 1);
		}
		if (counted(token)) lines[line]!.push(token.text);
	});
	return lines;
}

/** What each side took out of base and put in, by Git's pairing of their lines. */
function changesOf(tokens: Four<Token[]>, { texts, places }: Placed, counted: (token: Token) => boolean): [Change, Change] {
	const things = [0, 1, 2].map(at => thingsByLine(texts[at]!, tokens[at]!, places[at]!, counted));
	const lines = [0, 1, 2].map(at => texts[at]!.split("\n"));
	return [changeOf(things[0]!, things[1]!, matchLines(lines[0]!, lines[1]!)), changeOf(things[0]!, things[2]!, matchLines(lines[0]!, lines[2]!))];
}

function lostWord(tokens: Four<Token[]>, titles: ReadonlySet<string>, placed: Placed): string | null {
	const counted = titles.size === 0 ? () => true : (token: Token) => !titles.has(token.text.slice(1, -1));
	const [base, ours, theirs, merged] = tokens.map(found => tallyTexts(found, counted)) as Four<Tally>;
	const found = miscount(base, ours, theirs, merged, () => changesOf(tokens, placed, counted));
	return found && `The merge would ${found.lost ? "lose" : "add or double"} "${found.thing.slice(0, 60)}".`;
}
