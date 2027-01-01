import {
  WORKFLOW_ARTIFACT_SET_MAX_BYTES,
  WORKFLOW_ARTIFACT_SET_MAX_FILES,
  WORKFLOW_MANUAL_UPLOAD_FILE_MAX_BYTES,
  WORKFLOW_MANUAL_UPLOAD_TOTAL_MAX_BYTES,
  type WorkflowManualUpload,
} from "./api-schema.js";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath, mkdtemp, rm } from "node:fs/promises";
import { join, resolve, isAbsolute } from "node:path";
import { requireWorkflowCapacity } from "./workflow/storage-capacity.js";
const MAX_BYTES = WORKFLOW_ARTIFACT_SET_MAX_BYTES;
export type WorkflowArtifact = { path: string; size: number; sha256: string; snapshotPath: string };
export function validArtifactPath(path: string) {
  return (
    !!path &&
    !isAbsolute(path) &&
    !path.includes("\\") &&
    !path.includes("\0") &&
    path.split("/").every((p) => p !== "" && p !== "." && p !== "..")
  );
}
export async function captureWorkflowArtifacts(
  sourceDir: string,
  destinationDir: string,
  paths: string[],
): Promise<WorkflowArtifact[]> {
  if (!paths.length) return [];
  if (
    paths.length > WORKFLOW_ARTIFACT_SET_MAX_FILES ||
    new Set(paths).size !== paths.length ||
    paths.some((p) => !validArtifactPath(p))
  )
    throw Error("Invalid declared artifact paths");
  const source = await realpath(sourceDir),
    destination = await realpath(destinationDir);
  const bundle = await mkdtemp(join(destination, "capture-"));
  const result: WorkflowArtifact[] = [];
  let total = 0;
  try {
    for (const [index, path] of paths.entries()) {
      const absolute = resolve(source, path);
      if ((await realpath(absolute)) !== absolute)
        throw Error("Artifact may not resolve through a symbolic link");
      const input = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const stat = await input.stat();
        if (!stat.isFile() || stat.size > MAX_BYTES - total)
          throw Error("Declared artifact is not a regular file or exceeds the 128 MiB set limit");
        await requireWorkflowCapacity(destination, stat.size);
        const snapshotPath = join(bundle, String(index));
        const output = await open(snapshotPath, "wx", 0o400);
        const hash = createHash("sha256");
        let size = 0;
        try {
          const buffer = Buffer.alloc(256 * 1024);
          for (;;) {
            const { bytesRead } = await input.read(buffer, 0, buffer.length, null);
            if (!bytesRead) break;
            size += bytesRead;
            total += bytesRead;
            if (total > MAX_BYTES) throw Error("Artifact set exceeds 128 MiB");
            const chunk = buffer.subarray(0, bytesRead);
            hash.update(chunk);
            let offset = 0;
            while (offset < bytesRead) {
              const w = await output.write(chunk, offset, bytesRead - offset, null);
              if (!w.bytesWritten) throw Error("Incomplete artifact copy");
              offset += w.bytesWritten;
            }
          }
          await output.sync();
        } finally {
          await output.close();
        }
        const after = await input.stat();
        if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || size !== stat.size)
          throw Error("Artifact changed during capture");
        result.push({ path, size, sha256: hash.digest("hex"), snapshotPath });
      } finally {
        await input.close();
      }
    }
    return result;
  } catch (error) {
    await rm(bundle, { recursive: true, force: true });
    throw error;
  }
}
export async function verifyWorkflowArtifacts(artifacts: WorkflowArtifact[]) {
  for (const a of artifacts) {
    if ((await realpath(a.snapshotPath)) !== a.snapshotPath)
      throw Error("Artifact snapshot path changed");
    const file = await open(a.snapshotPath, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size !== a.size || stat.size > MAX_BYTES)
        throw Error("Artifact snapshot size changed");
      const hash = createHash("sha256");
      const buffer = Buffer.alloc(256 * 1024);
      let size = 0;
      for (;;) {
        const { bytesRead } = await file.read(buffer, 0, buffer.length, null);
        if (!bytesRead) break;
        size += bytesRead;
        if (size > a.size) throw Error("Artifact changed");
        hash.update(buffer.subarray(0, bytesRead));
      }
      if (size !== a.size || hash.digest("hex") !== a.sha256)
        throw Error("Artifact snapshot digest changed");
    } finally {
      await file.close();
    }
  }
}

