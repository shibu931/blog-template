import { Extension, type Editor, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";

export interface SlashItem {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  run: (ctx: { editor: Editor; range: Range }) => void;
}

/** What the React side needs to draw the menu; `null` closes it. */
export interface SlashState {
  items: SlashItem[];
  index: number;
  rect: DOMRect | null;
  select: (item: SlashItem) => void;
}

export interface SlashBridge {
  getItems: () => SlashItem[];
  onState: (state: SlashState | null) => void;
}

const key = new PluginKey("slashMenu");

/** "/" opens a filterable block menu. The menu itself is React (rich-editor.tsx). */
export function createSlashExtension(bridge: SlashBridge) {
  let index = 0;
  let current: SuggestionProps<SlashItem, SlashItem> | null = null;

  const push = () => {
    if (!current) return bridge.onState(null);
    const props = current;
    bridge.onState({
      items: props.items,
      index,
      rect: props.clientRect?.() ?? null,
      select: (item) => props.command(item),
    });
  };

  return Extension.create({
    name: "slashMenu",
    addProseMirrorPlugins() {
      return [
        Suggestion<SlashItem, SlashItem>({
          editor: this.editor,
          pluginKey: key,
          char: "/",
          allowSpaces: false,
          startOfLine: false,
          items: ({ query }) => {
            const q = query.toLowerCase().trim();
            return bridge
              .getItems()
              .filter((i) => !q || i.label.toLowerCase().includes(q) || i.keywords.includes(q))
              .slice(0, 10);
          },
          command: ({ editor, range, props }) => {
            props.run({ editor, range });
          },
          render: () => ({
            onStart: (props) => {
              index = 0;
              current = props;
              push();
            },
            onUpdate: (props) => {
              current = props;
              index = Math.min(index, Math.max(props.items.length - 1, 0));
              push();
            },
            onKeyDown: ({ event }: SuggestionKeyDownProps) => {
              if (!current || current.items.length === 0) return false;
              const n = current.items.length;
              if (event.key === "ArrowDown") index = (index + 1) % n;
              else if (event.key === "ArrowUp") index = (index - 1 + n) % n;
              else if (event.key === "Enter" || event.key === "Tab") {
                current.command(current.items[index]!);
                return true;
              } else if (event.key === "Escape") {
                current = null;
                push();
                return true;
              } else return false;
              push();
              return true;
            },
            onExit: () => {
              current = null;
              bridge.onState(null);
            },
          }),
        }),
      ];
    },
  });
}
