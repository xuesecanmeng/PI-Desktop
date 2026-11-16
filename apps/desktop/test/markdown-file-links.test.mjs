import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import { unified } from "unified";
import { handleMarkdownFileLinkClick, remarkChatFileLinks } from "../src/lib/chat-links.ts";
import { slotSsr } from "./helpers/slot-ssr.mjs";

function render(source) {
  return renderToStaticMarkup(createElement(ReactMarkdown, {
    remarkPlugins: [remarkGfm, remarkChatFileLinks()],
    rehypePlugins: [rehypeRaw, rehypeSanitize],
    children: source,
  }));
}
function destination(source) {
  const html = render(source);
  const hrefs = [...html.matchAll(/<a href="([^"]+)"/g)].map(match => match[1]);
  assert.equal(hrefs.length, 1, html);
  return hrefs[0];
}

const nativePath = String.raw`C:\Users\32759\.pi-desktop\scratch\_report.txt`;

test("assistant Markdown leaves hypothetical filenames and implicit paths literal", () => {
  for (const reference of ["00-config.yaml", "10-migration.yaml", "20-workloads.yaml", "README.md", "Dockerfile", "src/App.tsx", nativePath]) {
    for (const source of [reference, "`" + reference + "`"]) {
      assert.doesNotMatch(render(source), /<a(?:\s|>)/, source);
    }
  }
  assert.match(render("[Configuration](00-config.yaml)"), /<a href="00-config.yaml">Configuration<\/a>/);
});

test("raw native Windows destinations retain separators before Markdown punctuation", () => {
  for (const path of [
    nativePath,
    String.raw`C:/repo\.hidden\_report.txt`,
    String.raw`D:\repo\.hidden\_private\!important.txt`,
    String.raw`D:\repo\folder name\报告 2026.txt`,
    String.raw`D:\repo\(draft)\report.txt`,
    String.raw`\\server\share\.hidden\_report.txt`,
  ]) {
    for (const source of [`[report](<${path}>)`, `[report][local]\n\n[local]: <${path}>`]) {
      const href = destination(source);
      assert.equal(decodeURIComponent(href), path, source);
      const calls = [];
      assert.equal(handleMarkdownFileLinkClick({ preventDefault() {} }, href, "D:/repo", undefined, (...args) => calls.push(args)), true);
      assert.deepEqual(calls, [[path, undefined, undefined, { allowDirectory: true }]]);
    }
    if (!path.includes(" ") && !path.includes("(")) assert.equal(decodeURIComponent(destination(`[report](${path})`)), path);
  }
});

test("native Windows destinations still decode character references and preserve navigation", () => {
  const source = String.raw`[report](<C:\repo\.hidden\a&amp;b.txt:12:3> "A title")`;
  const href = destination(source);
  assert.equal(decodeURIComponent(href), String.raw`C:\repo\.hidden\a&b.txt:12:3`);
  const calls = [];
  handleMarkdownFileLinkClick({ preventDefault() {} }, href, null, undefined, (...args) => calls.push(args));
  assert.deepEqual(calls, [[String.raw`C:\repo\.hidden\a&b.txt`, undefined, undefined, { line: 12, column: 3, allowDirectory: true }]]);
});

test("dot-relative Windows destinations retain hidden segments and their Markdown base", () => {
  for (const [path, expected] of [
    [String.raw`.\.hidden\_report.txt`, "docs/.hidden/_report.txt"],
    [String.raw`..\.hidden\_report.txt`, ".hidden/_report.txt"],
  ]) {
    const href = destination(`[report](<${path}>)`);
    assert.equal(decodeURIComponent(href), path);
    const calls = [];
    handleMarkdownFileLinkClick({ preventDefault() {} }, href, "D:/repo", "docs", (...args) => calls.push(args));
    assert.deepEqual(calls, [[expected, "docs", undefined, { allowDirectory: true }]]);
  }
});

