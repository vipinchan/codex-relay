import { createHighlighterCore } from "shiki/core";
import { createOnigurumaEngine } from "shiki/engine/oniguruma";
import bash from "shiki/langs/bash.mjs";
import css from "shiki/langs/css.mjs";
import diff from "shiki/langs/diff.mjs";
import dockerfile from "shiki/langs/dockerfile.mjs";
import go from "shiki/langs/go.mjs";
import html from "shiki/langs/html.mjs";
import java from "shiki/langs/java.mjs";
import javascript from "shiki/langs/javascript.mjs";
import json from "shiki/langs/json.mjs";
import jsx from "shiki/langs/jsx.mjs";
import kotlin from "shiki/langs/kotlin.mjs";
import markdown from "shiki/langs/markdown.mjs";
import python from "shiki/langs/python.mjs";
import ruby from "shiki/langs/ruby.mjs";
import rust from "shiki/langs/rust.mjs";
import shellscript from "shiki/langs/shellscript.mjs";
import swift from "shiki/langs/swift.mjs";
import tsx from "shiki/langs/tsx.mjs";
import typescript from "shiki/langs/typescript.mjs";
import xml from "shiki/langs/xml.mjs";
import yaml from "shiki/langs/yaml.mjs";
import githubLight from "shiki/themes/github-light-default.mjs";
import githubDark from "shiki/themes/github-dark-default.mjs";

// A single-file offline WebView must not import Shiki's full dynamic language registry.
// Restrict the static bundle to the existing supported language IDs and their dependencies.
export const supportedLanguages = [
  "bash",
  "css",
  "diff",
  "dockerfile",
  "go",
  "html",
  "java",
  "javascript",
  "json",
  "jsx",
  "kotlin",
  "markdown",
  "python",
  "ruby",
  "rust",
  "shellscript",
  "swift",
  "tsx",
  "typescript",
  "xml",
  "yaml",
] as const;

export function createWorkspaceCodeHighlighter() {
  return createHighlighterCore({
    langs: [
      bash,
      css,
      diff,
      dockerfile,
      go,
      html,
      java,
      javascript,
      json,
      jsx,
      kotlin,
      markdown,
      python,
      ruby,
      rust,
      shellscript,
      swift,
      tsx,
      typescript,
      xml,
      yaml,
    ],
    themes: [githubLight, githubDark],
    engine: createOnigurumaEngine(import("shiki/wasm")),
  });
}
