import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import type { EnvironmentId, ServerProvider, ThreadId } from "@t3tools/contracts";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import {
  AlertCircleIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  LoaderCircleIcon,
  MessageSquareTextIcon,
} from "lucide-react";
import { useGT } from "gt-react";
import { useState } from "react";

import { environmentThreadStateAtom } from "../../state/threads";
import ChatMarkdown from "../ChatMarkdown";
import { BoardModelChip } from "./BoardModelPicker";
import type { BoardAttempt, BoardRole, BoardTask } from "./boardState";

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  if (sameDay) return `${hh}:${mm}`;
  const mo = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${mo}-${dd} ${hh}:${mm}`;
}

function CollapsibleUserMessage({
  text,
  createdAt,
}: {
  readonly text: string;
  readonly createdAt: string;
}) {
  const gt = useGT();
  const isLong = text.length > 220 || text.split("\n").length > 4;
  const [showFull, setShowFull] = useState(false);

  return (
    <div className="rounded-lg border border-border/60 bg-muted/45 px-3 py-2 text-xs">
      <div className="mb-1 flex items-center justify-between gap-2 text-2xs text-muted-foreground">
        <span className="font-medium text-foreground/80">{gt`Prompt`}</span>
        <span className="tabular-nums">{formatShortTime(createdAt)}</span>
      </div>
      <p
        className={`whitespace-pre-wrap break-words leading-relaxed text-foreground/85 ${
          isLong && !showFull ? "line-clamp-3" : ""
        }`}
      >
        {text}
      </p>
      {isLong ? (
        <button
          type="button"
          onClick={() => setShowFull((prev) => !prev)}
          className="mt-1 text-2xs font-medium text-primary hover:underline"
        >
          {showFull ? gt`Show less` : gt`Show more`}
        </button>
      ) : null}
    </div>
  );
}

function EmbeddedSessionMessages({
  environmentId,
  threadId,
  workspaceRoot,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly workspaceRoot: string | undefined;
}) {
  const gt = useGT();
  const result = useAtomValue(environmentThreadStateAtom(environmentId, threadId));

  if (AsyncResult.isInitial(result) || AsyncResult.isWaiting(result)) {
    return (
      <div className="flex items-center gap-2 px-3 py-4 text-xs text-muted-foreground">
        <LoaderCircleIcon
          aria-hidden="true"
          className="size-3.5 text-primary motion-safe:animate-status-spin"
        />
        <span>{gt`Loading conversation...`}</span>
      </div>
    );
  }

  if (AsyncResult.isFailure(result)) {
    return (
      <div className="px-3 py-3 text-xs text-muted-foreground">
        {gt`Unable to load conversation.`}
      </div>
    );
  }

  const state = result.value;
  if (state.status === "deleted") {
    return (
      <div className="px-3 py-3 text-xs text-muted-foreground">{gt`This thread was deleted.`}</div>
    );
  }

  const projection = Option.getOrUndefined(state.data);
  if (!projection) {
    return (
      <div className="flex items-center gap-2 px-3 py-4 text-xs text-muted-foreground">
        <LoaderCircleIcon
          aria-hidden="true"
          className="size-3.5 text-primary motion-safe:animate-status-spin"
        />
        <span>{gt`Syncing conversation...`}</span>
      </div>
    );
  }

  const messages = projection.messages.filter(
    (msg) => (msg.role === "user" || msg.role === "assistant") && msg.text.trim().length > 0,
  );
  const latestRun = projection.runs.at(-1);
  const isRunning =
    latestRun !== undefined &&
    ["preparing", "queued", "starting", "running", "waiting"].includes(latestRun.status);

  if (messages.length === 0) {
    return (
      <div className="flex items-center gap-2 px-3 py-4 text-xs text-muted-foreground">
        {isRunning ? (
          <>
            <LoaderCircleIcon
              aria-hidden="true"
              className="size-3.5 text-primary motion-safe:animate-status-spin"
            />
            <span>{gt`Agent running...`}</span>
          </>
        ) : (
          <span>{gt`No messages yet`}</span>
        )}
      </div>
    );
  }

  return (
    <div className="max-h-[420px] space-y-2.5 overflow-y-auto border-t border-border/50 bg-muted/20 p-3">
      {messages.map((message) =>
        message.role === "user" ? (
          <CollapsibleUserMessage
            key={message.id}
            text={message.text}
            createdAt={String(message.createdAt)}
          />
        ) : (
          <div
            key={message.id}
            className="rounded-lg border border-border/60 bg-background px-3 py-2.5 shadow-2xs"
          >
            <div className="mb-1.5 flex items-center justify-between gap-2 text-2xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground/85">
                <span>{gt`Assistant`}</span>
                {message.streaming ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-3xs font-medium text-primary">
                    <LoaderCircleIcon
                      aria-hidden="true"
                      className="size-2.5 motion-safe:animate-status-spin"
                    />
                    {gt`Streaming`}
                  </span>
                ) : null}
              </span>
              <span className="tabular-nums">{formatShortTime(String(message.createdAt))}</span>
            </div>
            <ChatMarkdown
              text={message.text}
              cwd={workspaceRoot}
              environmentId={environmentId}
              isStreaming={message.streaming}
              streamingId={message.id}
              className="text-xs leading-relaxed"
            />
          </div>
        ),
      )}
      {isRunning && !messages.some((message) => message.streaming) ? (
        <div className="flex items-center gap-1.5 px-1 py-1 text-2xs text-muted-foreground">
          <LoaderCircleIcon
            aria-hidden="true"
            className="size-3 text-primary motion-safe:animate-status-spin"
          />
          <span>{gt`Agent working...`}</span>
        </div>
      ) : null}
    </div>
  );
}

export function EmbeddedRunHistory({
  task,
  project,
  providers,
  shell,
  isDeletedThread,
  roleLabels,
  roleBadgeClass,
}: {
  readonly task: BoardTask;
  readonly project: EnvironmentProject | undefined;
  readonly providers: readonly ServerProvider[] | undefined;
  readonly shell: EnvironmentThreadShell | undefined;
  readonly isDeletedThread: (id: ThreadId) => boolean;
  readonly roleLabels: Record<BoardRole, string>;
  readonly roleBadgeClass: Record<BoardRole, string>;
}) {
  const gt = useGT();
  const attempts = [...task.attempts].reverse();
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() =>
    task.attempts.length === 1 && task.attempts[0] && task.attempts[0].launch !== "rejected"
      ? new Set([task.attempts[0].threadId])
      : new Set(),
  );
  const [seenCount, setSeenCount] = useState(task.attempts.length);
  if (seenCount !== task.attempts.length) {
    setSeenCount(task.attempts.length);
    if (
      seenCount === 0 &&
      task.attempts.length === 1 &&
      task.attempts[0] &&
      task.attempts[0].launch !== "rejected"
    ) {
      setExpandedIds(new Set([task.attempts[0].threadId]));
    }
  }

  if (attempts.length === 0) return null;

  const expandableAttempts = attempts.filter((a) => a.launch !== "rejected");

  function toggleAttempt(threadId: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(threadId)) next.delete(threadId);
      else next.add(threadId);
      return next;
    });
  }

  return (
    <section className="space-y-2.5 rounded-xl border border-border/75 bg-card p-3.5 shadow-2xs">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <MessageSquareTextIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
          <span>{gt`Run history`}</span>
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-2xs font-semibold text-muted-foreground tabular-nums">
            {attempts.length}
          </span>
        </h3>
        {expandableAttempts.length > 1 ? (
          <button
            type="button"
            onClick={() => {
              if (expandedIds.size === expandableAttempts.length) {
                setExpandedIds(new Set());
              } else {
                setExpandedIds(new Set(expandableAttempts.map((a) => a.threadId)));
              }
            }}
            className="text-2xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {expandedIds.size === expandableAttempts.length ? gt`Collapse all` : gt`Expand all`}
          </button>
        ) : null}
      </div>

      <ul className="space-y-2">
        {attempts.map((run: BoardAttempt, idx: number) => {
          const isRejected = run.launch === "rejected";
          const isExpanded = !isRejected && expandedIds.has(run.threadId);
          const canOpenThread =
            !isDeletedThread(run.threadId) &&
            (run.launch === "accepted" ||
              (run.launch === "uncertain" &&
                (run.runId !== undefined || shell?.id === run.threadId)));
          const attemptNumber = task.attempts.length - idx;
          const launchLabel =
            run.launch === "rejected"
              ? gt`Rejected`
              : run.launch === "uncertain"
                ? gt`Unconfirmed`
                : run.launch === "pending"
                  ? gt`Pending`
                  : null;
          return (
            <li
              key={run.threadId}
              className="overflow-hidden rounded-xl border border-border/65 bg-background transition-colors"
            >
              <div className="flex items-center gap-2 px-2.5 py-2 text-xs">
                <button
                  type="button"
                  disabled={isRejected}
                  aria-expanded={isExpanded}
                  onClick={() => toggleAttempt(run.threadId)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left transition-colors hover:text-foreground disabled:cursor-default"
                >
                  {isRejected ? (
                    <AlertCircleIcon
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-destructive"
                    />
                  ) : (
                    <ChevronRightIcon
                      aria-hidden="true"
                      className={`size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 ${
                        isExpanded ? "rotate-90 text-foreground" : ""
                      }`}
                    />
                  )}
                  <span
                    className={`shrink-0 rounded-md px-1.5 py-0.5 text-2xs font-semibold ${roleBadgeClass[run.role]}`}
                  >
                    {roleLabels[run.role]}
                  </span>
                  <BoardModelChip
                    selection={run.model}
                    providers={providers}
                    environmentId={task.environmentId}
                    className="min-w-0 flex-1"
                  />
                  {launchLabel ? (
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-3xs font-medium ${
                        isRejected
                          ? "bg-destructive/12 text-destructive"
                          : "bg-warning/12 text-warning"
                      }`}
                    >
                      {launchLabel}
                    </span>
                  ) : null}
                  <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
                    #{attemptNumber}
                  </span>
                </button>
                {canOpenThread ? (
                  <Link
                    className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs font-medium text-primary transition-colors hover:bg-primary/8"
                    to="/$environmentId/$threadId"
                    params={{ environmentId: task.environmentId, threadId: run.threadId }}
                  >
                    <span>{gt`Open thread`}</span>
                    <ExternalLinkIcon aria-hidden="true" className="size-3" />
                  </Link>
                ) : null}
              </div>

              {run.error ? (
                <div className="border-t border-destructive/20 bg-destructive/5 px-3 py-2 text-2xs text-destructive">
                  {run.error}
                </div>
              ) : null}

              {isExpanded ? (
                <EmbeddedSessionMessages
                  environmentId={task.environmentId}
                  threadId={run.threadId}
                  workspaceRoot={project?.workspaceRoot}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
