import type { ReactNode } from "react";
import { Button, Modal, Notice } from "../ui";

/** One action inside a section: a title, its controls, and a line on what it does. */
export function Step(p: { title: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="col gap-s">
      <h4 className="h3">{p.title}</h4>
      {p.children}
      {p.note && <p className="hint">{p.note}</p>}
    </div>
  );
}

/** Inputs and a button on one line, wrapping on a narrow screen. */
export function Line(p: { children: ReactNode }) {
  return <div className="row wrap aline" style={{ alignItems: "stretch" }}>{p.children}</div>;
}

/** A flexible slot for an input inside a Line. */
export function Slot(p: { children: ReactNode; min?: number }) {
  return <div className="grow aslot" style={{ minWidth: p.min ?? 150, flexBasis: p.min ?? 150 }}>{p.children}</div>;
}

export const ADMIN_ONLY = "Only the platform admin wallet can do this";

/** Asks before a risky action. `onConfirm` may be async: the dialog closes when it settles. */
export function Confirm(p: {
  title: ReactNode; children: ReactNode; action: string; danger?: boolean; onConfirm: () => unknown; onClose: () => void;
}) {
  return (
    <Modal title={p.title} onClose={p.onClose}>
      <Notice kind={p.danger ? "danger" : "warn"}>{p.children}</Notice>
      <div className="row mt" style={{ justifyContent: "flex-end" }}>
        <Button onClick={p.onClose}>Cancel</Button>
        <Button kind={p.danger ? "danger" : "primary"} onClick={async () => { await p.onConfirm(); p.onClose(); }}>{p.action}</Button>
      </div>
    </Modal>
  );
}
