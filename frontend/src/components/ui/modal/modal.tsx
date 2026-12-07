import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import styles from "./modal.module.css";

/*
 * Modal built on the native <dialog>: focus trap, Esc, inert background and top layer for free.
 * Shape: white card on a gray tray; footer buttons sit on the tray (primary rightmost).
 */

export type ModalProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Buttons, rendered on the tray below the card */
  footer?: ReactNode;
  size?: "md" | "lg";
  /** "content": footer buttons align with the card's content edges (Novio, 008 flow) */
  footerInset?: "default" | "content";
  /** Close on backdrop click (default true). Turn off for forms with unsaved input. */
  dismissible?: boolean;
  /** A request is running (Novio): Close X is disabled and Esc and the backdrop do nothing until it ends. Default false. */
  busy?: boolean;
  /** "visible" lets a popover (DateField calendar) extend past the card; use only for short forms */
  overflow?: "auto" | "visible";
  "data-testid"?: string;
};

export function Modal({
  open, onClose, title, description, children, footer, size = "md", footerInset = "default", dismissible = true, busy = false, overflow = "auto", ...rest
}: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Novio: a safe default button can ask for the first focus (data-autofocus) instead of the Close X
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      data-size={size}
      data-overflow={overflow === "visible" ? "visible" : undefined}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        // The backdrop belongs to the <dialog>, so check the click landed outside its box (the tray counts as inside)
        if (!dismissible || busy || event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        const inside =
          event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
        if (!inside) onClose();
      }}
      {...rest}
    >
      {open && (
        <>
          <div className={styles.card}>
            <div className={styles.head}>
              <h2 id={titleId} className={styles.title}>{title}</h2>
              <button type="button" className={styles.close} onClick={onClose} disabled={busy} aria-label="Close">
                <Icon name="close" size={16} />
              </button>
            </div>
            {/* only this part scrolls: the title and Close stay in view on short screens and at high zoom */}
            {(description || children) && (
              <div className={styles.scroll}>
                {description && <p id={descriptionId} className={styles.description}>{description}</p>}
                {children && <div className={styles.body}>{children}</div>}
              </div>
            )}
          </div>
          {footer && <div className={styles.footer} data-inset={footerInset === "content" ? "content" : undefined}>{footer}</div>}
        </>
      )}
    </dialog>
  );
}
