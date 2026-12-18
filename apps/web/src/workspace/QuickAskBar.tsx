import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArrowUpIcon, FolderGit2Icon } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Button } from "../components/ui/button";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";

export interface QuickAskProjectOption {
  readonly environmentId: EnvironmentId;
  readonly id: ProjectId;
  readonly title: string;
  readonly disambiguator?: string | undefined;
}

interface QuickAskDraftEntry {
  readonly text: string;
  readonly version: number;
}

const quickAskDrafts = new Map<string, QuickAskDraftEntry>();
const quickAskListeners = new Set<() => void>();
let quickAskSnapshotVersion = 0;

function emitQuickAskStore(): void {
  quickAskSnapshotVersion += 1;
  for (const listener of quickAskListeners) {
    listener();
  }
}

function subscribeQuickAskStore(listener: () => void): () => void {
  quickAskListeners.add(listener);
  return () => {
    quickAskListeners.delete(listener);
  };
}

function getQuickAskSnapshotVersion(): number {
  return quickAskSnapshotVersion;
}

function makeDraftKey(scope: string, projectKey: string): string {
  return `${scope}:${projectKey}`;
}

export function getQuickAskDraft(scope: string, projectKey: string): QuickAskDraftEntry {
  return quickAskDrafts.get(makeDraftKey(scope, projectKey)) ?? { text: "", version: 0 };
}

export function setQuickAskDraft(scope: string, projectKey: string, text: string): number {
  const key = makeDraftKey(scope, projectKey);
  const nextVersion = (quickAskDrafts.get(key)?.version ?? 0) + 1;
  if (text.length === 0) {
    quickAskDrafts.delete(key);
  } else {
    quickAskDrafts.set(key, { text, version: nextVersion });
  }
  emitQuickAskStore();
  return nextVersion;
}

export function clearQuickAskDraftIfVersionMatches(
  scope: string,
  projectKey: string,
  expectedVersion: number,
): boolean {
  const key = makeDraftKey(scope, projectKey);
  const current = quickAskDrafts.get(key);
  if (!current || current.version !== expectedVersion) {
    return false;
  }
  quickAskDrafts.delete(key);
  emitQuickAskStore();
  return true;
}

export function clearQuickAskDraftsForEnvironment(environmentId: EnvironmentId): void {
  let changed = false;
  const marker = `:${environmentId}:`;
  for (const key of quickAskDrafts.keys()) {
    if (key.includes(marker)) {
      quickAskDrafts.delete(key);
      changed = true;
    }
  }
  if (changed) emitQuickAskStore();
}

function pruneQuickAskDraftsForMissingEnvironments(
  scope: string,
  validEnvironmentIds: ReadonlySet<string>,
): void {
  if (validEnvironmentIds.size === 0) return;
  let changed = false;
  const prefix = `${scope}:`;
  for (const key of quickAskDrafts.keys()) {
    if (!key.startsWith(prefix)) continue;
    const rest = key.slice(prefix.length);
    if (rest === "__unselected__") continue;
    const envId = rest.split(":")[0];
    if (envId && !validEnvironmentIds.has(envId)) {
      quickAskDrafts.delete(key);
      changed = true;
    }
  }
  if (changed) emitQuickAskStore();
}

export function resetQuickAskDraftStoreForTests(): void {
  quickAskDrafts.clear();
  emitQuickAskStore();
}

export interface QuickAskBarProps {
  readonly scope: "home" | "space";
  readonly projects: readonly QuickAskProjectOption[];
  /** Optional externally selected project key (`${environmentId}:${projectId}`), e.g. from Home filter or active Space. */
  readonly suggestedProjectKey?: string | null | undefined;
  /** When true (Spaces), locks the bar to the single active project without a project dropdown. */
  readonly lockProject?: boolean | undefined;
  readonly dataAttr: "home" | "space";
  readonly placeholder?: string | undefined;
  readonly className?: string | undefined;
}

