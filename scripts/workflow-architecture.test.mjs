import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
function statements(file) {
  return ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true)
    .statements;
}
function runtimeImports(file) {
  return statements(file).flatMap((n) => {
    if (ts.isExportDeclaration(n) && n.moduleSpecifier && !n.isTypeOnly) {
      const b = n.exportClause;
      if (b && ts.isNamedExports(b) && b.elements.every((e) => e.isTypeOnly)) return [];
      return [n.moduleSpecifier.text];
    }
    if (!ts.isImportDeclaration(n)) return [];
    const c = n.importClause;
    if (c?.isTypeOnly) return [];
    const b = c?.namedBindings;
    if (c && !c.name && b && ts.isNamedImports(b) && b.elements.every((e) => e.isTypeOnly))
      return [];
    return [n.moduleSpecifier.text];
  });
}
function assertDag(files) {
  const modules = new Map(files.map((f) => [f.replace(/\.(tsx|ts)$/, ""), f]));
  const edges = new Map(
    files.map((f) => [
      f,
      runtimeImports(f).flatMap((x) => {
        const base = x.startsWith(".")
          ? resolve(dirname(f), x)
          : x.startsWith("@/")
            ? resolve(root, "apps/mobile/src", x.slice(2))
            : undefined;
        if (!base) return [];
        const other = modules.get(base.replace(/\.js$/, ""));
        return other ? [other] : [];
      }),
    ]),
  );
  const visiting = new Set(),
    done = new Set();
  function visit(f) {
    assert.ok(!visiting.has(f), "Runtime module dependency cycle at " + f);
    if (done.has(f)) return;
    visiting.add(f);
    for (const n of edges.get(f)) visit(n);
    visiting.delete(f);
    done.add(f);
  }
  files.forEach(visit);
}
test("workflow stores are acyclic and do not depend on the server transport or Bot runtime", () => {
  const dir = resolve(root, "packages/codex-relay/src/workflow");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => resolve(dir, f));
  assertDag(files);
  for (const f of files) {
    assert.ok(
      runtimeImports(f).every((x) => !/\/(app|bot-store|bot-runtime)(\.js)?$/.test(x)),
      f,
    );
  }
});
test("workflow detail view modules do not import mutation APIs directly", () => {
  const dir = resolve(root, "apps/mobile/src/components/workflow");
  const files = readdirSync(dir)
    .filter((n) => /\.(tsx|ts)$/.test(n) && !/\.test\./.test(n))
    .map((n) => resolve(dir, n));
  assertDag(files);
  const mutation =
    /^(controlWorkflowRun|decideWorkflowRun|applyWorkflowRevision|submitWorkflowManual|updateWorkflowRunMetadata|setWorkflowRunArchived)$/;
  for (const f of files.filter(
    (f) =>
      !f.endsWith("useWorkflowRunDetailController.ts") && !f.endsWith("workflow-run-commands.ts"),
  )) {
    for (const n of statements(f)) {
      if (
        !(ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) ||
        n.moduleSpecifier?.text !== "@/lib/codex-relay-api"
      )
        continue;
      const b = ts.isImportDeclaration(n) ? n.importClause?.namedBindings : n.exportClause;
      if (ts.isExportDeclaration(n) && !b) assert.fail("Direct wildcard API re-export: " + f);
      if (b && ts.isNamespaceImport(b)) assert.fail("Unrestricted API namespace in view: " + f);
      if (b && ts.isNamedExports(b))
        assert.ok(
          b.elements.every((e) => !mutation.test((e.propertyName ?? e.name).text)),
          f,
        );
      if (b && ts.isNamedImports(b))
        assert.ok(
          b.elements.every((e) => !mutation.test((e.propertyName ?? e.name).text)),
          f,
        );
    }
  }
});