// User-selected files use the existing encrypted Relay request. Store bytes only as an attempt-scoped immutable snapshot,
// never overwrite the project files. The declared logical path is not trusted as a storage path.
export async function captureManualUploads(
  destinationDir: string,
  paths: string[],
  uploads: WorkflowManualUpload[],
): Promise<WorkflowArtifact[]> {
  if (
    !paths.length ||
    paths.length !== uploads.length ||
    new Set(uploads.map((x) => x.path)).size !== paths.length ||
    !paths.every((p) => validArtifactPath(p) && uploads.some((u) => u.path === p))
  )
    throw Error("Upload every declared file exactly once.");
  let total = 0;
  const decoded = paths.map((path) => {
    const u = uploads.find((u) => u.path === path)!;
    const bytes = Buffer.from(u.base64, "base64");
    if (
      bytes.toString("base64") !== u.base64 ||
      bytes.length > WORKFLOW_MANUAL_UPLOAD_FILE_MAX_BYTES ||
      (total += bytes.length) > WORKFLOW_MANUAL_UPLOAD_TOTAL_MAX_BYTES
    )
      throw Error("Manual upload is invalid or exceeds size limit.");
    return { path, bytes };
  });
  const dest = await realpath(destinationDir);
  await requireWorkflowCapacity(dest, total);
  const bundle = await mkdtemp(join(dest, "upload-"));
  try {
    const results: WorkflowArtifact[] = [];
    for (const [i, { path, bytes }] of decoded.entries()) {
      const snapshotPath = join(bundle, String(i));
      const output = await open(snapshotPath, "wx", 0o400);
      try {
        await output.writeFile(bytes);
        await output.sync();
      } finally {
        await output.close();
      }
      results.push({
        path,
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        snapshotPath,
      });
    }
    await verifyWorkflowArtifacts(results);
    return results;
  } catch (error) {
    await rm(bundle, { recursive: true, force: true });
    throw error;
  }
}

// An explicit workspace-relative source is fingerprinted in place; never copy or upload it in preflight.
export async function inspectWorkflowMaterials(root: string, paths: string[]) {
  if (!paths.length) return [];
  if (
    paths.length > WORKFLOW_ARTIFACT_SET_MAX_FILES ||
    new Set(paths).size !== paths.length ||
    paths.some((p) => !validArtifactPath(p))
  )
    throw Error("Invalid material paths");
  const base = await realpath(root),
    result: WorkflowArtifact[] = [];
  let total = 0;
  for (const path of paths) {
    const absolute = resolve(base, path);
    if ((await realpath(absolute)) !== absolute)
      throw Error("Material symbolic links are not allowed");
    const input = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await input.stat();
      if (!stat.isFile() || stat.size > MAX_BYTES - total)
        throw Error("Material is not a file or exceeds 128 MiB total");
      const hash = createHash("sha256"),
        buffer = Buffer.alloc(256 * 1024);
      let size = 0;
      for (;;) {
        const { bytesRead } = await input.read(buffer, 0, buffer.length, null);
        if (!bytesRead) break;
        size += bytesRead;
        total += bytesRead;
        if (total > MAX_BYTES) throw Error("Material set exceeds 128 MiB");
        hash.update(buffer.subarray(0, bytesRead));
      }
      const after = await input.stat();
      if (after.size !== size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs)
        throw Error("Material changed during inspection");
      result.push({ path, size, sha256: hash.digest("hex"), snapshotPath: absolute });
    } finally {
      await input.close();
    }
  }
  return result;
}
