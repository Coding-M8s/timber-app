/**
 * npm's Windows launchers, as its cmd-shim writes them, for tests of the
 * program the app runs in their place (src/shared/windows-launcher.ts).
 * `target` is the path from the launcher's folder, with backslashes.
 */
/** The launchers npm 11.8 wrote for Claude Code 2.1.358 (an executable) and Gemini CLI 0.74.1 (a script run with Node.js), as they are, with CRLF line ends. */
const preamble = ["@ECHO off", "GOTO start", ":find_dp0", "SET dp0=%~dp0", "EXIT /b", ":start", "SETLOCAL", "CALL :find_dp0"];
export const npmExecutable = (target: string) => [...preamble, `"%dp0%\\${target}"   %*`, ""].join("\r\n");
export const npmScript = (target: string, program = "node") => [
	...preamble, "", `IF EXIST "%dp0%\\${program}.exe" (`, `  SET "_prog=%dp0%\\${program}.exe"`, ") ELSE (", `  SET "_prog=${program}"`, "  SET PATHEXT=%PATHEXT:;.JS;=;%", ")", "",
	`endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\${target}" %*`, "",
].join("\r\n");
