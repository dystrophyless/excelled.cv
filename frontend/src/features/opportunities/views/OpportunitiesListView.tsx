import { useEffect, useRef, useState, type ReactNode } from "react";
import { StudentLayout } from "@/app/layouts";
import { Cluster, PageBody, Show, Stack, Toolbar, TwoColumn } from "@/components/layout";
import { VacancyCard, type VacancySummary } from "@/components/domain";
import { Icon } from "@/components/icons";
import {
  Button, Chip, Container, EmptyState, FilterMenu, Modal, PageHeader, Pagination, SearchField, SegmentedControl, SelectField, Skeleton,
  Tray, type FilterGroup, type FilterValue,
} from "@/components/ui";
import {
  KIND_OPTIONS, SORT_OPTIONS, deadlineInfo, filterCount, hasFilters, pluralOpportunities, postedAgo,
  type OpportunityCatalog, type OpportunityItem, type OpportunityKind, type OpportunityPage, type OpportunityQuery, type OpportunitySort,
} from "../model";
import { FIELD_SECTIONS, splitSections } from "@/lib/field-groups";
import { formatSalary } from "@/lib/money";
import { optionLabel } from "@/features/company-vacancies/model";
import { matchSummary, percentOf } from "./matchParts";
import styles from "./opportunities.module.css";

/*
 * Browse archetype: the student's list of active opportunities.
 * Presentational: data, query and callbacks in, JSX out. The page (or the prototype) owns the address, the fetching and the
 * 250 ms debounce is here only for the typing itself. `match` and `save` are slots for the later matching and saving
 * features: the application never passes them, so the list is complete without them (research R11).
 */

export type OpportunitiesListState = "ready" | "loading" | "updating" | "error";

export type OpportunitiesListViewProps = {
  state: OpportunitiesListState;
  catalog: OpportunityCatalog;
  query: OpportunityQuery;
  /** Any change of search, type, filters or sort also resets the page to 1 (done here); a page change passes only `page` */
  onQueryChange: (patch: Partial<OpportunityQuery>) => void;
  onClear: () => void;
  /** Absent while loading / failed */
  data?: OpportunityPage;
  /** ISO date; deadlines are relative to it */
  today: string;
  detailHref: (id: string) => string;
  /** Router state the card link carries to the details page (the list's query, so Back restores it) */
  detailState?: unknown;
  onRetry: () => void;
  /** Set to the history entry's key only when the address changed by browser Back / Forward: a pending keystroke is dropped then */
  syncKey?: string;
  /** Opens the mobile filters sheet on first render (prototype state) */
  initialFiltersOpen?: boolean;
  /** Later feature — bookmark per card. Never passed by the application. */
  save?: { saved: ReadonlySet<string>; onToggle: (item: OpportunityItem) => void };
  /** Later feature — Apply. Returns the status tag of an opportunity the student applied to (shown in the card footer), else nothing. */
  applied?: (id: string) => ReactNode;
};

const SEARCH_DELAY = 250;
const SEARCH_MAX = 120;

/**
 * The search text is typed locally and sent after a short pause. Only a change that did not come from this field (Clear
 * filters, Back) replaces it: the address holds the trimmed text, so our own commit coming back must never overwrite what
 * is being typed (a trailing space, keys typed after the commit).
 */
function useSearchDraft(value: string, onCommit: (v: string) => void, syncKey?: string) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  const [committed, setCommitted] = useState(value);
  const [seenKey, setSeenKey] = useState(syncKey);
  const timer = useRef<number | undefined>(undefined);
  // Back / Forward replaced the address: show it and drop a keystroke still waiting for its pause
  if (seenKey !== syncKey) {
    setSeenKey(syncKey);
    if (syncKey) {
      setSeen(value);
      setDraft(value);
      setCommitted(value);
    }
  }
  useEffect(() => { if (syncKey) window.clearTimeout(timer.current); }, [syncKey]);
  if (seen !== value) {
    setSeen(value);
    if (value !== committed.trim()) {
      setDraft(value);
      setCommitted(value);
    }
  }
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const change = (next: string) => {
    setDraft(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setCommitted(next);
      onCommit(next);
    }, SEARCH_DELAY);
  };
  /** Empties the field at once and cancels a pending commit (Clear filters) */
  const clear = () => {
    window.clearTimeout(timer.current);
    setDraft("");
    setCommitted("");
  };
  return [draft, change, clear] as const;
}

function summaryOf(o: OpportunityItem, p: OpportunitiesListViewProps): VacancySummary {
  const { catalog } = p;
  return {
    id: o.id,
    title: o.title,
    company: o.company.name,
    type: (optionLabel(p.catalog.types, o.type) ?? "Internship") as VacancySummary["type"],
    location: optionLabel(p.catalog.cities, o.city) ?? "",
    format: (optionLabel(p.catalog.formats, o.format) ?? "On-site") as VacancySummary["format"],
    duration: o.duration ?? undefined,
    salary: formatSalary(o.salary, catalog.currencies) ?? undefined,
    postedAgo: postedAgo(o.publishedOn, p.today),
    // the list shows the Required skills; Nice to have are on the details page
    skills: o.requiredSkills.map((name) => ({ name, required: true })),
    match: percentOf(o.match),
  };
}

