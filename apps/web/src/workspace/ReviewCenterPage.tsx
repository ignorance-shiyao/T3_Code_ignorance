import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  CheckCircle2Icon,
  ClipboardCheckIcon,
  Code2Icon,
  CopyIcon,
  LayersIcon,
  PlusIcon,
  RotateCcwIcon,
  SendIcon,
  Trash2Icon,
} from "lucide-react";
import { type FormEvent, type MouseEvent, useRef, useState } from "react";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { useComposerDraftStore } from "../composerDraftStore";
import { useProjects } from "../state/entities";
import { useEnvironmentIdentities } from "../state/environments";
import { environmentThreadShells } from "../state/threads";
import {
  T3GlassLens,
  T3GlassToolbarLayer,
  useWebGL2GlassActive,
} from "./liquid-glass-ui/T3LiquidGlassAdapter";
import {
  addReviewItem,
  buildStructuredFeedbackPrompt,
  mergeComposerFeedbackDraft,
  removeReviewItem,
  type ReviewItemKind,
  type ReviewItemStatus,
  transitionReviewItem,
  useReviewCenterItems,
} from "./reviewCenterStore";

const recentThreadOptionLimit = 20;

// Native controls share the current document token, including the solid fallback.
const reviewSelectSurface = {
  backgroundColor: "var(--lg-surface-standard, var(--background))",
  // Keep native form menus stable during a palette switch; reduced motion still
  // sets a duration globally, so opt this control out by property rather than timing.
  transitionProperty: "none",
};

