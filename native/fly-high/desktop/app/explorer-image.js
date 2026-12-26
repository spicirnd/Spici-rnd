const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { lstat } = require("node:fs/promises");
const path = require("node:path").win32;

// Never search by name or fall back to a previously attached file.
const selection = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type 'using System; using System.Runtime.InteropServices; public class Front { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); }'
$handle = [Front]::GetForegroundWindow().ToInt64()
$views = @((New-Object -ComObject Shell.Application).Windows() | Where-Object {
  $_.HWND -eq $handle -and [IO.Path]::GetFileName($_.FullName) -ieq 'explorer.exe'
})
if ($views.Count -ne 1) { exit 1 }
$items = $views[0].Document.SelectedItems()
if ($items.Count -ne 1 -or !$items.Item(0).IsFileSystem -or $items.Item(0).IsFolder) { exit 1 }
if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($items.Item(0).Path)).DriveType -ne 'Fixed') { exit 1 }
if ([Front]::GetForegroundWindow().ToInt64() -ne $handle) { exit 1 }
[Console]::Write($items.Item(0).Path)
`;
async function selected(signal) {
  const { stdout } = await promisify(execFile)(
    path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", selection],
    { windowsHide: true, timeout: 5000, signal },
  );
  return stdout;
}

async function recycleImage({ active, approve, trash, signal, select = selected, stat = lstat }) {
  const window = active();
  const invalid = "Select just one local image in the active File Explorer window.";
  const snapshot = async () => {
    signal.throwIfAborted();
    if (!window || active() !== window) throw Error(invalid);
    const file = await select(signal).catch(() => null);
    if (!file || !/^[a-z]:\\[^:\r\n]+\.(?:jpe?g|png|gif|bmp|webp|heic|avif|tiff?)$/i.test(file))
      throw Error(invalid);
    const info = await stat(file, { bigint: true });
    signal.throwIfAborted();
    if (!info.isFile() || !info.ino || active() !== window) throw Error(invalid);
    return { file, id: [info.dev, info.ino, info.ctimeNs, info.size].join(":") };
  };
  const first = await snapshot();
  if (!(await approve({ step: { action: "recycle_image", text: first.file }, kind: "delete", signal })))
    return "Cancelled. Image kept.";
  const next = await snapshot();
  signal.throwIfAborted();
  if (first.file !== next.file || first.id !== next.id || window !== active())
    throw Error("Selection changed. Image kept.");
  await trash(first.file);
  return "Moved to Recycle Bin: " + path.basename(first.file);
}
module.exports = { recycleImage };
