import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** A single tooltip layer for existing titled controls, available to mouse and keyboard. */
export function WorkspaceTooltips() {
  const [tip, setTip] = useState<{ text: string; target: HTMLElement } | null>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const tooltipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let target: HTMLElement | null = null;
    let label = "";
    let oldDescription: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
      if (timer) clearTimeout(timer);
      if (target) {
        if (!target.hasAttribute("title")) target.setAttribute("title", label);
        if (oldDescription === null) target.removeAttribute("aria-describedby");
        else target.setAttribute("aria-describedby", oldDescription);
      }
      target = null;
      setTip(null);
    };
    const show = (element: HTMLElement, immediate: boolean) => {
      if (target === element) return;
      hide();
      const text = element.getAttribute("title");
      if (!text) return;
      target = element;
      label = text;
      oldDescription = element.getAttribute("aria-describedby");
      element.removeAttribute("title");
      timer = setTimeout(() => {
        if (target !== element) return;
        element.setAttribute("aria-describedby", [oldDescription, "workspace-tooltip"].filter(Boolean).join(" "));
        setTip({ text, target: element });
      }, immediate ? 0 : 450);
    };
    const find = (node: EventTarget | null) => node instanceof Element ? node.closest<HTMLElement>("[title]") : null;
    const over = (event: MouseEvent) => { const el = find(event.target); if (el) show(el, false); };
    const out = (event: MouseEvent) => { if (target && event.target instanceof Node && target.contains(event.target) && !(event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) && document.activeElement !== target) hide(); };
    const focus = (event: FocusEvent) => { const el = find(event.target); if (el) show(el, true); };
    const blur = (event: FocusEvent) => { if (target && event.target === target) hide(); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    document.addEventListener("mouseover", over); document.addEventListener("mouseout", out);
    document.addEventListener("focusin", focus); document.addEventListener("focusout", blur);
    document.addEventListener("keydown", key); window.addEventListener("scroll", hide, true); window.addEventListener("resize", hide);
    return () => { hide(); document.removeEventListener("mouseover", over); document.removeEventListener("mouseout", out); document.removeEventListener("focusin", focus); document.removeEventListener("focusout", blur); document.removeEventListener("keydown", key); window.removeEventListener("scroll", hide, true); window.removeEventListener("resize", hide); };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !tooltipRef.current) return;
    const anchor = tip.target.getBoundingClientRect();
    const box = tooltipRef.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - box.width - 8, anchor.left + anchor.width / 2 - box.width / 2));
    const below = anchor.bottom + 8;
    const top = below + box.height <= window.innerHeight - 8 ? below : Math.max(8, anchor.top - box.height - 8);
    setPosition({ left, top });
  }, [tip]);

  return tip ? createPortal(<div ref={tooltipRef} id="workspace-tooltip" role="tooltip" className="workspace-tooltip" style={{ left: position.left, top: position.top }}>{tip.text}</div>, document.body) : null;
}