export function OpportunitiesListView(p: OpportunitiesListViewProps) {
  const { query, catalog } = p;
  const [filtersOpen, setFiltersOpen] = useState(Boolean(p.initialFiltersOpen));
  const [draft, setDraft, clearDraft] = useSearchDraft(query.q, (q) => p.onQueryChange({ q, page: 1 }), p.syncKey);
  const clearAll = () => {
    clearDraft();
    p.onClear();
  };
  const loading = p.state === "loading";
  const updating = p.state === "updating";
  const total = p.data?.total ?? 0;
  const narrowed = hasFilters(query);

  // 014: the 25 fields are two collapsible groups (IT / Non-IT, Other last in the second); a catalog without groups stays one "Field" group
  const sections = splitSections(catalog.fields);
  const asOptions = (list: typeof catalog.fields) => list.map((o) => ({ id: o.value, label: o.label }));
  const fieldGroups: FilterGroup[] = sections.grouped
    ? [
        { id: "field_it", label: FIELD_SECTIONS.it, options: asOptions(sections.it) },
        { id: "field_non_it", label: FIELD_SECTIONS.nonIt, options: asOptions(sections.nonIt) },
      ]
    : [{ id: "field", label: "Field", options: asOptions(catalog.fields) }];
  // FilterMenu reads defaultOpen once on mount, so it is mounted only when the catalog is here: a group holding a picked field
  // (?field=finance) starts open, and nothing remounts later (no reset of collapsed groups or focus)
  const menuReady = catalog.fields.length > 0 || p.state !== "loading";
  const groups: FilterGroup[] = [
    { id: "format", label: "Format", options: catalog.formats.map((o) => ({ id: o.value, label: o.label })) },
    { id: "city", label: "City", options: catalog.cities.map((o) => ({ id: o.value, label: o.label })) },
    ...fieldGroups,
  ];
  const inGroup = (g: FilterGroup) => query.field.filter((v) => g.options.some((o) => o.id === v));
  const value: FilterValue = { format: query.format, city: query.city, ...Object.fromEntries(fieldGroups.map((g) => [g.id, inGroup(g)])) };
  const setFilters = (next: FilterValue) =>
    p.onQueryChange({ format: next.format ?? [], city: next.city ?? [], field: fieldGroups.flatMap((g) => next[g.id] ?? []), page: 1 });
  const chips = groups.flatMap((g) => (value[g.id] ?? []).map((id) => ({ group: g.id, id, label: g.options.find((o) => o.id === id)?.label ?? id })));
  const picked = filterCount(query);
  // the sheet's own title says "Filters"; the menu's header reports the choice instead of repeating it
  const menu = (title?: string) =>
    menuReady ? (
      <FilterMenu groups={groups} value={value} onChange={setFilters} defaultOpen={["format", "city", ...fieldGroups.filter((g) => inGroup(g).length > 0).map((g) => g.id)]} hints={false} title={title} />
    ) : (
      <Stack gap={12} data-testid="filters-loading" aria-hidden>
        <Skeleton width="60%" height={14} />
        <Skeleton width="100%" height={12} />
        <Skeleton width="80%" height={12} />
        <Skeleton width="90%" height={12} />
      </Stack>
    );

  const sortOptions = SORT_OPTIONS;
  const sortValue = sortOptions.some((o) => o.value === query.sort) ? query.sort : "newest";
  const pageCount = p.data ? Math.max(1, Math.ceil(p.data.total / p.data.pageSize)) : 1;
  const noneYet = p.state !== "loading" && p.state !== "error" && p.data && total === 0 && !narrowed;
  const noResults = p.state !== "loading" && p.state !== "error" && p.data && total === 0 && narrowed;

  // nothing exists yet: no controls to use, only the header and the message
  if (noneYet) {
    return (
      <StudentLayout>
        <Container>
          <PageHeader title="Opportunities" description="Internships, vacancies and research projects open for applications." />
          <PageBody>
            <Tray data-testid="opportunities-none-yet">
              <EmptyState
                icon={<Icon name="vacancy" size={20} />}
                title="No opportunities yet"
                description="Active internships, vacancies and research projects will appear here."
              />
            </Tray>
          </PageBody>
        </Container>
      </StudentLayout>
    );
  }

  return (
    <StudentLayout>
      <Container>
        <PageHeader title="Opportunities" description="Internships, vacancies and research projects open for applications." />
        <PageBody>
          <Toolbar
            start={
              <>
                <SearchField
                  label="Search opportunities"
                  placeholder="Title, company or skill"
                  value={draft}
                  onChange={setDraft}
                  maxLength={SEARCH_MAX}
                />
                <Show below="lg">
                  <Button variant="secondary" icon={<Icon name="filter" />} onClick={() => setFiltersOpen(true)}>
                    Filters{filterCount(query) ? ` (${filterCount(query)})` : ""}
                  </Button>
                </Show>
              </>
            }
            end={
              <>
                <SegmentedControl
                  aria-label="Type"
                  value={query.type}
                  onChange={(type) => p.onQueryChange({ type: type as OpportunityKind, page: 1 })}
                  options={KIND_OPTIONS}
                />
                <SelectField
                  label="Sort by"
                  hideLabel
                  size="sm"
                  options={sortOptions}
                  value={sortValue}
                  onChange={(sort) => p.onQueryChange({ sort: sort as OpportunitySort, page: 1 })}
                />
              </>
            }
          />

          <TwoColumn
            side="start"
            asideWidth={280}
            sticky
            hideAsideOnMobile
            aside={menu()}
            main={
              <Stack gap={16} aria-busy={loading || updating || undefined}>
                {p.state !== "error" && (
                  <div className={styles.results}>
                    <span className={styles.count} aria-live="polite" data-testid="results-count">
                      {loading || updating ? "Searching…" : p.data ? pluralOpportunities(total) : ""}
                    </span>
                    <Show below="lg">
                      {chips.map((c) => (
                        <Chip key={`${c.group}-${c.id}`} onRemove={() => setFilters({ ...value, [c.group]: value[c.group].filter((x) => x !== c.id) })}>{c.label}</Chip>
                      ))}
                    </Show>
                    {narrowed && !noResults && <Button variant="ghost" size="sm" onClick={clearAll}>Clear filters</Button>}
                  </div>
                )}

                {loading && (
                  <Stack gap={12} data-testid="opportunities-loading">
                    {[1, 2, 3].map((i) => (
                      <Tray key={i}>
                        <Stack gap={12}>
                          <Cluster gap={12} nowrap><Skeleton width={36} height={36} radius={10} /><Stack gap={6}><Skeleton width={220} height={14} /><Skeleton width={100} height={12} /></Stack></Cluster>
                          <Skeleton width="55%" height={12} />
                          <Cluster gap={6}><Skeleton width={64} height={26} radius={8} /><Skeleton width={52} height={26} radius={8} /><Skeleton width={72} height={26} radius={8} /></Cluster>
                        </Stack>
                      </Tray>
                    ))}
                  </Stack>
                )}

                {p.state === "error" && (
                  <Tray>
                    <EmptyState
                      tone="error"
                      title="Couldn't load opportunities"
                      description="Check your connection and try again. Your search and filters are kept."
                      actions={<Button variant="secondary" size="sm" icon={<Icon name="retry" />} onClick={p.onRetry}>Try again</Button>}
                    />
                  </Tray>
                )}

                {noResults && (
                  <Tray data-testid="opportunities-no-results">
                    <EmptyState
                      icon={<Icon name="search" size={20} />}
                      title="No opportunities match these filters"
                      description="Try removing a filter or searching for a skill instead of a title."
                      actions={<Button variant="secondary" size="sm" onClick={clearAll}>Clear filters</Button>}
                    />
                  </Tray>
                )}

                {!loading && p.state !== "error" && p.data && total > 0 && (
                  <>
                    <Stack gap={12} data-testid="opportunities-list">
                      {p.data.items.map((o) => (
                        <VacancyCard
                          key={o.id}
                          vacancy={summaryOf(o, p)}
                          insight={matchSummary(o.match)}
                          to={p.detailHref(o.id)}
                          linkState={p.detailState}
                          deadline={deadlineInfo(o.applyBy, p.today)}
                          matchNote={o.match?.status === "not_enough_data" ? "Not enough data to match — the employer listed no skills" : undefined}
                          actions={
                            p.applied?.(o.id) ?? (p.save && (
                              <Button
                                variant="secondary"
                                size="sm"
                                icon={<Icon name="saved" fill={p.save.saved.has(o.id) ? "currentColor" : "none"} />}
                                aria-label={p.save.saved.has(o.id) ? `Remove ${o.title} from saved` : `Save ${o.title}`}
                                aria-pressed={p.save.saved.has(o.id)}
                                onClick={() => p.save?.onToggle(o)}
                              />
                            ))
                          }
                        />
                      ))}
                    </Stack>
                    <Pagination page={p.data.page} pageCount={pageCount} onPageChange={(page) => p.onQueryChange({ page })} />
                  </>
                )}
              </Stack>
            }
          />
        </PageBody>
      </Container>

      <Modal
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filters"
        footer={
          <>
            <Button size="sm" onClick={() => setFiltersOpen(false)}>
              {p.data && !loading ? `Show ${pluralOpportunities(total)}` : "Show results"}
            </Button>
          </>
        }
      >
        {menu(picked ? `${picked} selected` : "None selected")}
      </Modal>
    </StudentLayout>
  );
}
