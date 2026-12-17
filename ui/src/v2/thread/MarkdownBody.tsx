import React from "react";
import { SafeMarkdown } from "../../components/SafeMarkdown";
import "./MarkdownBody.css";

/**
 * MarkdownBody — renders an assistant/result message as markdown.
 * Scoped under `.v2-md` so prose styles inherit the thread bubble's
 * font, size, and line-height without fighting them. GFM enabled for
 * tables, strikethrough, task lists, autolinks.
 *
 * Rendering goes through SafeMarkdown: raw HTML is
 * skipped, executable/custom URL schemes are dropped, and images render as
 * click-to-open links instead of auto-fetching.
 */
export function MarkdownBody({ text }: { text: string }) {
  return (
    <SafeMarkdown
      text={text}
      className="v2-md"
      components={{
        // Strip the default paragraph wrapper on single-line messages;
        // users rarely care and the extra margin looks loose in short replies.
        p: ({ node, ...props }) => <p className="v2-md__p" {...props} />,
        code: ({ node, className, children, ...props }) => {
          const isBlock = /language-/.test(className ?? "");
          return isBlock ? (
            <code className={`v2-md__code-block ${className ?? ""}`} {...props}>
              {children}
            </code>
          ) : (
            <code className="v2-md__code-inline" {...props}>
              {children}
            </code>
          );
        },
      }}
    />
  );
}
