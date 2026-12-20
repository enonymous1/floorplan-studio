import { useEffect, useRef, useState } from 'react';
import type { PlacedObject } from '../plan';

function ModalShell({
  id, label, onBackdrop, children,
}: {
  id: string;
  label: string;
  onBackdrop: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      id={id}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed inset-0 bg-gray-900/75 flex items-center justify-center z-50"
      onClick={(e) => {
        if (e.target === e.currentTarget) onBackdrop();
      }}
    >
      {children}
    </div>
  );
}

const panelClass = 'bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-lg shadow-xl p-6 w-full';
const cancelClass = 'px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-900 dark:bg-gray-600 dark:hover:bg-gray-500 dark:text-white rounded-md text-sm font-medium';

export function ClearModal({
  onCancel, onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <ModalShell id="clear-modal" label="Clear Canvas" onBackdrop={onCancel}>
      <div className={`${panelClass} max-w-sm`}>
        <h3 className="text-lg font-medium">Clear Canvas</h3>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
          Are you sure you want to delete everything on the canvas? You can undo this
          with Undo (Ctrl+Z).
        </p>
        <div className="mt-4 flex justify-end space-x-3">
          <button type="button" id="cancel-clear" className={cancelClass} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            id="confirm-clear"
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-md text-sm font-medium"
            onClick={onConfirm}
          >
            Confirm Clear
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export interface LabelRequest {
  title: string;
  subtitle: string;
  initialValue: string;
}

export function LabelModal({
  request, onCancel, onConfirm,
}: {
  request: LabelRequest;
  onCancel: () => void;
  onConfirm: (text: string) => void;
}) {
  const [value, setValue] = useState(request.initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <ModalShell id="label-modal" label={request.title} onBackdrop={onCancel}>
      <div className={`${panelClass} max-w-sm`}>
        <h3 id="label-modal-title" className="text-lg font-medium">{request.title}</h3>
        <p id="label-modal-subtitle" className="mt-2 text-sm text-gray-500 dark:text-gray-400">
          {request.subtitle}
        </p>
        <div className="mt-4">
          <input
            ref={inputRef}
            type="text"
            id="label-input"
            className="w-full px-3 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onConfirm(value);
              if (e.key === 'Escape') onCancel();
            }}
          />
        </div>
        <div className="mt-4 flex justify-end space-x-3">
          <button type="button" id="cancel-label" className={cancelClass} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            id="confirm-label"
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-sm font-medium"
            onClick={() => onConfirm(value)}
          >
            OK
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export function ObjectLibraryModal({
  onClose, onPick,
}: {
  onClose: () => void;
  onPick: (kind: PlacedObject['type']) => void;
}) {
  return (
    <ModalShell id="object-library-modal" label="Object Library" onBackdrop={onClose}>
      <div className={`${panelClass} max-w-md`}>
        <div className="flex justify-between items-center">
          <h3 className="text-lg font-medium">Object Library</h3>
          <button
            type="button"
            id="close-object-library"
            aria-label="Close object library"
            className="text-gray-400 hover:text-gray-900 dark:hover:text-white text-2xl leading-none"
            onClick={onClose}
          >
            &times;
          </button>
        </div>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
          Select an object to place on the canvas.
        </p>
        <div className="mt-4 grid grid-cols-3 gap-4">
          <button
            type="button"
            className="object-btn flex flex-col items-center p-3 bg-gray-100 hover:bg-indigo-600 hover:text-white dark:bg-gray-700 rounded-md transition-colors"
            data-object-type="stairs"
            onClick={() => onPick('stairs')}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round"
            >
              <path d="M4 19h16M4 14h16M4 9h16M4 4h16" />
            </svg>
            <span className="mt-2 text-xs">Stairs</span>
          </button>
          <button
            type="button"
            className="object-btn flex flex-col items-center p-3 bg-gray-100 hover:bg-indigo-600 hover:text-white dark:bg-gray-700 rounded-md transition-colors"
            data-object-type="road"
            onClick={() => onPick('road')}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round"
            >
              <path d="M4 4v16" />
              <path d="M20 4v16" />
              <path d="M12 4v2.5" />
              <path d="M12 10.5v3" />
              <path d="M12 17.5v2.5" />
            </svg>
            <span className="mt-2 text-xs">Road</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
