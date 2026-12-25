/** Whether this is Ctrl+Z for the tool. In a box with something typed in it, it belongs to the box. */
export function isUndo(e: KeyboardEvent): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return false;
  const el = document.activeElement;
  return !((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.value && !el.dataset.still);
}
