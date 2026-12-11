/**
 * Browser only: the files of a drop (folders included) or of a file input,
 * with their paths, ready for SoundLibrary.add().
 */

/** Minimal shapes of the File and Directory Entry API (webkitGetAsEntry), which every current browser has. */
interface Entry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
}
interface FileEntry extends Entry {
  file(ok: (file: File) => void, fail: (error: unknown) => void): void;
}
interface DirectoryEntry extends Entry {
  createReader(): { readEntries(ok: (entries: Entry[]) => void, fail: (error: unknown) => void): void };
}

async function walk(entry: Entry, out: [string, File][]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((ok, fail) => (entry as FileEntry).file(ok, fail));
    out.push([entry.fullPath.replace(/^\/+/, '') || file.name, file]);
  } else if (entry.isDirectory) {
    const reader = (entry as DirectoryEntry).createReader();
    // readEntries returns at most 100 entries at a time: call it until it returns none.
    for (;;) {
      const batch = await new Promise<Entry[]>((ok, fail) => reader.readEntries(ok, fail));
      if (!batch.length) break;
      for (const child of batch) await walk(child, out);
    }
  }
}

/** The files of a drop, walking into dropped folders. */
export async function filesFromDrop(data: DataTransfer): Promise<[string, File][]> {
  const out: [string, File][] = [];
  const entries: Entry[] = [];
  const loose: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== 'file') continue;
    const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.();
    if (entry) entries.push(entry);
    else {
      const file = item.getAsFile();
      if (file) loose.push(file);
    }
  }
  if (!entries.length && !loose.length) loose.push(...Array.from(data.files ?? []));
  for (const entry of entries) await walk(entry, out);
  for (const file of loose) out.push([file.name, file]);
  return out;
}

/** The files of an <input type="file"> (with `webkitdirectory`, paths include the folder). */
export function filesFromInput(list: FileList | null): [string, File][] {
  return Array.from(list ?? []).map((f) => [(f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, f]);
}

/** Does this drag carry files (not text or a link)? */
export function dragHasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}
