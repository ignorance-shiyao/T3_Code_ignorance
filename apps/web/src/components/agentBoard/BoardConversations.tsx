import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { useGT, useLocale, useMessages } from "gt-react";
import { ArrowUpRightIcon, ChevronDownIcon, MessageSquareIcon } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "../../lib/utils";
import { useEnvironmentIdentities } from "../../state/environments";
import { resolveThreadStatusPill } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

const threadPageSize = 12;

interface ThreadPanelReturnState {
  readonly search: string;
  readonly limit: number;
  readonly scrollTop: number;
}

// Keep a small, tab-local history without putting search text in a URL or permanent storage.
const threadPanelReturns = new WeakMap<object, Map<string, ThreadPanelReturnState>>();
const maxRememberedVisits = 24;

export function BoardLinkedThreadLabel({
  thread,
}: {
  readonly thread: EnvironmentThreadShell | undefined;
}) {
  const gt = useGT();
  if (!thread || thread.deletedAt != null || thread.archivedAt != null) return null;
  return (
    <span className="mt-1.5 flex min-w-0 items-center gap-1.5 text-2xs font-normal text-muted-foreground">
      <MessageSquareIcon aria-hidden="true" className="size-3 shrink-0" />
      <span className="sr-only">{gt`Thread`}: </span>
      <span className="truncate" title={thread.title}>
        {thread.title || gt`Untitled thread`}
      </span>
    </span>
  );
}

export interface BoardConversation {
  readonly key: string;
  readonly projectTitle: string;
  readonly thread: EnvironmentThreadShell;
}

