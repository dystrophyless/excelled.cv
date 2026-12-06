import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import type { SkillsAnalysis } from "../model";
import styles from "./waiting.module.css";

/*
 * The waiting treatment, compact. Only facts the server knows are shown: the file is checked, then it is sent to the AI
 * service and read (`sentAt`), and how long it has been (`startedAt` against the server's clock `serverNow`, so a reload
 * continues the same count). The moving element is the document itself, drawn in the file row: while the file is checked its
 * lines wake in turn; once it is with the service a flat band sweeps down the page. It never fills, counts or promises a
 * result. prefers-reduced-motion: nothing moves; the phases and the timer carry the state.
 */

export const formatElapsed = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Seconds since `startedAt`, counted on the server's clock (`serverNow` is the time of the response) and ticking each second. */
export function useElapsed(startedAt: string, serverNow: string): number {
  const base = Math.max(0, Date.parse(serverNow) - Date.parse(startedAt));
  const seen = useRef({ serverNow, at: Date.now() });
  if (seen.current.serverNow !== serverNow) seen.current = { serverNow, at: Date.now() };
  const read = () => Math.floor((base + Date.now() - seen.current.at) / 1000);
  const [value, setValue] = useState(read);
  useEffect(() => {
    setValue(read());
    const id = window.setInterval(() => setValue(read()), 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startedAt, serverNow]);
  return value;
}

export type Running = NonNullable<SkillsAnalysis["running"]>;

/** The CV drawn as a page of text, scaled to the height it is given. `phase`: still (ready) · checking · reading. */
export function DocumentMark({ phase }: { phase: "still" | "checking" | "reading" }) {
  return (
    <span className={styles.doc} data-phase={phase} aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => <span key={i} className={styles.line} />)}
      <span className={styles.scan} />
    </span>
  );
}

/** The big number. Hidden from screen readers (it would announce every second); the phase line is announced instead. */
function Elapsed({ running, serverNow }: { running: Running; serverNow: string }) {
  const s = useElapsed(running.startedAt, serverNow);
  return (
    <p className={styles.elapsed} data-testid="skills-elapsed" aria-hidden="true">
      <span className={styles.elapsedLabel}>Elapsed</span>
      <span className={styles.elapsedValue}>{formatElapsed(s)}</span>
    </p>
  );
}

/**
 * One anchor for two states. Ready: the document stands still, with what happens next beside it. Reading: the same document, in
 * the same place and size, comes alive; the timer and the two real phases fade in beside it. Nothing around it moves.
 * It scales with the height of the middle of the panel (about 120 px on a phone, up to 200 px).
 */
export function DocumentHero({ running, serverNow }: { running: Running | null; serverNow: string }) {
  const sent = Boolean(running?.sentAt);
  return (
    <div className={styles.hero} data-testid={running ? "skills-waiting" : "skills-how"}>
      {running && <p className="sr-only" role="status">{sent ? "Sent to the AI service. Reading your CV." : "Checking your file."}</p>}
      <DocumentMark phase={!running ? "still" : sent ? "reading" : "checking"} />
      {running ? (
        <div key="running" className={`${styles.heroText} ${styles.fade}`}>
          <Elapsed running={running} serverNow={serverNow} />
          <ol className={styles.phaseList} aria-hidden="true">
            <li className={styles.phase} data-state={sent ? "done" : "active"}>
              <span className={styles.mark}>{sent ? <Icon name="check" size={12} strokeWidth={3} /> : <span className={styles.dot} />}</span>
              <span className={styles.text}>Checking your file</span>
            </li>
            <li className={styles.phase} data-state={sent ? "active" : "pending"}>
              <span className={styles.mark}>{sent ? <span className={styles.dot} /> : null}</span>
              <span className={styles.text}>
                {sent ? "Sent to the AI service, reading your CV" : "Read your CV"}
                {sent && <span className={styles.note}>This can take up to 3 minutes.</span>}
              </span>
            </li>
          </ol>
        </div>
      ) : (
        <p key="ready" className={styles.readyText}>Choose which skills to keep. Nothing is added to your profile until you save.</p>
      )}
    </div>
  );
}