export function QuickAskBar({
  scope,
  projects,
  suggestedProjectKey = null,
  lockProject = false,
  dataAttr,
  placeholder,
  className,
}: QuickAskBarProps) {
  const gt = useGT();
  const openNewThread = useNewThreadHandler();
  // Subscribe to in-memory per-project draft map.
  useSyncExternalStore(
    subscribeQuickAskStore,
    getQuickAskSnapshotVersion,
    getQuickAskSnapshotVersion,
  );

  // Remember explicit user selection so changing list filters does not silently overwrite it.
  const [manualProjectKey, setManualProjectKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    readonly tone: "warning" | "error";
    readonly message: string;
  } | null>(null);
  const submittingRef = useRef(false);

  const projectByKey = new Map<string, QuickAskProjectOption>();
  const environmentIdSet = new Set<string>();
  for (const project of projects) {
    projectByKey.set(`${project.environmentId}:${project.id}`, project);
    environmentIdSet.add(project.environmentId);
  }
  const environmentIdsKey = [...environmentIdSet].toSorted().join("|");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- prune module-level in-memory drafts when an environment is removed
  useEffect(() => {
    if (!environmentIdsKey) return;
    pruneQuickAskDraftsForMissingEnvironments(scope, new Set(environmentIdsKey.split("|")));
  }, [scope, environmentIdsKey]);

  let activeProjectKey: string | null = null;
  if (lockProject) {
    if (suggestedProjectKey && projectByKey.has(suggestedProjectKey)) {
      activeProjectKey = suggestedProjectKey;
    } else if (projects.length === 1) {
      activeProjectKey = `${projects[0]!.environmentId}:${projects[0]!.id}`;
    }
  } else {
    if (manualProjectKey && projectByKey.has(manualProjectKey)) {
      activeProjectKey = manualProjectKey;
    } else if (suggestedProjectKey && projectByKey.has(suggestedProjectKey)) {
      activeProjectKey = suggestedProjectKey;
    } else if (projects.length === 1) {
      activeProjectKey = `${projects[0]!.environmentId}:${projects[0]!.id}`;
    }
  }

  const activeProject = activeProjectKey ? (projectByKey.get(activeProjectKey) ?? null) : null;
  const draftKeyForInput = activeProjectKey ?? "__unselected__";
  const currentDraft = getQuickAskDraft(scope, draftKeyForInput);
  const hasContent = currentDraft.text.trim().length > 0;

  if (projects.length === 0) return null;

  const submitQuickAsk = async () => {
    if (submittingRef.current) return;

    const frozenProjectKey = activeProjectKey;
    const frozenProject = frozenProjectKey ? (projectByKey.get(frozenProjectKey) ?? null) : null;
    if (!frozenProjectKey || !frozenProject) {
      setFeedback({
        tone: "warning",
        message: gt`Select a project before starting a draft.`,
      });
      return;
    }

    const frozenDraft = getQuickAskDraft(scope, frozenProjectKey);
    if (frozenDraft.text.trim().length === 0) return;

    submittingRef.current = true;
    setSubmitting(true);
    setFeedback(null);

    const seedOutcome: { status: "seeded" | "preserved_existing" | "unknown" } = {
      status: "unknown",
    };
    try {
      const opened = await openNewThread(
        scopeProjectRef(frozenProject.environmentId, frozenProject.id),
        {
          prompt: frozenDraft.text,
          onPromptSeedResult: (result) => {
            seedOutcome.status = result.status;
          },
        },
      );

      if (!opened) {
        setFeedback({
          tone: "error",
          message: gt`Could not open a draft for this project. Your message was kept.`,
        });
        return;
      }

      if (seedOutcome.status === "preserved_existing") {
        setFeedback({
          tone: "warning",
          message: gt`Existing draft has unsent content and was preserved. Your message is still kept here.`,
        });
        return;
      }

      if (seedOutcome.status === "seeded") {
        clearQuickAskDraftIfVersionMatches(scope, frozenProjectKey, frozenDraft.version);
      }
    } catch {
      setFeedback({
        tone: "error",
        message: gt`Failed to create draft. Your message was kept so you can retry.`,
      });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submitQuickAsk();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    ) {
      return;
    }
    event.preventDefault();
    void submitQuickAsk();
  };

  const resolvedPlaceholder =
    placeholder ??
    (activeProject
      ? gt`Ask anything in ${activeProject.title}...`
      : gt`Select a project to start a draft...`);

  const dataAttributes =
    dataAttr === "home" ? { "data-home-quick-ask": "" } : { "data-space-quick-ask": "" };

  return (
    <div className={className}>
      <form
        {...dataAttributes}
        onSubmit={handleSubmit}
        className="ade-glass-surface flex flex-col gap-1.5 rounded-2xl border border-border/80 bg-card/95 px-3 py-2 shadow-sm"
      >
        <div className="flex flex-wrap items-end gap-2">
          {!lockProject ? (
            <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-border/70 bg-background/80 px-2 py-1 text-xs">
              <FolderGit2Icon aria-hidden="true" className="size-3.5 text-muted-foreground" />
              <select
                aria-label={gt`Target project`}
                value={activeProjectKey ?? ""}
                disabled={submitting}
                onChange={(event) => {
                  const next = event.currentTarget.value || null;
                  if (activeProjectKey === null && next) {
                    const pendingUnselected = getQuickAskDraft(scope, "__unselected__");
                    if (
                      pendingUnselected.text.length > 0 &&
                      getQuickAskDraft(scope, next).text.length === 0
                    ) {
                      setQuickAskDraft(scope, next, pendingUnselected.text);
                      setQuickAskDraft(scope, "__unselected__", "");
                    }
                  }
                  setManualProjectKey(next);
                  setFeedback(null);
                }}
                className="max-w-44 truncate bg-transparent text-xs font-medium text-foreground outline-none"
              >
                {activeProjectKey === null ? (
                  <option value="" disabled>
                    {gt`Choose project...`}
                  </option>
                ) : null}
                {projects.map((project) => {
                  const key = `${project.environmentId}:${project.id}`;
                  const label = project.disambiguator
                    ? `${project.title} (${project.disambiguator})`
                    : project.title;
                  return (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  );
                })}
              </select>
            </div>
          ) : null}

          <textarea
            rows={1}
            value={currentDraft.text}
            disabled={submitting}
            onChange={(event) => {
              setQuickAskDraft(scope, draftKeyForInput, event.currentTarget.value);
              if (feedback) setFeedback(null);
            }}
            onKeyDown={handleKeyDown}
            placeholder={resolvedPlaceholder}
            aria-label={resolvedPlaceholder}
            className="max-h-28 min-h-8 min-w-0 flex-1 resize-none bg-transparent px-1 py-1.5 text-sm leading-5 text-foreground outline-none placeholder:text-muted-foreground/75"
          />

          <Button
            type="submit"
            size="icon-sm"
            disabled={submitting || !activeProject || !hasContent}
            aria-label={gt`Start thread`}
            className="shrink-0"
          >
            <ArrowUpIcon aria-hidden="true" className="size-4" />
          </Button>
        </div>

        {feedback ? (
          <p
            role="status"
            className={`px-1 text-2xs ${
              feedback.tone === "error" ? "text-destructive" : "text-warning"
            }`}
          >
            {feedback.message}
          </p>
        ) : null}
      </form>
    </div>
  );
}