export function BoardConversations({
  entries,
}: {
  readonly entries: readonly BoardConversation[];
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const environments = useEnvironmentIdentities();
  const router = useRouter();
  const historyKey = useLocation({ select: (location) => location.state.__TSR_key });
  const resume = historyKey ? threadPanelReturns.get(router)?.get(historyKey) : undefined;
  const formatActivity = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }),
    [locale],
  );
  const panelId = useId();
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const paginationReveal = useRef<number | null>(null);
  const paginationButton = useRef<HTMLButtonElement>(null);
  const removedCollapseButton = useRef<HTMLButtonElement | null>(null);
  const [expanded, setExpanded] = useState(() => resume !== undefined);
  const [search, setSearch] = useState(() => resume?.search ?? "");
  const [limit, setLimit] = useState(() => resume?.limit ?? threadPageSize);
  const resumeScrollTop = useRef(resume?.scrollTop ?? null);
  const rememberThreadPanel = () => {
    if (!historyKey) return;
    const visits = threadPanelReturns.get(router) ?? new Map<string, ThreadPanelReturnState>();
    visits.delete(historyKey);
    visits.set(historyKey, { search, limit, scrollTop: listRef.current?.scrollTop ?? 0 });
    while (visits.size > maxRememberedVisits) {
      const oldest = visits.keys().next().value;
      if (oldest === undefined) break;
      visits.delete(oldest);
    }
    threadPanelReturns.set(router, visits);
  };
  const query = search.trim().toLocaleLowerCase();
  const previousQuery = useRef(query);
  useLayoutEffect(() => {
    const queryChanged = previousQuery.current !== query;
    previousQuery.current = query;
    const index = paginationReveal.current;
    paginationReveal.current = null;
    const list = listRef.current;
    const collapseButton = removedCollapseButton.current;
    removedCollapseButton.current = null;
    if (
      collapseButton &&
      !collapseButton.isConnected &&
      collapseButton.ownerDocument.activeElement === collapseButton.ownerDocument.body
    ) {
      paginationButton.current?.focus({ preventScroll: true });
    }
    if (!list) return;
    if (resumeScrollTop.current !== null) {
      list.scrollTop = resumeScrollTop.current;
      resumeScrollTop.current = null;
      return;
    }
    // A refined query starts at its first match, even when the page limit does not change.
    if (queryChanged || index === 0) {
      list.scrollTop = 0;
      return;
    }
    const row = index === null ? undefined : list.children[index];
    if (row) {
      list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top;
    }
  }, [limit, query]);
  const showEnvironment = new Set(entries.map(({ thread }) => thread.environmentId)).size > 1;
  const labelsByEnvironment = new Map(
    environments.map(({ environmentId, label }) => [environmentId, label.trim()] as const),
  );
  const environmentLabel = (thread: EnvironmentThreadShell) =>
    labelsByEnvironment.get(thread.environmentId) ?? "";
  const visible = expanded
    ? entries
        .filter(({ thread, projectTitle }) =>
          [thread.title, projectTitle, environmentLabel(thread)].some((name) =>
            name.toLocaleLowerCase().includes(query),
          ),
        )
        .toSorted(
          (a, b) =>
            b.thread.updatedAt.localeCompare(a.thread.updatedAt) || a.key.localeCompare(b.key),
        )
    : [];

  return (
    <section
      aria-label={gt`Threads`}
      className="ade-glass-surface mb-4 min-w-0 rounded-xl border border-border/65 bg-card shadow-xs"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((value) => !value)}
        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <MessageSquareIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span>{gt`Threads`}</span>
        <span className="rounded-full bg-muted px-1.5 py-0.5 text-2xs tabular-nums text-muted-foreground">
          {entries.length}
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className={cn(
            "ms-auto size-3.5 shrink-0 text-muted-foreground",
            expanded && "rotate-180",
          )}
        />
      </button>
      <div
        id={panelId}
        hidden={!expanded}
        className="min-w-0 border-t border-border/55 px-3 py-2.5"
      >
        {expanded ? (
          <>
            <Input
              type="search"
              size="sm"
              aria-label={gt`Search threads`}
              placeholder={gt`Search threads`}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setLimit(threadPageSize);
              }}
              className="mb-2 max-w-80"
            />
            {visible.length === 0 ? (
              <p className="py-2 text-xs text-muted-foreground">{gt`No threads found`}</p>
            ) : (
              <ul
                id={listId}
                ref={listRef}
                className="max-h-[min(13rem,27dvh)] min-w-0 space-y-1 overflow-y-auto py-0.5"
              >
                {visible.slice(0, limit).map(({ key, projectTitle, thread }) => {
                  const badge = resolveThreadStatusPill({ thread });
                  const environment = showEnvironment ? environmentLabel(thread) : "";
                  const updatedAt = Date.parse(thread.updatedAt);
                  const timestamp = Number.isFinite(updatedAt)
                    ? formatActivity.format(updatedAt)
                    : "";
                  return (
                    <li key={key} className="min-w-0">
                      <Link
                        to="/$environmentId/$threadId"
                        params={{ environmentId: thread.environmentId, threadId: thread.id }}
                        onClick={(event) => {
                          if (
                            !event.defaultPrevented &&
                            event.button === 0 &&
                            !event.metaKey &&
                            !event.ctrlKey &&
                            !event.shiftKey &&
                            !event.altKey
                          ) {
                            rememberThreadPanel();
                          }
                        }}
                        className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                      >
                        <div className="min-w-0 flex-1">
                          <div
                            className="truncate font-medium text-foreground"
                            title={thread.title}
                          >
                            {thread.title || gt`Untitled thread`}
                          </div>
                          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
                            <span className="max-w-full truncate" title={projectTitle}>
                              {projectTitle}
                            </span>
                            {environment ? (
                              <span
                                className="max-w-full truncate rounded-sm border border-border/65 px-1"
                                title={environment}
                              >
                                {environment}
                              </span>
                            ) : null}
                            {badge ? (
                              <span
                                className={cn("inline-flex items-center gap-1", badge.colorClass)}
                              >
                                <span
                                  aria-hidden="true"
                                  className={cn("size-1.5 shrink-0 rounded-full", badge.dotClass)}
                                />
                                {m(badge.label)}
                              </span>
                            ) : null}
                            {timestamp ? (
                              <time className="tabular-nums" dateTime={thread.updatedAt}>
                                <span className="sr-only">{gt`Updated`} </span>
                                {timestamp}
                              </time>
                            ) : null}
                          </div>
                        </div>
                        <ArrowUpRightIcon
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {visible.length > limit ||
            (limit > threadPageSize && visible.length > threadPageSize) ? (
              <div className="mt-1 flex flex-wrap gap-x-1">
                <Button
                  ref={paginationButton}
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-controls={listId}
                  onClick={() => {
                    const showingMore = visible.length > limit;
                    paginationReveal.current = showingMore ? limit : 0;
                    setLimit(showingMore ? limit + threadPageSize : threadPageSize);
                  }}
                >
                  {visible.length > limit ? gt`Show more` : gt`Show fewer`}
                </Button>
                {visible.length > limit && limit > threadPageSize ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    aria-controls={listId}
                    onClick={(event) => {
                      const button = event.currentTarget;
                      if (button.ownerDocument.activeElement === button) {
                        removedCollapseButton.current = button;
                      }
                      paginationReveal.current = 0;
                      setLimit(threadPageSize);
                    }}
                  >
                    {gt`Show fewer`}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
