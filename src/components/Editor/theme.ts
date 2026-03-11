import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";

const base = {
  bg: "#0d0d1a",
  fg: "#cdd6f4",
  selection: "rgba(137, 180, 250, 0.15)",
  cursor: "#89b4fa",
  activeLine: "rgba(137, 180, 250, 0.05)",
  gutter: "#585880",
  gutterActive: "#89b4fa",
  lineNumber: "#3a3a5c",
};

const theme = EditorView.theme(
  {
    "&": {
      color: base.fg,
      backgroundColor: base.bg,
    },
    ".cm-content": {
      caretColor: base.cursor,
      fontFamily: "'Georgia', 'Iowan Old Style', 'Palatino', 'Times New Roman', serif",
      fontSize: "15px",
      lineHeight: "1.8",
    },
    "&.cm-focused .cm-cursor": {
      borderLeftColor: base.cursor,
      borderLeftWidth: "2px",
    },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
      {
        backgroundColor: base.selection,
      },
    ".cm-activeLine": {
      backgroundColor: base.activeLine,
    },
    ".cm-gutters": {
      backgroundColor: "transparent",
      color: base.lineNumber,
      border: "none",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "transparent",
      color: base.gutterActive,
    },
    ".cm-lineNumbers .cm-gutterElement": {
      padding: "0 8px 0 16px",
      minWidth: "3em",
    },
    ".cm-foldPlaceholder": {
      backgroundColor: "transparent",
      border: "none",
      color: "#585880",
    },
    ".cm-line.cm-align-center": {
      textAlign: "center",
    },
    ".cm-line.cm-align-right": {
      textAlign: "right",
    },
    ".cm-tooltip": {
      backgroundColor: "#1a1a2e",
      border: "1px solid #24243e",
      borderRadius: "6px",
    },
    ".cm-panels": {
      backgroundColor: "#1a1a2e",
      color: base.fg,
    },
    ".cm-panel.cm-search": {
      backgroundColor: "#1a1a2e",
    },
    ".cm-searchMatch": {
      backgroundColor: "rgba(255, 171, 0, 0.2)",
    },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: "rgba(255, 171, 0, 0.4)",
    },
  },
  { dark: true }
);

const highlightStyles = HighlightStyle.define([
  { tag: tags.heading1, color: "#89b4fa", fontWeight: "700", fontSize: "1.5em" },
  { tag: tags.heading2, color: "#89b4fa", fontWeight: "600", fontSize: "1.3em" },
  { tag: tags.heading3, color: "#89b4fa", fontWeight: "600", fontSize: "1.15em" },
  { tag: tags.heading4, color: "#89b4fa", fontWeight: "600" },
  { tag: tags.strong, color: "#cba6f7", fontWeight: "600" },
  { tag: tags.emphasis, color: "#f5c2e7", fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through", color: "#585880" },
  { tag: tags.link, color: "#00e5ff", textDecoration: "underline" },
  { tag: tags.url, color: "#00e5ff" },
  { tag: tags.quote, color: "#a6e3a1", fontStyle: "italic" },
  { tag: tags.monospace, color: "#76ff03", fontFamily: "'JetBrains Mono', monospace" },
  { tag: tags.keyword, color: "#cba6f7" },
  { tag: tags.string, color: "#a6e3a1" },
  { tag: tags.number, color: "#fab387" },
  { tag: tags.comment, color: "#585880", fontStyle: "italic" },
  { tag: tags.meta, color: "#585880" },
  { tag: tags.processingInstruction, color: "#585880" },
]);

export const neuronTheme = [theme, syntaxHighlighting(highlightStyles)];
