import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ThemeMode } from '../theme';

export type Tool =
  | 'select' | 'wall' | 'rect' | 'door' | 'window'
  | 'objects' | 'label' | 'dim' | 'eraser' | 'placeObject';

interface ToolDef {
  tool: Tool;
  label: string;
  title: string;
  path: React.ReactNode;
}

const iconProps = {
  xmlns: 'http://www.w3.org/2000/svg',
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const TOOLS: ToolDef[] = [
  {
    tool: 'select',
    label: 'Select',
    title: 'Select & Move (V)',
    path: <path d="m4 4 7.07 17 2.51-7.39 7.39-2.51L4 4z" />,
  },
  {
    tool: 'wall',
    label: 'Wall',
    title: 'Wall (W)',
    path: <line x1="3" y1="21" x2="21" y2="3" />,
  },
  {
    tool: 'rect',
    label: 'Room',
    title: 'Room (R)',
    path: <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />,
  },
  {
    tool: 'door',
    label: 'Door',
    title: 'Door/Opening (D)',
    path: (
      <>
        <path d="M18 20V6a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v14" />
        <path d="M2 20h20" />
        <path d="M14 12v.01" />
      </>
    ),
  },
  {
    tool: 'window',
    label: 'Window',
    title: 'Window (I)',
    path: <path d="M2 12h20M12 2v20M2 12h20M12 2v20M5 2v20M19 2v20" />,
  },
  {
    tool: 'objects',
    label: 'Objects',
    title: 'Place Object (O)',
    path: (
      <>
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
        <line x1="12" y1="22.08" x2="12" y2="12" />
      </>
    ),
  },
  {
    tool: 'label',
    label: 'Label',
    title: 'Label (T)',
    path: <path d="M5 4h14M12 4v16M10 10h4" />,
  },
  {
    tool: 'dim',
    label: 'Dimension',
    title: 'Dimension (M)',
    path: <path d="M5 12h14M5 12l4 4M5 12l4-4M19 12l-4 4M19 12l-4-4" />,
  },
  {
    tool: 'eraser',
    label: 'Eraser',
    title: 'Eraser (E)',
    path: (
      <>
        <path d="M20.24 7.76l-4.5-4.5a2 2 0 0 0-2.83 0L6 10.17l-4 4 2.83 2.83 4-4L15.83 20a2 2 0 0 0 2.83 0l2.41-2.41a2 2 0 0 0 0-2.83l-4.83-4.83z" />
        <path d="m22 2-2.5 2.5" />
      </>
    ),
  },
];

function SunIcon() {
  return (
    <svg {...iconProps} width={20} height={20} aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg {...iconProps} width={20} height={20} aria-hidden="true">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" />
    </svg>
  );
}

function HalfIcon() {
  return (
    <svg {...iconProps} width={20} height={20} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none" />
    </svg>
  );
}

const THEME_OPTIONS: { mode: ThemeMode; label: string; icon: React.ReactNode; color: string }[] = [
  { mode: 'light', label: 'Light', icon: <SunIcon />, color: 'text-amber-500' },
  { mode: 'dark', label: 'Dark', icon: <MoonIcon />, color: 'text-blue-500' },
  { mode: 'auto', label: 'Auto', icon: <HalfIcon />, color: 'text-gray-500 dark:text-gray-300' },
];

export function ThemeMenu({
  mode, onChange,
}: {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const active = THEME_OPTIONS.find((o) => o.mode === mode) ?? THEME_OPTIONS[2]!;

  // The menu is portalled to <body> and fixed-positioned from the
  // button rect. Rendered in place it sat inside the sidebar's
  // overflow-y-auto scroll box, which clipped everything past the
  // sidebar's right edge to a sliver (v3.0.1 bug, Justin's
  // screenshot 2026-12-20).
  const MENU_WIDTH = 144;
  const MENU_HEIGHT = 132;
  const placeMenu = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.max(8, Math.min(rect.right + 8, window.innerWidth - MENU_WIDTH - 8));
    const top = Math.max(8, Math.min(rect.top, window.innerHeight - MENU_HEIGHT - 8));
    setMenuPos({ left, top });
  };

  useEffect(() => {
    if (!open) return undefined;
    placeMenu();
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', placeMenu);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', placeMenu);
    };
    // placeMenu reads only refs and window; stable enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        id="theme-menu-btn"
        aria-label={`Theme: ${active.label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`Theme: ${active.label}`}
        className={`p-2 rounded-lg hover:bg-indigo-500/20 transition-colors ${active.color}`}
        onClick={() => setOpen((v) => !v)}
      >
        {active.icon}
      </button>
      {open && menuPos && createPortal(
        <div
          ref={menuRef}
          id="theme-menu"
          role="menu"
          style={{ left: menuPos.left, top: menuPos.top, width: MENU_WIDTH }}
          className="fixed z-[100] rounded-lg shadow-xl border border-gray-300 bg-white text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white py-1"
        >
          {THEME_OPTIONS.map((option) => (
            <button
              key={option.mode}
              type="button"
              role="menuitemradio"
              aria-checked={option.mode === mode}
              className={`flex w-full items-center gap-2 px-3 py-2 text-sm text-left hover:bg-indigo-500/15 ${
                option.mode === mode ? 'bg-indigo-500/20 font-medium' : ''
              }`}
              onClick={() => {
                onChange(option.mode);
                setOpen(false);
              }}
            >
              <span className={option.color}>{option.icon}</span>
              <span className="flex-1">{option.label}</span>
              {option.mode === mode && <span aria-hidden="true">&#10003;</span>}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

export interface ToolbarProps {
  tool: Tool;
  onTool: (tool: Tool) => void;
  themeMode: ThemeMode;
  onThemeMode: (mode: ThemeMode) => void;
  showDimensions: boolean;
  onShowDimensions: (show: boolean) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onExportJson: () => void;
  onExportYaml: () => void;
  onImport: () => void;
  onLoadSample: () => void;
  onClear: () => void;
}

export function Toolbar(props: ToolbarProps) {
  // 144px wide via --sidebar-w (index.css; 124px under 640px
  // viewport, App.tsx margin mirrors the same variable). At
  // 124px with the old global scrollbar-gutter the Plan buttons
  // had 80px of inner width and their labels wrapped; labelled
  // tool rows also fill the taller sidebar deliberately instead
  // of a skinny icon column over a void (v3.0.2 screenshot).
  return (
    <div
      id="toolbar"
      className="w-[var(--sidebar-w)] bg-gray-100 text-gray-900 dark:bg-gray-900 dark:text-white shadow-lg z-10 fixed left-0 top-0 bottom-0 flex flex-col overflow-hidden"
    >
      {/* Frozen header: title and theme button stay pinned while
          the tool list below scrolls at short viewport heights. */}
      <div
        id="toolbar-header"
        className="shrink-0 w-full flex items-center justify-between gap-1 px-4 pt-3 pb-2 border-b border-gray-300 dark:border-gray-700"
      >
        <h1 className="text-lg font-bold text-indigo-600 dark:text-indigo-400">Tools</h1>
        <ThemeMenu mode={props.themeMode} onChange={props.onThemeMode} />
      </div>
      <div
        id="toolbar-scroll"
        className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden p-3 flex flex-col items-center gap-2"
      >
      {TOOLS.map(({ tool, label, title, path }) => (
        <button
          key={tool}
          type="button"
          id={`${tool}-tool`}
          title={title}
          aria-pressed={props.tool === tool}
          className={`tool-btn row rounded-lg hover:bg-indigo-500 transition-colors ${
            props.tool === tool ? 'active' : ''
          }`}
          onClick={() => props.onTool(tool)}
        >
          <svg {...iconProps}>{path}</svg>
          <span className="hidden min-[641px]:inline">{label}</span>
        </button>
      ))}
      <div className="flex-1 min-h-4" />
      <div className="w-full p-2 text-center border-t border-gray-300 dark:border-gray-700">
        <label
          htmlFor="show-dims-toggle"
          className="flex flex-col items-center justify-center gap-1 text-xs cursor-pointer whitespace-nowrap text-gray-700 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
        >
          <input
            type="checkbox"
            id="show-dims-toggle"
            className="h-4 w-4 accent-indigo-500"
            checked={props.showDimensions}
            onChange={(e) => props.onShowDimensions(e.target.checked)}
          />
          <span className="text-xs leading-tight">Show Dimensions</span>
        </label>
      </div>
      <div className="w-full flex justify-center space-x-2 p-2 border-t border-gray-300 dark:border-gray-700">
        <button
          type="button"
          id="undo-btn"
          className="tool-btn small p-2 rounded-lg hover:bg-indigo-500 transition-colors"
          title="Undo (Ctrl+Z)"
          disabled={!props.canUndo}
          onClick={props.onUndo}
        >
          <svg {...iconProps}>
            <path d="M3 7v6h6" />
            <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
          </svg>
        </button>
        <button
          type="button"
          id="redo-btn"
          className="tool-btn small p-2 rounded-lg hover:bg-indigo-500 transition-colors"
          title="Redo (Ctrl+Y)"
          disabled={!props.canRedo}
          onClick={props.onRedo}
        >
          <svg {...iconProps}>
            <path d="M21 7v6h-6" />
            <path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13" />
          </svg>
        </button>
      </div>
      <div className="w-full flex flex-col gap-2 border-t border-gray-300 dark:border-gray-700 pt-3">
        <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 text-center">Plan</span>
        <button
          type="button"
          id="export-json-btn"
          className="w-full px-2 py-2 rounded-lg whitespace-nowrap bg-indigo-600 hover:bg-indigo-500 text-white transition-colors text-xs font-medium leading-tight text-center"
          title="Download the plan as JSON (readable by the renderer)"
          onClick={props.onExportJson}
        >
          Export JSON
        </button>
        <button
          type="button"
          id="export-yaml-btn"
          className="w-full px-2 py-2 rounded-lg whitespace-nowrap bg-indigo-600 hover:bg-indigo-500 text-white transition-colors text-xs font-medium leading-tight text-center"
          title="Download the plan as YAML (readable by the renderer)"
          onClick={props.onExportYaml}
        >
          Export YAML
        </button>
        <button
          type="button"
          id="import-btn"
          className="w-full px-2 py-2 rounded-lg whitespace-nowrap bg-gray-200 hover:bg-gray-300 text-gray-900 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-white transition-colors text-xs font-medium leading-tight text-center"
          title="Import a plan JSON file exported from this editor"
          onClick={props.onImport}
        >
          Import JSON
        </button>
        <button
          type="button"
          id="load-sample-btn"
          className="w-full px-2 py-2 rounded-lg whitespace-nowrap bg-gray-200 hover:bg-gray-300 text-gray-900 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-white transition-colors text-xs font-medium leading-tight text-center"
          title="Load the bundled sample plan (the house from examples/floor_plan.yaml)"
          onClick={props.onLoadSample}
        >
          Load sample
        </button>
      </div>
      <button
        type="button"
        id="clear-canvas"
        className="w-full p-2 rounded-lg bg-red-600 hover:bg-red-700 text-white transition-colors flex items-center justify-center space-x-2"
        title="Clear Canvas (Ctrl+Backspace)"
        onClick={props.onClear}
      >
        <svg {...iconProps} width={20} height={20}>
          <polyline points="3 6 5 6 21 6" />
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          <line x1="10" y1="11" x2="10" y2="17" />
          <line x1="14" y1="11" x2="14" y2="17" />
        </svg>
        <span>Clear</span>
      </button>
      </div>
    </div>
  );
}
