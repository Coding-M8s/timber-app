# Keep a list of my computers (issue 1648)

- **Try:** on a Windows desktop, add two computers in Settings, Computers by their Connect a computer links, restart, and check both stay and say whether they are reachable with one turned off. Check that About, "Saved keys" says My computers is in the Credential Manager, and that Remove deletes the entries. Add a Windows computer from another one too.
- **Start at:** `src/bun/computers.ts`, `src/bun/computer-link.ts`
- **Tests that skip Windows:** `tests/settings-computers-browser.test.ts`, and the main process's run of `tests/engine-contract/suites/computers.ts`, as all of that engine's suites.
