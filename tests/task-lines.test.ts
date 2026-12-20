import { describe, expect, test } from "bun:test";
import { STATUS_LIMITS, createStatusRecords } from "../src/shared/program-status";
import { reviewChildren } from "../src/shared/session-status";
import { STATUS_LINE_LIMIT } from "../src/shared/status-hooks";
import { STATUS_FILE_LINE_LIMIT, TASK_LINE_LIMIT, TASK_RECORDS_LIMIT, applyTaskLine, isTaskLine, parseStatusFileLine, parseTaskLine } from "../src/shared/task-lines";

const base64 = (text: string) => Buffer.from(text, "utf8").toString("base64");
const working = { id: "advisor-review", state: "working", kind: null, progress: null, app: null, title: null, message: null } as const;

describe("parseTaskLine", () => {
	test("reads a report of a path, by the rules of an OSC 7501 report", () => {
		expect(parseTaskLine("id=advisor-review:state=working")).toEqual({ task: working, text: "id=advisor-review:state=working" });
		expect(parseTaskLine(" state = blocked : id = review/tests : kind=permission:progress=40:app=agy : junk")?.task)
			.toEqual({ id: "review/tests", state: "blocked", kind: "permission", progress: 40, app: "agy", title: null, message: null });
		expect(parseTaskLine("id=a:state=done:state=error")?.task).toEqual({ ...working, id: "a", state: "error" });
		expect(parseTaskLine("id=final-review:state=clear")?.task).toEqual({ id: "final-review", state: "clear" });
	});

	test("reports only state: a title and a message are dropped, but one that breaks the rules drops the line", () => {
		expect(parseTaskLine(`id=a:state=working:title=${base64("Final review")}:msg=${base64("hello")}`)?.task).toEqual({ ...working, id: "a" });
		expect(parseTaskLine(`id=a:state=working:title=${base64("bad\u0007bell")}`)).toBeNull();
		expect(parseTaskLine(`id=a:state=working:msg=${base64("line\nbreak")}`)).toBeNull();
		expect(parseTaskLine("id=a:state=working:title=a")).toBeNull();
		// A malformed pair is skipped, as in a report.
		expect(parseTaskLine("id=a:state=working:title=not base64")?.task).toEqual({ ...working, id: "a" });
	});

	test("without a path, with a path that breaks the limits, or with a state it does not know, is no task line", () => {
		expect(parseTaskLine("state=working")).toBeNull();
		expect(parseTaskLine("state=clear")).toBeNull();
		expect(parseTaskLine("id=:state=working")).toBeNull();
		expect(parseTaskLine("id=a//b:state=working")).toBeNull();
		expect(parseTaskLine(`id=${"a".repeat(STATUS_LIMITS.idSegment + 1)}:state=working`)).toBeNull();
		expect(parseTaskLine(`id=${Array.from({ length: STATUS_LIMITS.idDepth + 1 }, () => "a").join("/")}:state=working`)).toBeNull();
		expect(parseTaskLine("id=a b:state=working")).toBeNull();
		expect(parseTaskLine("id=a:state=finished")).toBeNull();
		expect(parseTaskLine("id=a")).toBeNull();
		expect(parseTaskLine("id=a:state=working:app=has space")?.task).toEqual({ ...working, id: "a" });
		expect(parseTaskLine(`id=a:state=working:app=${"a".repeat(STATUS_LIMITS.app + 1)}`)).toBeNull();
		expect(parseTaskLine("")).toBeNull();
	});

	test("over its limit is dropped whole", () => {
		const line = "id=a:state=working:";
		expect(parseTaskLine(line + "x".repeat(TASK_LINE_LIMIT - line.length))).not.toBeNull();
		expect(parseTaskLine(line + "x".repeat(TASK_LINE_LIMIT - line.length + 1))).toBeNull();
		expect(STATUS_FILE_LINE_LIMIT).toBe(Math.max(STATUS_LINE_LIMIT, TASK_LINE_LIMIT));
	});
});

