/** Sammelt Dateien aus einem Drop-Ereignis, auch aus abgelegten Ordnern (Entries-API, falls vorhanden). */
export async function collectFiles(dt: DataTransfer): Promise<File[]> {
  const items = Array.from(dt.items ?? []);
  const entries = items.map((i) =>
    typeof i.webkitGetAsEntry === 'function' ? i.webkitGetAsEntry() : null,
  );
  if (items.length === 0 || entries.some((e) => !e))
    return Array.from(dt.files);
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      out.push(
        await new Promise<File>((res, rej) =>
          (entry as FileSystemFileEntry).file(res, rej),
        ),
      );
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) =>
          reader.readEntries(res, rej),
        );
        if (batch.length === 0) break;
        for (const e of batch) await walk(e);
      }
    }
  };
  for (const e of entries) await walk(e as FileSystemEntry);
  return out;
}
