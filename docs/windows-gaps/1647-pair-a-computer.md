# Pair a computer (issue 1647)

- **Try:** Connect a computer on a Windows desktop and pair a second machine with the copied link. Pair a Windows browser too, which should be named "Windows computer". Check Revoke and the Windows firewall. Issue 1651 is the trial between two computers.
- **Start at:** `src/mainview/components/ConnectPhoneDialog.tsx`, `src/phone/screens/ConfirmScreen.tsx`
- **Tests that skip Windows:** the new cases in `tests/settings-phone-browser.test.ts`, `tests/connect-phone-browser.test.ts`, and `tests/dialog-fit-browser.test.ts`.
