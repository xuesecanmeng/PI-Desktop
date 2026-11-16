import type {} from "remark-parse";
import type { Data, Plugin } from "unified";
import { decodeString } from "micromark-util-decode-string";

type MarkdownExtension = Exclude<
  NonNullable<Data["fromMarkdownExtensions"]>[number],
  unknown[]
>;
type DestinationHandler = NonNullable<
  NonNullable<MarkdownExtension["exit"]>["resourceDestinationString"]
>;

const exitDestination: DestinationHandler = function (token) {
  const parsed = this.resume();
  const raw = this.sliceSerialize(token);
  const node = this.stack[this.stack.length - 1];
  if (node.type !== "link" && node.type !== "image" && node.type !== "definition") return;

  // The first backslash distinguishes native spelling from Markdown-escaped
  // spelling even when a drive or dot-relative path starts with forward slashes.
  const firstBackslash = raw.indexOf("\\");
  const nativeWindowsPath =
    (/^(?:[A-Za-z]:[\\/]|\.{1,2}[\\/])/.test(raw) &&
      firstBackslash !== -1 && raw[firstBackslash + 1] !== "\\") ||
    /^\\\\[^\\]/.test(raw);
  // Preserve separators before punctuation while still decoding character
  // references. Token recovery leaves source text and positions untouched.
  node.url = nativeWindowsPath
    ? decodeString(raw.replaceAll("\\", "\\\\"))
    : parsed;
};

/** Preserve native Windows destinations during token-to-AST compilation. */
export const remarkWindowsFileDestinations: Plugin = function () {
  const data = this.data();
  data.fromMarkdownExtensions = [
    ...(data.fromMarkdownExtensions ?? []),
    {
      exit: {
        resourceDestinationString: exitDestination,
        definitionDestinationString: exitDestination,
      },
    },
  ];
};
