/**
 * Privacy mode: dollar amounts are hidden everywhere on screen, percentages
 * and chart shapes stay. Amounts formatted by the app are hidden at the source
 * (makeFmt); this catches the rest (sentences built in the model and values
 * read straight from the sheet) by masking text on the page as it is drawn.
 */
import { useEffect } from 'react';
import { hideMoney } from './format';

const ORIGINAL = new WeakMap<Text, string>();

function maskNode(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const t = node as Text;
    const v = t.nodeValue ?? '';
    const masked = hideMoney(v);
    if (masked !== v) {
      ORIGINAL.set(t, v);
      t.nodeValue = masked;
    }
    return;
  }
  const el = node as Element;
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
  for (const c of Array.from(node.childNodes)) maskNode(c);
}

function unmaskNode(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const t = node as Text;
    const v = ORIGINAL.get(t);
    if (v != null && hideMoney(v) === t.nodeValue) t.nodeValue = v;
    ORIGINAL.delete(t);
    return;
  }
  for (const c of Array.from(node.childNodes)) unmaskNode(c);
}

/** While `on`, keeps every dollar amount inside the element with this id masked. */
export function usePrivacyMask(rootId: string, on: boolean): void {
  useEffect(() => {
    const root = document.getElementById(rootId);
    if (!root || !on) return;
    maskNode(root);
    const obs = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') maskNode(m.target);
        else m.addedNodes.forEach(maskNode);
      }
    });
    obs.observe(root, { subtree: true, childList: true, characterData: true });
    return () => {
      obs.disconnect();
      unmaskNode(root);
    };
  }, [rootId, on]);
}