export function ReviewCenterPage() {
  const gt = useGT();
  const statusLabel = {
    pending: gt`Pending`,
    in_progress: gt`In progress`,
    needs_reverify: gt`Needs reverify`,
    resolved: gt`Resolved`,
    reopened: gt`Reopened`,
  } satisfies Record<ReviewItemStatus, string>;
  const kindLabel = {
    design_annotation: gt`Design annotation`,
    code_diff: gt`Code / Diff comment`,
    acceptance_check: gt`Acceptance check`,
  } satisfies Record<ReviewItemKind, string>;
  const navigate = useNavigate();
  const webglGlassActive = useWebGL2GlassActive();
  const projects = useProjects();
  const environments = useEnvironmentIdentities();
  const live = useAtomValue(environmentThreadShells.threadShellsAtom);
  const quiet = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const items = useReviewCenterItems();

  const [kindFilter, setKindFilter] = useState<ReviewItemKind | "all">("all");
  const [statusFilter, setStatusFilter] = useState<ReviewItemStatus | "all">("all");
  const statusControl = useRef<HTMLSelectElement>(null);
  const [draftKind, setDraftKind] = useState<ReviewItemKind>("design_annotation");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDesignTarget, setDraftDesignTarget] = useState("");
  const [draftFileTarget, setDraftFileTarget] = useState("");
  const [draftViewport, setDraftViewport] = useState("1280x800");
  const [draftDetail, setDraftDetail] = useState("");
  const [draftProjectKey, setDraftProjectKey] = useState("");
  const [targetThreadKey, setTargetThreadKey] = useState("");
  const [targetSearch, setTargetSearch] = useState("");
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [draftConflict, setDraftConflict] = useState<{
    readonly target: ScopedThreadRef;
    readonly existingPrompt: string;
    readonly feedbackPrompt: string;
  } | null>(null);

  const uniqueThreadsMap = new Map<string, (typeof live)[number]>();
  for (const thread of [...quiet, ...live]) {
    if (thread.archivedAt == null) {
      uniqueThreadsMap.set(`${thread.environmentId}:${thread.id}`, thread);
    }
  }
  const availableThreads = [...uniqueThreadsMap.values()].toSorted((a, b) =>
    (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""),
  );
  const selectedThread =
    availableThreads.find((t) => `${t.environmentId}:${t.id}` === targetThreadKey) ??
    availableThreads[0] ??
    null;

  // Native option values are scoped already. Make duplicate visible labels scoped too,
  // using only display names that are needed to distinguish the current choices.
  const projectTitles = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project.title.trim()]),
  );
  const environmentLabels = new Map(
    environments.map((environment) => [environment.environmentId, environment.label.trim()]),
  );
  type FeedbackThread = (typeof availableThreads)[number];
  const projectTitle = (thread: FeedbackThread) =>
    projectTitles.get(`${thread.environmentId}:${thread.projectId}`) ?? "";
  const targetQuery = targetSearch.trim().toLocaleLowerCase();
  const matchesTargetQuery = (thread: FeedbackThread) =>
    [thread.title, projectTitle(thread)].some((label) =>
      label.toLocaleLowerCase().includes(targetQuery),
    );
  const matchingThreads = targetQuery
    ? availableThreads.filter(matchesTargetQuery)
    : availableThreads;
  const threadOptions = matchingThreads.slice(0, recentThreadOptionLimit);
  // Keep the actual destination visible even when the current lookup doesn't match it.
  // Searching only narrows the options; the native select still owns the selected destination.
  if (selectedThread && !threadOptions.includes(selectedThread)) {
    threadOptions[Math.min(threadOptions.length, recentThreadOptionLimit - 1)] = selectedThread;
  }
  const selectedMatchesSearch = selectedThread != null && matchesTargetQuery(selectedThread);
  const threadOptionLabel = (thread: FeedbackThread) => {
    const sameTitle = threadOptions.filter((candidate) => candidate.title === thread.title);
    if (sameTitle.length < 2) return thread.title;

    const project = projectTitle(thread);
    const showProject = sameTitle.some((candidate) => projectTitle(candidate) !== project);
    const showEnvironment = sameTitle.some(
      (candidate) =>
        candidate.environmentId !== thread.environmentId && projectTitle(candidate) === project,
    );
    const environment = showEnvironment ? (environmentLabels.get(thread.environmentId) ?? "") : "";
    return [thread.title, showProject ? project : "", environment].filter(Boolean).join(" · ");
  };

  const visibleItems = items.filter((item) => {
    if (kindFilter !== "all" && item.kind !== kindFilter) return false;
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    return true;
  });

  const activeConflict =
    draftConflict &&
    draftConflict.target.environmentId === selectedThread?.environmentId &&
    draftConflict.target.threadId === selectedThread?.id &&
    draftConflict.feedbackPrompt === buildStructuredFeedbackPrompt(visibleItems)
      ? draftConflict
      : null;
  // The confirmation approves one payload for one thread, not later filter results.
  if (draftConflict && !activeConflict) setDraftConflict(null);

  const changeStatus = (
    event: MouseEvent<HTMLButtonElement>,
    id: string,
    state: ReviewItemStatus,
  ) => {
    if (
      event.detail === 0 &&
      event.currentTarget.ownerDocument.activeElement === event.currentTarget
    ) {
      if (statusFilter !== "all" && statusFilter !== state) {
        // The card is about to leave the filtered list.
        statusControl.current?.focus();
      } else {
        // The card stays, but this action may disappear or become its inverse.
        // Keep the context without arming the new action for a repeated Enter.
        event.currentTarget
          .closest("article")
          ?.querySelector<HTMLElement>("[data-review-item-title]")
          ?.focus();
      }
    }
    transitionReviewItem(id, state);
  };

  const hasFilters = kindFilter !== "all" || statusFilter !== "all";
  const actionableCount = visibleItems.filter((item) => item.status !== "resolved").length;

  const draftTarget = draftKind === "design_annotation" ? draftDesignTarget : draftFileTarget;
  const setDraftTarget =
    draftKind === "design_annotation" ? setDraftDesignTarget : setDraftFileTarget;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!draftTitle.trim()) return;
    addReviewItem({
      kind: draftKind,
      title: draftTitle,
      detail: draftDetail,
      ...(draftTarget.trim() ? { targetRef: draftTarget } : {}),
      ...(draftKind === "design_annotation" && draftViewport.trim()
        ? { viewport: draftViewport }
        : {}),
      ...(draftProjectKey ? { projectKey: draftProjectKey } : {}),
    });
    setDraftTitle("");
    setDraftTarget("");
    setDraftDetail("");
  };

  const handleCopyPrompt = async () => {
    const prompt = buildStructuredFeedbackPrompt(visibleItems);
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 2500);
    } catch {
      // Clipboard API unavailable in restricted contexts.
    }
  };

  const applyFeedbackToComposer = (
    target: ScopedThreadRef,
    mode: "append" | "replace",
    feedbackPrompt: string,
  ) => {
    const existing = useComposerDraftStore.getState().getComposerDraft(target)?.prompt ?? "";
    const merged = mergeComposerFeedbackDraft(existing, feedbackPrompt, mode);
    useComposerDraftStore.getState().setPrompt(target, merged);
    setDraftConflict(null);
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: target.environmentId, threadId: target.threadId },
    });
  };

  const handleSendToComposer = () => {
    if (!selectedThread || !selectedMatchesSearch) return;
    const prompt = buildStructuredFeedbackPrompt(visibleItems);
    if (!prompt) return;
    const target = { environmentId: selectedThread.environmentId, threadId: selectedThread.id };
    const existing = useComposerDraftStore.getState().getComposerDraft(target)?.prompt ?? "";
    if (existing.trim().length > 0) {
      setDraftConflict({ target, existingPrompt: existing, feedbackPrompt: prompt });
      return;
    }
    applyFeedbackToComposer(target, "replace", prompt);
  };

  const confirmDraftChange = (mode: "append" | "replace") => {
    if (!activeConflict) return;
    const { target, existingPrompt, feedbackPrompt } = activeConflict;
    const current = useComposerDraftStore.getState().getComposerDraft(target)?.prompt ?? "";
    if (current !== existingPrompt) {
      // Another view can edit the same draft while the confirmation is visible.
      setDraftConflict(current.trim() ? { target, existingPrompt: current, feedbackPrompt } : null);
      return;
    }
    applyFeedbackToComposer(target, mode, feedbackPrompt);
  };

  return (
    <div className="ade-workspace-canvas flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <header
        data-glass-host={webglGlassActive ? "" : undefined}
        className="ade-page-header ade-glass-bar relative flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border/70 px-6 py-4"
      >
        <T3GlassToolbarLayer />
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ClipboardCheckIcon className="size-4" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-foreground">
              {gt`Review center & Design feedback`}
            </h1>
            <p className="text-xs text-muted-foreground">
              {gt`Track diff comments, design annotations, and acceptance checks through fix and re-verification.`}
            </p>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {availableThreads.length > recentThreadOptionLimit || targetSearch ? (
            <Input
              type="search"
              size="sm"
              className="w-40 max-w-full"
              aria-label={gt`Search threads`}
              placeholder={gt`Search threads`}
              value={targetSearch}
              onChange={(event) => setTargetSearch(event.currentTarget.value)}
            />
          ) : null}
          {availableThreads.length > 0 ? (
            <select
              data-review-select=""
              style={reviewSelectSurface}
              aria-label={gt`Target thread for feedback`}
              value={selectedThread ? `${selectedThread.environmentId}:${selectedThread.id}` : ""}
              onChange={(event) => {
                setTargetThreadKey(event.currentTarget.value);
                setDraftConflict(null);
              }}
              className="h-7 max-w-44 rounded-md border border-border px-2 text-xs text-foreground"
            >
              {threadOptions.map((thread) => {
                const key = `${thread.environmentId}:${thread.id}`;
                return (
                  <option key={key} value={key}>
                    {threadOptionLabel(thread)}
                  </option>
                );
              })}
            </select>
          ) : null}
          <Button
            type="button"
            size="xs"
            disabled={actionableCount === 0 || !selectedMatchesSearch}
            onClick={handleSendToComposer}
          >
            <SendIcon className="size-3.5" />
            <span>{gt`Send to composer (${actionableCount})`}</span>
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={actionableCount === 0}
            onClick={() => void handleCopyPrompt()}
          >
            <CopyIcon className="size-3.5" />
            <span>{copiedNotice ? gt`Copied feedback prompt` : gt`Copy prompt`}</span>
          </Button>
          {targetQuery && matchingThreads.length === 0 ? (
            <p role="status" className="basis-full text-xs text-muted-foreground">
              {gt`No threads found`}
            </p>
          ) : null}
        </div>
      </header>

      <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-4xl space-y-5">
          {activeConflict ? (
            <div
              role="alert"
              className="ade-glass-surface flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/45 bg-warning/10 p-3.5 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-foreground">
                  {gt`Target thread already has an unsent draft`}
                </div>
                <p className="mt-0.5 truncate text-muted-foreground">
                  {activeConflict.existingPrompt.trim().slice(0, 120)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button type="button" size="xs" onClick={() => confirmDraftChange("append")}>
                  {gt`Append to draft`}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => confirmDraftChange("replace")}
                >
                  {gt`Replace draft`}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setDraftConflict(null)}
                >
                  {gt`Cancel`}
                </Button>
              </div>
            </div>
          ) : null}

          <form
            onSubmit={handleSubmit}
            className="ade-glass-surface space-y-3 rounded-xl border border-border/80 bg-card p-4 shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                {gt`Add review or design annotation`}
              </h2>
              <span className="text-2xs text-muted-foreground">
                {gt`Cross-origin/CSP previews degrade safely to manual region annotations.`}
              </span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-3">
              <select
                data-review-select=""
                style={reviewSelectSurface}
                aria-label={gt`Feedback type`}
                value={draftKind}
                onChange={(event) => setDraftKind(event.currentTarget.value as ReviewItemKind)}
                className="h-8 rounded-md border border-border px-2.5 text-xs text-foreground"
              >
                <option value="design_annotation">{kindLabel.design_annotation}</option>
                <option value="code_diff">{kindLabel.code_diff}</option>
                <option value="acceptance_check">{kindLabel.acceptance_check}</option>
              </select>

              <select
                data-review-select=""
                style={reviewSelectSurface}
                aria-label={gt`Project`}
                value={draftProjectKey}
                onChange={(event) => setDraftProjectKey(event.currentTarget.value)}
                className="h-8 min-w-0 rounded-md border border-border px-2.5 text-xs text-foreground"
              >
                <option value="">{gt`Any project`}</option>
                {projects.map((project) => {
                  const key = `${project.environmentId}:${project.id}`;
                  return (
                    <option key={key} value={key}>
                      {project.title}
                    </option>
                  );
                })}
              </select>

              {draftKind === "design_annotation" ? (
                <Input
                  size="sm"
                  value={draftViewport}
                  onChange={(event) => setDraftViewport(event.currentTarget.value)}
                  placeholder={gt`Viewport (e.g. 1280x800)`}
                />
              ) : (
                <Input
                  size="sm"
                  value={draftTarget}
                  onChange={(event) => setDraftTarget(event.currentTarget.value)}
                  placeholder={gt`File path & line (e.g. HomePage.tsx:120)`}
                />
              )}
            </div>

            {draftKind === "design_annotation" ? (
              <Input
                size="sm"
                value={draftTarget}
                onChange={(event) => setDraftTarget(event.currentTarget.value)}
                placeholder={gt`Page URL & element selector or region (e.g. /home :: header.ade-glass-bar)`}
              />
            ) : null}

            <label className="block space-y-1">
              <span className="block text-xs font-medium text-foreground">{gt`Title`}</span>
              <Input
                size="sm"
                value={draftTitle}
                onChange={(event) => setDraftTitle(event.currentTarget.value)}
                placeholder={gt`Short summary of the issue or requested adjustment...`}
              />
            </label>

            <label className="block space-y-1">
              <span className="block text-xs font-medium text-foreground">{gt`Details`}</span>
              <Textarea
                size="sm"
                rows={2}
                value={draftDetail}
                onChange={(event) => setDraftDetail(event.currentTarget.value)}
                placeholder={gt`Expected behavior, visual details, or verification criteria...`}
              />
            </label>

            <div className="flex items-center justify-between gap-2">
              <span className="text-2xs text-muted-foreground">
                {gt`No automatic git commit, push, or merge is ever performed without explicit approval.`}
              </span>
              <Button type="submit" size="xs" disabled={!draftTitle.trim()}>
                <PlusIcon className="size-3.5" />
                <span>{gt`Add item`}</span>
              </Button>
            </div>
          </form>

          <div
            data-workspace-filters=""
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <RadioGroupPrimitive
              value={kindFilter}
              onValueChange={setKindFilter}
              aria-label={gt`Review category`}
              data-glass-host={webglGlassActive ? "" : undefined}
              className="relative isolate flex flex-wrap items-center gap-1 text-2xs"
            >
              <T3GlassLens value={kindFilter} />
              {(
                [
                  { id: "all", label: gt`All` },
                  { id: "design_annotation", label: gt`Design` },
                  { id: "code_diff", label: gt`Code` },
                  { id: "acceptance_check", label: gt`Acceptance` },
                ] as const
              ).map((tab) => (
                <RadioPrimitive.Root
                  key={tab.id}
                  render={<button type="button" />}
                  nativeButton
                  value={tab.id}
                  className={
                    kindFilter === tab.id
                      ? "relative rounded-md px-2 py-1 font-medium text-primary focus-visible:outline-2 focus-visible:outline-ring"
                      : "relative rounded-md px-2 py-1 font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  }
                >
                  {kindFilter === tab.id ? (
                    <span
                      data-glass-highlight=""
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-md bg-primary/12 [[data-glass-moving]_&]:opacity-0"
                    />
                  ) : null}
                  <span className="relative z-20">{tab.label}</span>
                </RadioPrimitive.Root>
              ))}
            </RadioGroupPrimitive>

            <select
              data-review-select=""
              ref={statusControl}
              style={reviewSelectSurface}
              aria-label={gt`Filter by status`}
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.currentTarget.value as ReviewItemStatus | "all")
              }
              className="h-7 rounded-md border border-border px-2 text-xs text-foreground"
            >
              <option value="all">{gt`All statuses`}</option>
              <option value="pending">{statusLabel.pending}</option>
              <option value="in_progress">{statusLabel.in_progress}</option>
              <option value="needs_reverify">{statusLabel.needs_reverify}</option>
              <option value="resolved">{statusLabel.resolved}</option>
              <option value="reopened">{statusLabel.reopened}</option>
            </select>
          </div>

          {visibleItems.length === 0 ? (
            <div className="ade-glass-surface flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-card/60 px-6 py-8 text-center">
              <CheckCircle2Icon className="size-6 text-success/80" />
              <p className="mt-2 text-sm font-medium text-foreground">
                {gt`No review items match the current filter`}
              </p>
              {hasFilters ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="mt-3"
                  onClick={() => {
                    statusControl.current?.focus();
                    setKindFilter("all");
                    setStatusFilter("all");
                  }}
                >
                  <RotateCcwIcon className="size-3.5" aria-hidden="true" />
                  {gt`Reset`}
                </Button>
              ) : (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {gt`Add a code comment, design annotation, or acceptance check above to start a verification loop.`}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleItems.map((item) => (
                <article
                  key={item.id}
                  className="ade-glass-surface rounded-xl border border-border/80 bg-card p-4 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-2xs">
                        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-medium text-foreground">
                          {item.kind === "design_annotation" ? (
                            <LayersIcon className="size-3" />
                          ) : item.kind === "code_diff" ? (
                            <Code2Icon className="size-3" />
                          ) : (
                            <ClipboardCheckIcon className="size-3" />
                          )}
                          <span>{kindLabel[item.kind]}</span>
                        </span>
                        <span className="rounded-full bg-primary/12 px-2 py-0.5 font-medium text-primary">
                          {statusLabel[item.status]}
                        </span>
                        {item.viewport ? (
                          <span className="font-mono text-muted-foreground">{item.viewport}</span>
                        ) : null}
                      </div>
                      <h3
                        data-review-item-title=""
                        tabIndex={-1}
                        className="mt-1.5 rounded-sm text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {item.title}
                      </h3>
                      {item.targetRef ? (
                        <div className="mt-0.5 truncate font-mono text-2xs text-muted-foreground">
                          {item.targetRef}
                        </div>
                      ) : null}
                      {item.detail ? (
                        <p className="mt-1.5 whitespace-pre-wrap text-xs text-muted-foreground">
                          {item.detail}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.status === "pending" || item.status === "reopened" ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={(event) => changeStatus(event, item.id, "in_progress")}
                        >
                          {gt`Start fix`}
                        </Button>
                      ) : null}
                      {item.status === "in_progress" ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={(event) => changeStatus(event, item.id, "needs_reverify")}
                        >
                          {gt`Ready to reverify`}
                        </Button>
                      ) : null}
                      {item.status !== "resolved" ? (
                        <Button
                          type="button"
                          size="xs"
                          onClick={(event) => changeStatus(event, item.id, "resolved")}
                        >
                          {gt`Resolve`}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={(event) => changeStatus(event, item.id, "reopened")}
                        >
                          <RotateCcwIcon className="size-3" />
                          <span>{gt`Reopen`}</span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={gt`Delete review item`}
                        onClick={() => removeReviewItem(item.id)}
                      >
                        <Trash2Icon className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
