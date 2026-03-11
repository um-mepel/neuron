import { useEffect, useRef, useCallback, useState } from "react";
import {
  EditorState,
  EditorSelection,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  EditorView,
  ViewUpdate,
  keymap,
  highlightActiveLine,
  drawSelection,
  Decoration,
  DecorationSet,
} from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import {
  defaultKeymap,
  history,
  historyKeymap,
  insertNewlineAndIndent,
} from "@codemirror/commands";
import { syntaxHighlighting, defaultHighlightStyle, bracketMatching } from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { useNotesStore } from "../../store/notes";
import { neuronTheme } from "./theme";
import { Backlinks } from "../Backlinks/Backlinks";
import { RelatedNotes } from "../RelatedNotes/RelatedNotes";
import { TagBar } from "../TagBar/TagBar";

type AlignKind = "left" | "center" | "right";

const setAlignEffect = StateEffect.define<{
  from: number;
  to: number;
  align: AlignKind;
}>();

const alignmentField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(deco, tr) {
    deco = deco.map(tr.changes);

    for (const e of tr.effects) {
      if (e.is(setAlignEffect)) {
        const { from, to, align } = e.value;

        // Remove any existing alignment decorations that intersect this range
        deco = deco.update({
          filter: (fromPos, toPos, value) => {
            const cls = (value.spec as any).class as string | undefined;
            if (!cls || !cls.startsWith("cm-align-")) return true;
            if (toPos <= from || fromPos >= to) return true;
            return false;
          },
        });

        // Apply new alignment if not left (left = default, no decoration)
        if (align !== "left") {
          const cls =
            align === "center" ? "cm-align-center" : "cm-align-right";
          const adds: { from: number; to: number; value: Decoration }[] = [];
          const doc = tr.state.doc;
          let pos = from;

          while (pos <= to && pos <= doc.length) {
            const line = doc.lineAt(pos);
            adds.push(
              Decoration.line({ class: cls }).range(line.from)
            );
            if (line.to + 1 > to) break;
            pos = line.to + 1;
          }

          if (adds.length) {
            deco = deco.update({ add: adds });
          }
        }
      }
    }

    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function getAlignAt(state: EditorState, pos: number): AlignKind {
  const deco = state.field(alignmentField, false);
  if (!deco) return "left";

  const line = state.doc.lineAt(pos);
  let kind: AlignKind = "left";

  deco.between(line.from, line.from + 1, (_from, _to, value) => {
    const cls = (value.spec as any).class as string | undefined;
    if (!cls) return;
    if (cls.includes("cm-align-center")) kind = "center";
    else if (cls.includes("cm-align-right")) kind = "right";
  });

  return kind;
}

export function Editor() {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const activeNote = useNotesStore((s) => s.activeNote);
  const activeContent = useNotesStore((s) => s.activeContent);
  const updateContent = useNotesStore((s) => s.updateContent);
  const saveActiveNote = useNotesStore((s) => s.saveActiveNote);
  const isSettingContent = useRef(false);
  const [align, setAlign] = useState<"left" | "center" | "right">("left");

  const onUpdate = useCallback(
    (update: ViewUpdate) => {
      if (update.docChanged && !isSettingContent.current) {
        updateContent(update.state.doc.toString());
      }

      if (update.selectionSet) {
        const main = update.state.selection.main;
        const currentAlign = getAlignAt(update.state, main.head);
        setAlign(currentAlign);
      }
    },
    [updateContent]
  );

  useEffect(() => {
    if (!containerRef.current) return;

    const state = EditorState.create({
      doc: activeContent,
      extensions: [
        highlightActiveLine(),
        drawSelection(),
        history(),
        bracketMatching(),
        closeBrackets(),
        highlightSelectionMatches(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        neuronTheme,
        keymap.of([
          {
            key: "Enter",
            run: handleAlignedEnter,
          },
          ...defaultKeymap,
          ...historyKeymap,
          ...closeBracketsKeymap,
          ...searchKeymap,
          {
            key: "Mod-s",
            run: () => {
              saveActiveNote();
              return true;
            },
          },
        ]),
        EditorView.updateListener.of(onUpdate),
        EditorView.lineWrapping,
        alignmentField,
      ],
    });

    const view = new EditorView({
      state,
      parent: containerRef.current,
    });

    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [activeNote?.id]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    const currentDoc = view.state.doc.toString();
    if (currentDoc !== activeContent) {
      isSettingContent.current = true;
      view.dispatch({
        changes: {
          from: 0,
          to: currentDoc.length,
          insert: activeContent,
        },
      });
      isSettingContent.current = false;
    }
  }, [activeContent]);

  const withView = useCallback((fn: (view: EditorView) => void) => {
    const view = viewRef.current;
    if (!view) return;
    fn(view);
  }, []);

  const wrapSelection = useCallback(
    (before: string, after: string = before) => {
      withView((view) => {
        const { state } = view;
        const tr = state.changeByRange((range) => {
          const selected = state.doc.sliceString(range.from, range.to);
          const text = selected || "";
          const anchor = range.from + before.length;
          const head = range.from + before.length + text.length;
          return {
            changes: [
              { from: range.from, to: range.to, insert: before + text + after },
            ],
            range: EditorSelection.range(anchor, head),
          };
        });
        view.dispatch(tr);
        view.focus();
      });
    },
    [withView]
  );

  const toggleHeading = useCallback(() => {
    withView((view) => {
      const { state } = view;
      const tr = state.changeByRange((range) => {
        const line = state.doc.lineAt(range.from);
        const text = state.doc.sliceString(line.from, line.to);
        const trimmed = text.trimStart();
        const leading = text.length - trimmed.length;
        const prefixPos = line.from + leading;

        if (trimmed.startsWith("# ")) {
          // Remove existing heading marker
          return {
            changes: { from: prefixPos, to: prefixPos + 2 },
            range: EditorSelection.range(range.anchor, range.head),
          };
        } else {
          // Add level-1 heading marker
          return {
            changes: { from: prefixPos, to: prefixPos, insert: "# " },
            range: EditorSelection.range(range.anchor + 2, range.head + 2),
          };
        }
      });
      if (tr.changes.empty) return;
      view.dispatch(tr);
      view.focus();
    });
  }, [withView]);

  const toggleBullet = useCallback(() => {
    withView((view) => {
      const { state } = view;
      const tr = state.changeByRange((range) => {
        const line = state.doc.lineAt(range.from);
        const text = state.doc.sliceString(line.from, line.to);
        const trimmed = text.trimStart();
        const leading = text.length - trimmed.length;
        const prefixPos = line.from + leading;

        if (trimmed.startsWith("- ")) {
          // Remove bullet
          return {
            changes: { from: prefixPos, to: prefixPos + 2 },
            range: EditorSelection.range(range.anchor, range.head),
          };
        } else {
          // Add bullet
          return {
            changes: { from: prefixPos, to: prefixPos, insert: "- " },
            range: EditorSelection.range(range.anchor + 2, range.head + 2),
          };
        }
      });
      if (tr.changes.empty) return;
      view.dispatch(tr);
      view.focus();
    });
  }, [withView]);

  const toggleNumbered = useCallback(() => {
    withView((view) => {
      const { state } = view;
      const tr = state.changeByRange((range) => {
        const line = state.doc.lineAt(range.from);
        const text = state.doc.sliceString(line.from, line.to);
        const trimmed = text.trimStart();
        const leading = text.length - trimmed.length;
        const prefixPos = line.from + leading;

        const numberMatch = trimmed.match(/^(\d+)\.\s+/);
        if (numberMatch) {
          // Remove existing numeric prefix
          const removeLen = numberMatch[0].length;
          return {
            changes: { from: prefixPos, to: prefixPos + removeLen },
            range: EditorSelection.range(range.anchor, range.head),
          };
        } else {
          const insertText = "1. ";
          return {
            changes: { from: prefixPos, to: prefixPos, insert: insertText },
            range: EditorSelection.range(
              range.anchor + insertText.length,
              range.head + insertText.length
            ),
          };
        }
      });
      if (tr.changes.empty) return;
      view.dispatch(tr);
      view.focus();
    });
  }, [withView]);

  const applyAlignment = useCallback(
    (kind: AlignKind) => {
      withView((view) => {
        const { state } = view;
        const ranges = state.selection.ranges;
        const effects: StateEffect<unknown>[] = [];

        for (const r of ranges) {
          let from = r.from;
          let to = r.to;

          // If no selection, apply to the entire current line
          if (from === to) {
            const line = state.doc.lineAt(from);
            from = line.from;
            to = line.to;
          }

          effects.push(setAlignEffect.of({ from, to, align: kind }));
        }

        if (!effects.length) return;
        view.dispatch({ effects });
        view.focus();
      });
    },
    [withView]
  );

  const insertLink = useCallback(() => {
    const url = window.prompt("Link URL");
    if (!url) return;
    withView((view) => {
      const { state } = view;
      const tr = state.changeByRange((range) => {
        const selected = state.doc.sliceString(range.from, range.to) || "link";
        const insert = `[${selected}](${url})`;
        const anchor = range.from + 1;
        const head = range.from + 1 + selected.length;
        return {
          changes: { from: range.from, to: range.to, insert },
          range: EditorSelection.range(anchor, head),
        };
      });
      view.dispatch(tr);
      view.focus();
    });
  }, [withView]);

  const insertImage = useCallback(() => {
    const url = window.prompt("Image URL");
    if (!url) return;
    const alt = window.prompt("Alt text (optional)") || "";
    const snippet = `![${alt}](${url})`;
    withView((view) => {
      const { state } = view;
      const tr = state.changeByRange((range) => ({
        changes: { from: range.from, to: range.to, insert: snippet },
        range: EditorSelection.range(
          range.from + 2,
          range.from + 2 + alt.length
        ),
      }));
      view.dispatch(tr);
      view.focus();
    });
  }, [withView]);

  const handleAlignedEnter = (view: EditorView): boolean => {
    const state = view.state;
    const main = state.selection.main;
    const priorAlign = getAlignAt(state, main.head);

    const ok = insertNewlineAndIndent(view);
    if (!ok) return false;

    if (priorAlign === "left") return true;

    const nextState = view.state;
    const head = nextState.selection.main.head;
    const line = nextState.doc.lineAt(head);

    view.dispatch({
      effects: setAlignEffect.of({
        from: line.from,
        to: line.to,
        align: priorAlign,
      }),
    });

    return true;
  };

  return (
    <div className="flex-1 flex overflow-hidden">
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="flex items-center gap-1 px-3 py-1.5 border-b border-base-800 bg-base-900/90 text-[11px] text-base-400">
          <button
            className="px-1.5 py-0.5 rounded hover:bg-base-800 text-base-200 font-semibold"
            onClick={() => wrapSelection("**")}
            title="Bold"
          >
            B
          </button>
          <button
            className="px-1.5 py-0.5 rounded hover:bg-base-800 text-base-200 italic"
            onClick={() => wrapSelection("_")}
            title="Italic"
          >
            I
          </button>
          <button
            className="px-1.5 py-0.5 rounded hover:bg-base-800 text-base-200"
            onClick={toggleHeading}
            title="Heading"
          >
            H
          </button>
          <button
            className="px-1.5 py-0.5 rounded hover:bg-base-800 text-base-200"
            onClick={toggleBullet}
            title="Bullet list"
          >
            •
          </button>
          <button
            className="px-1.5 py-0.5 rounded hover:bg-base-800 text-base-200"
            onClick={toggleNumbered}
            title="Numbered list"
          >
            1.
          </button>
          <div className="w-px h-4 bg-base-800 mx-1" />
          <button
            className="px-1.5 py-0.5 rounded hover:bg-base-800 text-accent-blue"
            onClick={insertLink}
            title="Insert link"
          >
            Link
          </button>
          <button
            className="px-1.5 py-0.5 rounded hover:bg-base-800 text-accent-purple"
            onClick={insertImage}
            title="Insert image (URL)"
          >
            Img
          </button>
          <div className="w-px h-4 bg-base-800 mx-1" />
          <button
            className={`px-1.5 py-0.5 rounded flex items-center justify-center ${
              align === "left"
                ? "bg-base-800 text-base-100"
                : "hover:bg-base-800 text-base-300"
            }`}
            onClick={() => {
              setAlign("left");
              applyAlignment("left");
            }}
            title="Align left"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="2" y="3" width="8" height="1.2" rx="0.5" fill="currentColor" />
              <rect x="2" y="6" width="6" height="1.2" rx="0.5" fill="currentColor" />
              <rect x="2" y="9" width="7" height="1.2" rx="0.5" fill="currentColor" />
            </svg>
          </button>
          <button
            className={`px-1.5 py-0.5 rounded flex items-center justify-center ${
              align === "center"
                ? "bg-base-800 text-base-100"
                : "hover:bg-base-800 text-base-300"
            }`}
            onClick={() => {
              setAlign("center");
              applyAlignment("center");
            }}
            title="Align center"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="3" y="3" width="8" height="1.2" rx="0.5" fill="currentColor" />
              <rect x="4" y="6" width="6" height="1.2" rx="0.5" fill="currentColor" />
              <rect x="3.5" y="9" width="7" height="1.2" rx="0.5" fill="currentColor" />
            </svg>
          </button>
          <button
            className={`px-1.5 py-0.5 rounded flex items-center justify-center ${
              align === "right"
                ? "bg-base-800 text-base-100"
                : "hover:bg-base-800 text-base-300"
            }`}
            onClick={() => {
              setAlign("right");
              applyAlignment("right");
            }}
            title="Align right"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="4" y="3" width="8" height="1.2" rx="0.5" fill="currentColor" />
              <rect x="6" y="6" width="6" height="1.2" rx="0.5" fill="currentColor" />
              <rect x="5" y="9" width="7" height="1.2" rx="0.5" fill="currentColor" />
            </svg>
          </button>
        </div>
        <div
          ref={containerRef}
          className="flex-1 overflow-auto bg-base-900"
        />
        <TagBar />
        <Backlinks />
      </div>
      <RelatedNotes />
    </div>
  );
}
