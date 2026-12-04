import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Stack } from "@/components/layout";
import { Alert, Button, Modal, TextareaField, ThinkingLoader } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import type { RefinementQuestion } from "../model";
import { REFINEMENT_ACTION } from "./parts";
import styles from "./analysis.module.css";

const ENDPOINT = "/api/student/profile-analysis/comparison/refinements";
const ANSWER_LIMIT = 4_000;

type Answer =
  | { index: number; action: "answer"; answer: string }
  | { index: number; action: "not_measured" };
type Result =
  | { action: "generate_rewrite"; before: string; after: string; explanation: string }
  | { action: "preserve_original"; original_text: string; guidance: string };
type Draft = { text: string; notMeasured: boolean };

const EMPTY_DRAFT: Draft = { text: "", notMeasured: false };

type Props = {
  accountId: number;
  runId: string;
  recommendationId: string;
  questions: RefinementQuestion[];
  title: string;
  onClose: () => void;
  onGoToEdit: () => void;
  onSessionError?: (error: unknown) => boolean;
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback;
}

function Wording({ label, text }: { label: string; text: string }) {
  return (
    <section className={styles.example} aria-label={label}>
      <h3 className={styles.exampleLabel}>{label}</h3>
      <p className={styles.exampleText} style={{ whiteSpace: "pre-wrap" }}>{text}</p>
    </section>
  );
}

export function ComparisonRefinement({ accountId, runId, recommendationId, questions, title, onClose, onGoToEdit, onSessionError }: Props) {
  const requestInFlight = useRef(false);
  const mounted = useRef(false);
  const resultAction = useRef<HTMLButtonElement>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (result) resultAction.current?.focus();
  }, [result]);

  const updateDraft = (index: number, change: Partial<Draft>) => {
    setDrafts((previous) => ({ ...previous, [index]: { ...(previous[index] ?? EMPTY_DRAFT), ...change } }));
  };

  const submit = async () => {
    if (result || requestInFlight.current) return;
    requestInFlight.current = true;
    const answers = questions.flatMap<Answer>((_, index) => {
      const draft = drafts[index] ?? EMPTY_DRAFT;
      if (draft.notMeasured) return [{ index, action: "not_measured" }];
      const answer = draft.text.trim();
      return answer ? [{ index, action: "answer", answer }] : [];
    });
    setPending(true);
    setError("");
    try {
      const next = await api<Result>(ENDPOINT, {
        method: "POST",
        json: { account_id: accountId, run_id: runId, recommendation_id: recommendationId, answers },
      });
      if (mounted.current) setResult(next);
    } catch (failure) {
      if (mounted.current && !onSessionError?.(failure)) {
        setError(errorMessage(failure, "Could not get suggested wording. Try again."));
      }
    } finally {
      requestInFlight.current = false;
      if (mounted.current) setPending(false);
    }
  };

  const copy = async (text: string) => {
    setError("");
    setCopied(false);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError("Couldn't copy the rewrite. You can select and copy the suggested text.");
    }
  };

  const rewrite = result?.action === "generate_rewrite" ? result : null;
  const original = result?.action === "preserve_original" ? result : null;

  return (
    <Modal
      open
      title={REFINEMENT_ACTION}
      description={title}
      onClose={() => { if (!requestInFlight.current) onClose(); }}
      busy={pending}
      data-testid="comparison-refinement"
      footer={rewrite ? (
        <>
          <Button variant="secondary" icon={<Icon name="edit" />} onClick={onGoToEdit}>Edit in profile</Button>
          <Button ref={resultAction} onClick={() => void copy(rewrite.after)}>Copy suggested wording</Button>
        </>
      ) : original ? (
        <Button ref={resultAction} onClick={onClose}>Done</Button>
      ) : (
        <Button loading={pending} disabled={pending} onClick={() => void submit()}>Get suggested wording</Button>
      )}
    >
      <Stack gap={12}>
        {error && <Alert tone="error">{error}</Alert>}
        {!result && (
          <>
            <p className={styles.panelBody}>Leave any question blank to skip it.</p>
            {questions.map(({ question, dimension }, index) => {
              const draft = drafts[index] ?? EMPTY_DRAFT;
              return (
                <Stack key={index} gap={4}>
                  <TextareaField
                    data-autofocus={index === 0 ? "" : undefined}
                    label={question}
                    placeholder="Your answer"
                    value={draft.notMeasured ? "" : draft.text}
                    onChange={(event) => updateDraft(index, { text: event.target.value })}
                    maxLength={ANSWER_LIMIT}
                    rows={2}
                    readOnly={pending || draft.notMeasured}
                  />
                  {dimension === "quantification" && (
                    <div>
                      <Button
                        size="sm"
                        variant={draft.notMeasured ? "secondary" : "ghost"}
                        aria-pressed={draft.notMeasured}
                        disabled={pending}
                        onClick={() => updateDraft(index, { notMeasured: !draft.notMeasured })}
                      >
                        Not measured
                      </Button>
                    </div>
                  )}
                </Stack>
              );
            })}
            {pending && <ThinkingLoader phases={["AI is preparing suggested wording"]} />}
          </>
        )}
        {rewrite && (
          <>
            <Wording label="Before" text={rewrite.before} />
            <Wording label="After" text={rewrite.after} />
            <p className={styles.panelBody}>{rewrite.explanation}</p>
            <p className={styles.panelBody}>You can copy this wording into your profile.</p>
            {copied && <Alert tone="success">Wording copied.</Alert>}
          </>
        )}
        {original && (
          <>
            <Wording label="Original" text={original.original_text} />
            <Alert title="Keep your original wording">{original.guidance}</Alert>
          </>
        )}
      </Stack>
    </Modal>
  );
}
