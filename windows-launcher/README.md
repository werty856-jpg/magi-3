# MAGI-3 Windows Launcher (optional)

`Program.cs` is the small C# WinForms launcher used to ship MAGI-3 as a single `MAGI-3.exe`.
It extracts an embedded `payload.zip` into `%LOCALAPPDATA%\MAGI-3-App` on first run and on
version changes (keeping `magi-config.json` / `magi-history.json`), then starts the bundled
`node.exe server.js` and opens the browser.

## What it needs

- Windows + .NET Framework 4.x (`csc.exe` is included with Windows)
- A `payload.zip` containing the Next.js **standalone** build:
  - `node.exe` (portable Node.js runtime)
  - the output of `next build` with `output: "standalone"` (which includes `.next`, `node_modules`, `server.js`, `package.json`)
  - `.next/static` copied into `<standalone>/.next/static`
  - no `magi-config.json` / `magi-history.json` / `.env*` (do not ship secrets)

## Build

```bat
csc -nologo -target:winexe -codepage:65001 -optimize+ ^
    -out:MAGI-3.exe -win32icon:icon.ico ^
    -resource:app-payload.zip,payload.zip ^
    -r:System.Windows.Forms.dll -r:System.Drawing.dll -r:System.IO.Compression.dll ^
    Program.cs
```

> `icon.ico` is not included here — supply any `.ico` or drop `-win32icon`.

## How it behaves

- First run: extracts `payload.zip` to `%LOCALAPPDATA%\MAGI-3-App` (a few seconds), starts
  `node.exe server.js` on `127.0.0.1:3000`, opens the browser.
- Subsequent runs (same version): skips extraction.
- New version: replaces program files while keeping `magi-config.json` and `magi-history.json`.
- Closing the launcher window stops the Node server.
- The launcher starts Edge / Chrome with `--autoplay-policy=no-user-gesture-required` when
  available so the boot self-check sounds can play without a prior click.
