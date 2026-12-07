import { useState } from "react";
import { StateSwitcher, useViewState } from "@/components/dev";
import { buildMatches, type MatchesState } from "@/features/matches/mocks";
import { MatchesView } from "@/features/matches/views/MatchesView";

/*
 * Split view — approved archetype (010 Matches, round 7 B). A short ranked set made for the user: a quiet index
 * (vertical tablist, MatchBars + percent first) on the left, one reading tray on the right; below 1024 the index is the
 * page and a row opens the reading content in a Modal. It renders the real MatchesView with mock data (no copies).
 * See design-system/templates.md § Split view and patterns.md § 18.
 */

const STATES = ["default", "loading", "empty", "error"] as const;

export function SplitTemplate() {
  const state = useViewState(STATES);
  const [selected, setSelected] = useState<string | null>(null);
  const view: MatchesState = state === "loading" ? "loading" : state === "empty" ? "no-matches" : state === "error" ? "error" : "ready";
  return (
    <>
      <MatchesView
        state={view}
        items={view === "ready" ? buildMatches() : undefined}
        selectedId={selected}
        onSelect={setSelected}
        onRetry={() => undefined}
        detailHref={() => "/styleguide/templates/detail"}
        browseHref="/styleguide/templates/browse"
        skillsHref="/styleguide/templates/profile"
      />
      <StateSwitcher states={STATES} />
    </>
  );
}