test("ordinary Markdown escapes and already encoded or escaped destinations remain compatible", () => {
  assert.match(render(String.raw`\*literal\*`), /<p>\*literal\*<\/p>/);
  assert.equal(destination(String.raw`[relative](docs/\_report.md)`), "docs/_report.md");
  const escaped = String.raw`C:\\repo\\.hidden\\_report.txt`;
  assert.equal(decodeURIComponent(destination(`[report](${escaped})`)), String.raw`C:\repo\.hidden\_report.txt`);
  const escapedMixed = String.raw`C:/repo\\.hidden\\_report.txt`;
  assert.equal(decodeURIComponent(destination(`[report](${escapedMixed})`)), String.raw`C:/repo\.hidden\_report.txt`);
  const encoded = encodeURIComponent(nativePath);
  assert.equal(destination(`[report](${encoded})`), encoded);
  assert.equal(decodeURIComponent(destination("[report](C:/Users/32759/.pi-desktop/scratch/_report.txt)")), "C:/Users/32759/.pi-desktop/scratch/_report.txt");
  assert.doesNotMatch(render("[unsafe](javascript:alert%281%29)"), /href="javascript:/i);
  assert.match(render("https://example.test/docs"), /href="https:\/\/example.test\/docs"/);
});

test("native destination handling does not rewrite code blocks, labels, titles or source positions", () => {
  const code = "```markdown\n[report](" + nativePath + ")\n```";
  const codeHtml = render(code);
  assert.doesNotMatch(codeHtml, /<a(?:\s|>)/);
  assert.ok(codeHtml.includes(nativePath));
  const source = `Before\n\n[**report**](<${nativePath}> "Native path")\n\nAfter`;
  const processor = unified().use(remarkParse).use(remarkChatFileLinks());
  const tree = processor.runSync(processor.parse(source));
  const link = tree.children[1].children[0];
  assert.equal(decodeURIComponent(link.url), nativePath);
  assert.equal(link.position.start.offset, source.indexOf("[**report**]"));
  assert.equal(link.position.end.offset, source.indexOf("\n\nAfter"));
  assert.equal(tree.children[2].position.start.offset, source.indexOf("After"));
  assert.match(render(source), /<strong>report<\/strong>/);
  assert.match(render(source), /title="Native path"/);
});

test("production Markdown never recreates file buttons and explicit code-label links stay single", async t => {
  const ssr = await slotSsr(t);
  const calls = [];
  globalThis.window = {
    piDesktop: { platform: "win32", invoke: async (...args) => { calls.push(args); throw new Error("Rendering must not query files"); }, on: () => () => {} },
    matchMedia: () => ({ matches: false }),
  };
  t.after(() => { delete globalThis.window; });
  const { useAppStore } = await ssr.load("/src/stores/app-store.ts");
  const state = { sessions: [{ id: "session-1", projectPath: "C:/repo" }], activeSessionId: "session-1", workspace: { path: "C:/repo", name: "Fixture" } };
  useAppStore.setState(state);
  Object.assign(useAppStore.getInitialState(), state);
  const { Markdown } = await ssr.load("/src/components/Markdown.tsx");
  const literal = "- `00-config.yaml`\n- `README.md`\n- src/App.tsx\n- `" + nativePath + "`";
  for (const streaming of [false, true]) {
    const html = ssr.render(createElement(Markdown, { source: literal, streaming }));
    assert.doesNotMatch(html, /<a(?:\s|>)|chat-code-link/);
    assert.match(html, /<code[^>]*>00-config.yaml<\/code>/);
    const source = "[`_report.txt`](<" + nativePath + ">)";
    const explicit = ssr.render(createElement(Markdown, { source, streaming }));
    assert.equal([...explicit.matchAll(/<a\s/g)].length, 1, explicit);
    assert.doesNotMatch(explicit, /chat-code-link|<a[^>]*>[^<]*<button/);
    assert.ok(explicit.includes(encodeURIComponent(nativePath)), explicit);
  }
  assert.deepEqual(calls, []);
});
