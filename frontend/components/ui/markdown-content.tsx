"use client";

import React, { useMemo, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ChatCitation } from "@/db/schema/chat";

interface MarkdownContentProps {
  content: string;
  className?: string;
  citations?: ChatCitation[] | null;
  onCitationClick?: (citation: ChatCitation) => void;
  enableCodeHighlight?: boolean;
}

function extractTextContent(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractTextContent).join("");
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractTextContent(node.props.children);
  }
  return "";
}

function extractLanguage(node: React.ReactNode): string | null {
  if (React.isValidElement<{ className?: string }>(node)) {
    const className = node.props.className || "";
    const match = className.match(/language-([\w-]+)/);
    if (match) return match[1];
  }
  return null;
}

function CodeBlock({ children }: { children?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);

  const language = extractLanguage(children);
  const rawCode = extractTextContent(children).replace(/\n$/, "");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy code:", err);
    }
  };

  return (
    <div className="not-prose my-3 overflow-hidden rounded-xl border border-border/80 bg-[#080a16]">
      <div className="flex items-center justify-between border-b border-border/60 bg-muted/40 px-3.5 py-1.5">
        <span className="font-mono text-[11px] font-medium text-muted-foreground">
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
          title="Copy code"
        >
          {copied ? (
            <>
              <Check className="size-3 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="size-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-zinc-100">
        {children}
      </pre>
    </div>
  );
}

function transformCitations(
  node: React.ReactNode,
  citationMap: Map<number, ChatCitation>,
  onCitationClick?: (citation: ChatCitation) => void
): React.ReactNode {
  if (citationMap.size === 0) return node;

  if (typeof node === "string") {
    const parts = node.split(/(\[\d+\])/g);
    if (parts.length === 1) return node;

    return parts.map((part, idx) => {
      const match = part.match(/^\[(\d+)\]$/);
      if (!match) return part;

      const indexNum = Number(match[1]);
      const citation = citationMap.get(indexNum);
      if (!citation) return part;

      if (citation.isDetached) {
        return (
          <span
            key={`cit-${indexNum}-${idx}`}
            title="This document was removed from the course"
            className="mx-0.5 inline-flex items-center rounded border border-dashed border-muted-foreground/30 px-1 py-0.5 align-baseline font-mono text-[10px] font-semibold leading-none text-muted-foreground/60"
          >
            [{indexNum}]
          </span>
        );
      }

      return (
        <button
          key={`cit-${indexNum}-${idx}`}
          type="button"
          onClick={() => onCitationClick?.(citation)}
          title={`Open ${citation.documentTitle} at page ${citation.pageNumber}`}
          className="mx-0.5 inline-flex cursor-pointer items-center rounded border border-primary/25 bg-primary/15 px-1 py-0.5 align-baseline font-mono text-[10px] font-semibold leading-none text-primary transition-colors hover:border-primary/45 hover:bg-primary/25"
        >
          [{indexNum}]
        </button>
      );
    });
  }

  if (Array.isArray(node)) {
    return node.map((child, i) => (
      <React.Fragment key={i}>
        {transformCitations(child, citationMap, onCitationClick)}
      </React.Fragment>
    ));
  }

  return node;
}

export function MarkdownContent({
  content,
  className,
  citations,
  onCitationClick,
  enableCodeHighlight = true,
}: MarkdownContentProps) {
  const citationMap = useMemo(() => {
    const map = new Map<number, ChatCitation>();
    if (citations) {
      for (const c of citations) {
        map.set(c.index, c);
      }
    }
    return map;
  }, [citations]);

  const withCitations = (children: React.ReactNode) =>
    transformCitations(children, citationMap, onCitationClick);

  const components: Components = {
    h1: ({ children }) => (
      <h1 className="mt-5 mb-2.5 text-lg font-semibold tracking-tight text-foreground first:mt-0">
        {withCitations(children)}
      </h1>
    ),
    h2: ({ children }) => (
      <h2 className="mt-5 mb-2 text-base font-semibold tracking-tight text-foreground first:mt-0">
        {withCitations(children)}
      </h2>
    ),
    h3: ({ children }) => (
      <h3 className="mt-4 mb-1.5 text-sm font-semibold text-foreground first:mt-0">
        {withCitations(children)}
      </h3>
    ),
    h4: ({ children }) => (
      <h4 className="mt-3 mb-1 text-sm font-medium text-foreground/90 first:mt-0">
        {withCitations(children)}
      </h4>
    ),
    p: ({ children }) => (
      <p className="mb-3 leading-relaxed last:mb-0">{withCitations(children)}</p>
    ),
    ul: ({ children }) => (
      <ul className="my-2.5 list-disc space-y-1.5 pl-5 marker:text-primary/70">
        {children}
      </ul>
    ),
    ol: ({ children }) => (
      <ol className="my-2.5 list-decimal space-y-1.5 pl-5 marker:text-primary/70">
        {children}
      </ol>
    ),
    li: ({ children }) => (
      <li className="leading-relaxed [&>p]:mb-1.5 [&>p:last-child]:mb-0">
        {withCitations(children)}
      </li>
    ),
    blockquote: ({ children }) => (
      <blockquote className="my-3 rounded-r-lg border-l-2 border-primary/50 bg-muted/30 py-2 pr-3 pl-4 italic text-muted-foreground">
        {withCitations(children)}
      </blockquote>
    ),
    hr: () => <hr className="my-4 border-border/60" />,
    a: ({ href, children }) => (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary underline decoration-primary/40 underline-offset-4 transition-colors hover:decoration-primary"
      >
        {children}
      </a>
    ),
    strong: ({ children }) => (
      <strong className="font-semibold text-foreground">
        {withCitations(children)}
      </strong>
    ),
    em: ({ children }) => (
      <em className="italic">{withCitations(children)}</em>
    ),
    pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
    code: ({ className: codeClassName, children, ...props }) => (
      <code
        className={cn(
          "rounded bg-muted px-1.5 py-0.5 font-mono text-xs font-medium text-foreground",
          "[pre_&]:rounded-none [pre_&]:bg-transparent [pre_&]:p-0 [pre_&]:font-normal [pre_&]:text-inherit",
          codeClassName
        )}
        {...props}
      >
        {children}
      </code>
    ),
    table: ({ children }) => (
      <div className="not-prose my-4 w-full overflow-x-auto rounded-xl border border-border bg-card/40">
        <table className="w-full border-collapse text-left text-xs">
          {children}
        </table>
      </div>
    ),
    thead: ({ children }) => (
      <thead className="border-b border-border bg-muted/60">{children}</thead>
    ),
    tbody: ({ children }) => (
      <tbody className="divide-y divide-border/50">{children}</tbody>
    ),
    tr: ({ children }) => (
      <tr className="transition-colors hover:bg-muted/30">{children}</tr>
    ),
    th: ({ children }) => (
      <th className="px-3 py-2.5 font-semibold whitespace-nowrap text-foreground">
        {withCitations(children)}
      </th>
    ),
    td: ({ children }) => (
      <td className="px-3 py-2.5 align-top text-foreground/90">
        {withCitations(children)}
      </td>
    ),
  };

  return (
    <div
      className={cn(
        "prose prose-sm prose-invert max-w-none break-words text-foreground leading-relaxed",
        className
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={
          enableCodeHighlight ? [rehypeKatex, rehypeHighlight] : [rehypeKatex]
        }
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
