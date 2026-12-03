import React, { useMemo } from "react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";

interface FormattedProseProps {
  text: string;
  inline?: boolean;
  className?: string;
}

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
}

/**
 * Lightweight remark plugin that turns single line breaks inside text nodes
 * into hard `<br />` nodes so step-by-step explanations and chemical equation
 * lines stay visually separated without altering tables, lists, or math blocks.
 */
function remarkPreserveLineBreaks() {
  return (tree: MdastNode) => {
    const transform = (node: MdastNode) => {
      if (!node.children || node.children.length === 0) return;
      const nextChildren: MdastNode[] = [];
      for (const child of node.children) {
        if (child.type === "text" && typeof child.value === "string" && child.value.includes("\n")) {
          const parts = child.value.split("\n");
          parts.forEach((part, idx) => {
            if (part.length > 0) {
              nextChildren.push({ type: "text", value: part });
            }
            if (idx < parts.length - 1) {
              nextChildren.push({ type: "break" });
            }
          });
        } else {
          transform(child);
          nextChildren.push(child);
        }
      }
      node.children = nextChildren;
    };
    transform(tree);
  };
}

/**
 * Normalizes LLM Markdown & LaTeX quirks before parsing:
 * - Converts `\(...\)` and `\[...\]` LaTeX delimiters to `$...$` / `$$...$$`
 * - Ensures standalone `---` / `***` horizontal rules directly following text
 *   have a preceding blank line so CommonMark doesn't treat the prior line as an H2
 * - Leaves fenced code blocks completely untouched
 */
function normalizeMarkdownMath(raw: string): string {
  const normalized = raw.replace(/\r\n?/g, "\n");
  const segments = normalized.split(/(```[\s\S]*?```)/g);

  return segments
    .map((segment, index) => {
      // Odd indices are fenced code blocks — leave verbatim.
      if (index % 2 === 1) return segment;

      // Convert display math \[ ... \] -> $$ ... $$
      let out = segment.replace(/\\\[([\s\S]*?)\\\]/g, (_, expr: string) => {
        return `\n$$\n${expr.trim()}\n$$\n`;
      });

      // Convert inline math \( ... \) -> $ ... $
      out = out.replace(/\\\((.+?)\\\)/g, (_, expr: string) => {
        return `$${expr.trim()}$`;
      });

      // Ensure standalone thematic breaks (---, ***, ___) are separated from
      // preceding paragraph lines so they render as <hr /> instead of Setext headings.
      const lines = out.split("\n");
      const fixedLines: string[] = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const prev = i > 0 ? lines[i - 1] : "";
        const isRule = /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line);
        const prevHasContent =
          prev.trim().length > 0 &&
          !/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(prev) &&
          !prev.trim().startsWith("|");

        if (isRule && prevHasContent) {
          fixedLines.push("");
        }
        fixedLines.push(line);
      }

      return fixedLines.join("\n");
    })
    .join("");
}

function isSafeHttpUrl(href?: string): boolean {
  if (!href) return false;
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

const blockComponents: Components = {
  h1: ({ children }) => (
    <h2 className="font-display text-base font-bold text-slate-900 dark:text-white mt-4 first:mt-0 mb-1.5">
      {children}
    </h2>
  ),
  h2: ({ children }) => (
    <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white mt-4 first:mt-0 mb-1.5">
      {children}
    </h3>
  ),
  h3: ({ children }) => (
    <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white mt-3.5 first:mt-0 mb-1">
      {children}
    </h4>
  ),
  h4: ({ children }) => (
    <h5 className="font-display text-[13.5px] font-semibold text-sky-900 dark:text-sky-300 mt-3 first:mt-0 mb-1">
      {children}
    </h5>
  ),
  h5: ({ children }) => (
    <h6 className="font-display text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300 mt-3 first:mt-0 mb-1">
      {children}
    </h6>
  ),
  h6: ({ children }) => (
    <h6 className="font-display text-xs font-semibold text-slate-600 dark:text-slate-400 mt-2.5 first:mt-0 mb-1">
      {children}
    </h6>
  ),
  p: ({ children }) => (
    <p className="leading-relaxed my-2 first:mt-0 last:mb-0">
      {children}
    </p>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-slate-900 dark:text-white">
      {children}
    </strong>
  ),
  em: ({ children }) => (
    <em className="italic text-slate-800 dark:text-slate-100">{children}</em>
  ),
  hr: () => (
    <hr className="my-3.5 border-slate-200 dark:border-slate-700/80" />
  ),
  ul: ({ children }) => (
    <ul className="my-2 list-disc space-y-1.5 pl-5 marker:text-sky-600 dark:marker:text-sky-400">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2 list-decimal space-y-1.5 pl-5 marker:font-semibold marker:text-sky-700 dark:marker:text-sky-400">
      {children}
    </ol>
  ),
  li: ({ children }) => (
    <li className="leading-relaxed pl-0.5">
      {children}
    </li>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-2.5 rounded-r-lg border-l-2 border-sky-500 bg-sky-50/60 py-2 pl-3.5 pr-3 text-slate-700 dark:bg-sky-950/30 dark:text-slate-200">
      {children}
    </blockquote>
  ),
  pre: ({ children }) => (
    <pre className="my-2.5 overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-3 text-xs font-mono leading-relaxed text-slate-100 dark:border-slate-700 [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-slate-100 [&_code]:dark:bg-transparent [&_code]:dark:text-slate-100">
      {children}
    </pre>
  ),
  code: ({ className, children, ...rest }) => {
    const isCodeBlock = Boolean(className && className.includes("language-"));
    if (isCodeBlock) {
      return (
        <code className={`${className ?? ""} font-mono text-slate-100`} {...rest}>
          {children}
        </code>
      );
    }
    return (
      <code
        className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.86em] text-sky-700 dark:bg-slate-800 dark:text-sky-300"
        {...rest}
      >
        {children}
      </code>
    );
  },
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
      <table className="min-w-full border-collapse text-left text-xs">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-slate-100/90 text-slate-800 dark:bg-slate-800/90 dark:text-slate-100">
      {children}
    </thead>
  ),
  th: ({ children }) => (
    <th className="border-b border-slate-200 px-3 py-2 font-semibold dark:border-slate-700">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-b border-slate-100 px-3 py-2 text-slate-700 dark:border-slate-800 dark:text-slate-200">
      {children}
    </td>
  ),
  a: ({ href, children }) => {
    if (!isSafeHttpUrl(href)) {
      return <span className="underline decoration-dotted">{children}</span>;
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-sky-700 underline underline-offset-2 hover:text-sky-800 dark:text-sky-400 dark:hover:text-sky-300"
      >
        {children}
      </a>
    );
  },
};

const inlineComponents: Components = {
  ...blockComponents,
  p: ({ children }) => <span>{children}</span>,
};

export function FormattedProse({
  text,
  inline = false,
  className = "",
}: FormattedProseProps) {
  const prepared = useMemo(() => normalizeMarkdownMath(text || ""), [text]);

  if (inline) {
    return (
      <span className={className}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[[rehypeKatex, { strict: false, trust: false }]]}
          components={inlineComponents}
        >
          {prepared}
        </ReactMarkdown>
      </span>
    );
  }

  return (
    <div
      className={`text-sm leading-relaxed text-slate-700 dark:text-slate-200 ${className}`.trim()}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath, remarkPreserveLineBreaks]}
        rehypePlugins={[[rehypeKatex, { strict: false, trust: false }]]}
        components={blockComponents}
      >
        {prepared}
      </ReactMarkdown>
    </div>
  );
}
