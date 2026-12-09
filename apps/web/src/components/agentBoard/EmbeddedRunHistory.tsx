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

const HISTORY_ZH = {
  prompt: "指令",
  showLess: "收起",
  showMore: "展开全文",
  loading: "正在加载会话记录...",
  unavailable: "暂无法加载会话记录。",
  deleted: "该会话已被删除。",
  syncing: "正在同步会话内容...",
  running: "智能体正在执行，等待输出...",
  empty: "暂无会话记录",
  assistant: "回复",
  streaming: "生成中",
  working: "智能体执行中...",
  runHistory: "执行记录",
  collapseAll: "全部折叠",
  expandAll: "全部展开",
  openThread: "打开会话",
} as const;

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
  isZh,
}: {
  readonly text: string;
  readonly createdAt: string;
  readonly isZh: boolean;
}) {
  const gt = useGT();
  const isLong = text.length > 220 || text.split("\n").length > 4;
  const [showFull, setShowFull] = useState(false);

  return (
    <div className="rounded-lg border border-border/60 bg-muted/45 px-3 py-2 text-xs">
      <div className="mb-1 flex items-center justify-between gap-2 text-2xs text-muted-foreground">
        <span className="font-medium text-foreground/80">
          {isZh ? HISTORY_ZH.prompt : gt`Prompt`}
        </span>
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
          {showFull
            ? isZh
              ? HISTORY_ZH.showLess
              : gt`Show less`
            : isZh
              ? HISTORY_ZH.showMore
              : gt`Show more`}
        </button>
      ) : null}
    </div>
  );
}

function EmbeddedSessionMessages({
  environmentId,
  threadId,
  workspaceRoot,
  isZh,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly workspaceRoot: string | undefined;
  readonly isZh: boolean;
}) {
  const gt = useGT();
  const result = useAtomValue(environmentThreadStateAtom(environmentId, threadId));

  if (AsyncResult.isInitial(result) || AsyncResult.isWaiting(result)) {
    return (
      <div className="flex items-center gap-2 px-3 py-4 text-xs text-muted-foreground">
        <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin text-primary" />
        <span>{isZh ? HISTORY_ZH.loading : gt`Loading conversation...`}</span>
      </div>
    );
  }

  if (AsyncResult.isFailure(result)) {
    return (
      <div className="px-3 py-3 text-xs text-muted-foreground">
        {isZh ? HISTORY_ZH.unavailable : gt`Unable to load conversation.`}
      </div>
    );
  }

  const state = result.value;
  if (state.status === "deleted") {
    return (
      <div className="px-3 py-3 text-xs text-muted-foreground">
        {isZh ? HISTORY_ZH.deleted : gt`This thread was deleted.`}
      </div>
    );
  }

  const projection = Option.getOrUndefined(state.data);
  if (!projection) {
    return (
      <div className="flex items-center gap-2 px-3 py-4 text-xs text-muted-foreground">
        <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin text-primary" />
        <span>{isZh ? HISTORY_ZH.syncing : gt`Syncing conversation...`}</span>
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
            <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin text-primary" />
            <span>{isZh ? HISTORY_ZH.running : gt`Agent running...`}</span>
          </>
        ) : (
          <span>{isZh ? HISTORY_ZH.empty : gt`No messages yet`}</span>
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
            isZh={isZh}
          />
        ) : (
          <div
            key={message.id}
            className="rounded-lg border border-border/60 bg-background px-3 py-2.5 shadow-2xs"
          >
            <div className="mb-1.5 flex items-center justify-between gap-2 text-2xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground/85">
                <span>{isZh ? HISTORY_ZH.assistant : gt`Assistant`}</span>
                {message.streaming ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-3xs font-medium text-primary">
                    <LoaderCircleIcon aria-hidden="true" className="size-2.5 animate-spin" />
                    {isZh ? HISTORY_ZH.streaming : gt`Streaming`}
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
          <LoaderCircleIcon aria-hidden="true" className="size-3 animate-spin text-primary" />
          <span>{isZh ? HISTORY_ZH.working : gt`Agent working...`}</span>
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
  roleLabels,
  roleBadgeClass,
  isZh,
}: {
  readonly task: BoardTask;
  readonly project: EnvironmentProject | undefined;
  readonly providers: readonly ServerProvider[] | undefined;
  readonly shell: EnvironmentThreadShell | undefined;
  readonly roleLabels: Record<BoardRole, string>;
  readonly roleBadgeClass: Record<BoardRole, string>;
  readonly isZh: boolean;
}) {
  const gt = useGT();
  const attempts = [...task.attempts].reverse();
  // Single session expands by default; multiple sessions start collapsed to keep the drawer tidy.
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() =>
    task.attempts.length === 1 && task.attempts[0]
      ? new Set([task.attempts[0].threadId])
      : new Set(),
  );

  if (attempts.length === 0) return null;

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
          <span>{isZh ? HISTORY_ZH.runHistory : gt`Run history`}</span>
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-2xs font-semibold text-muted-foreground tabular-nums">
            {attempts.length}
          </span>
        </h3>
        {attempts.length > 1 ? (
          <button
            type="button"
            onClick={() => {
              if (expandedIds.size === attempts.length) {
                setExpandedIds(new Set());
              } else {
                setExpandedIds(new Set(attempts.map((a) => a.threadId)));
              }
            }}
            className="text-2xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {expandedIds.size === attempts.length
              ? isZh
                ? HISTORY_ZH.collapseAll
                : gt`Collapse all`
              : isZh
                ? HISTORY_ZH.expandAll
                : gt`Expand all`}
          </button>
        ) : null}
      </div>

      <ul className="space-y-2">
        {attempts.map((run: BoardAttempt, idx: number) => {
          const isExpanded = expandedIds.has(run.threadId);
          const canOpenThread = run.launch === "accepted" || shell?.id === run.threadId;
          const attemptNumber = task.attempts.length - idx;
          return (
            <li
              key={run.threadId}
              className="overflow-hidden rounded-xl border border-border/65 bg-background transition-colors"
            >
              <div className="flex items-center gap-2 px-2.5 py-2 text-xs">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => toggleAttempt(run.threadId)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left transition-colors hover:text-foreground"
                >
                  <ChevronRightIcon
                    aria-hidden="true"
                    className={`size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 ${
                      isExpanded ? "rotate-90 text-foreground" : ""
                    }`}
                  />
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
                    <span>{isZh ? HISTORY_ZH.openThread : gt`Open thread`}</span>
                    <ExternalLinkIcon aria-hidden="true" className="size-3" />
                  </Link>
                ) : null}
              </div>

              {isExpanded ? (
                <EmbeddedSessionMessages
                  environmentId={task.environmentId}
                  threadId={run.threadId}
                  workspaceRoot={project?.workspaceRoot}
                  isZh={isZh}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