describe("parseStatusFileLine", () => {
	test("a line with an agent key is a hook's line only, as before; any other is read as a task line", () => {
		expect(parseStatusFileLine("agent=cursor:event=stop")).toEqual({ agent: "cursor", event: "stop" });
		// An agent key makes it a hook's line, so a path with it is never a task.
		expect(parseStatusFileLine("agent=cursor:id=a:state=working")).toBeNull();
		expect(parseStatusFileLine(" agent = cursor :event=stop:id=a:state=working")).toEqual({ agent: "cursor", event: "stop" });
		const task = parseStatusFileLine("id=a:state=working");
		expect(task !== null && isTaskLine(task)).toBe(true);
		expect(parseStatusFileLine("not a line")).toBeNull();
		// A hook's line keeps its own limit.
		expect(parseStatusFileLine(`agent=cursor:event=stop:${"x".repeat(STATUS_LINE_LIMIT)}`)).toBeNull();
	});
});

describe("applyTaskLine", () => {
	const task = (line: string) => parseTaskLine(line)!.task;

	test("sets, updates, and clears only its own task and its descendants, never the root", () => {
		const records = createStatusRecords({ root: { state: "working", kind: null, progress: null, app: "claude", title: null, message: null }, children: [] });
		const root = records.root();
		expect(applyTaskLine(records, task("id=review:state=working"))).toBe(true);
		expect(applyTaskLine(records, task("id=review/tests:state=working"))).toBe(true);
		expect(applyTaskLine(records, task("id=other:state=working"))).toBe(true);
		expect(applyTaskLine(records, task("id=review:state=working"))).toBe(false);
		expect(applyTaskLine(records, task("id=review:state=error"))).toBe(true);
		expect(records.children().map(child => [child.id, child.state])).toEqual([["other", "working"], ["review", "error"], ["review/tests", "working"]]);
		expect(applyTaskLine(records, task("id=other:state=done"))).toBe(true);
		expect(applyTaskLine(records, task("id=review:state=clear"))).toBe(true);
		expect(records.children().map(child => [child.id, child.state])).toEqual([["other", "done"]]);
		expect(applyTaskLine(records, task("id=review:state=clear"))).toBe(false);
		expect(records.root()).toEqual(root);
	});

	test("a running task whose path names a review gives the Reviewing mark, and stops when it is done", () => {
		const records = createStatusRecords();
		const reviewing = () => reviewChildren({ state: { kind: "running" }, children: records.children() }).map(child => child.id);
		applyTaskLine(records, task("id=advisor-review:state=working"));
		applyTaskLine(records, task("id=build:state=working"));
		expect(reviewing()).toEqual(["advisor-review"]);
		applyTaskLine(records, task("id=advisor-review:state=done"));
		expect(reviewing()).toEqual([]);
	});

	test("past half the records, a new path is dropped, so a flood never pushes out the root, and leaves room for the program's own", () => {
		const records = createStatusRecords({ root: { state: "working", kind: null, progress: null, app: "claude", title: null, message: null }, children: [] });
		for (let index = 0; index < STATUS_LIMITS.records + 50; index += 1) applyTaskLine(records, task(`id=t${index}:state=working`));
		expect(TASK_RECORDS_LIMIT).toBe(STATUS_LIMITS.records / 2);
		expect(records.size()).toBe(TASK_RECORDS_LIMIT);
		expect(records.root()?.app).toBe("claude");
		expect(applyTaskLine(records, task("id=new:state=working"))).toBe(false);
		// A known path still updates, and a clear makes room again.
		expect(applyTaskLine(records, task("id=t0:state=done"))).toBe(true);
		expect(applyTaskLine(records, task("id=t1:state=clear"))).toBe(true);
		expect(applyTaskLine(records, task("id=new:state=working"))).toBe(true);
		expect(records.root()?.app).toBe("claude");
		// The program's own children fill the rest before the root could go, as before task lines.
		for (let index = 0; index < STATUS_LIMITS.records - TASK_RECORDS_LIMIT; index += 1) {
			records.apply({ type: "report", report: { id: `sub/${index}`, state: "working", kind: null, progress: null, app: null, title: null, message: null } });
		}
		expect(records.size()).toBe(STATUS_LIMITS.records);
		expect(records.root()?.app).toBe("claude");
	});
});
