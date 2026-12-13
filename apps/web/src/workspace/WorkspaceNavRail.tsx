import { useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  BarChart3Icon,
  ClipboardCheckIcon,
  FolderKanbanIcon,
  HomeIcon,
  LayoutDashboardIcon,
  PanelsTopLeftIcon,
  SettingsIcon,
} from "lucide-react";

import { isElectron } from "../env";
import { useHiddenNavigationEntries } from "../hooks/useHiddenNavigationEntries";
import { cn } from "../lib/utils";
import { useIssuesSupported, usePullRequestsSupported } from "../state/environments";
import { environmentThreadShells } from "../state/threads";
import { IssueGlyph } from "../components/issue/issuePresentation";
import { readIssueListPreferences } from "../components/issue/issueListPreferences";
import { PullRequestGlyph } from "../components/pullRequest/pullRequestIcons";
import { readPullRequestListPreferences } from "../components/pullRequest/pullRequestListPreferences";
import { SidebarUpdatePill } from "../components/sidebar/SidebarUpdatePill";
import { SidebarFooterQuotaPill } from "../components/usage/SidebarFooterQuotaPill";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useExtensionFlags } from "./extensionRegistry";

interface RailButtonProps {
  readonly label: string;
  readonly active: boolean;
  readonly badgeCount?: number;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}

function RailIconButton({ label, active, badgeCount = 0, onClick, children }: RailButtonProps) {
  return (
    <div className="relative inline-flex shrink-0">
      <SharedTooltipTrigger
        label={label}
        side="right"
        render={
          <button
            type="button"
            aria-label={label}
            aria-current={active ? "page" : undefined}
            onClick={onClick}
            className={cn(
              "flex size-8 items-center justify-center rounded-lg transition-colors [&_svg]:size-4",
              active
                ? "bg-accent text-foreground shadow-2xs"
                : "text-muted-foreground hover:bg-accent/70 hover:text-foreground",
            )}
          >
            {children}
          </button>
        }
      />
      {badgeCount > 0 ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-0.5 -right-0.5 z-10 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-destructive px-1 text-3xs font-semibold leading-none text-white ring-2 ring-sidebar tabular-nums"
        >
          {badgeCount > 9 ? "9+" : badgeCount}
        </span>
      ) : null}
    </div>
  );
}

export function WorkspaceNavRail() {
  const gt = useGT();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const extensionFlags = useExtensionFlags();
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const live = useAtomValue(environmentThreadShells.threadShellsAtom);
  const quiet = useAtomValue(environmentThreadShells.quietThreadShellsAtom);

  if (!extensionFlags.navRail) return null;

  const uniqueThreads = new Map<string, (typeof live)[number]>();
  for (const thread of [...quiet, ...live]) {
    uniqueThreads.set(`${thread.environmentId}:${thread.id}`, thread);
  }
  let needsYouCount = 0;
  for (const thread of uniqueThreads.values()) {
    if (thread.archivedAt == null && (thread.hasPendingApprovals || thread.hasPendingUserInput)) {
      needsYouCount += 1;
    }
  }

  return (
    <>
      {/* Layout spacer reserving 44px so sidebar and main content always start to the right of the fixed rail. */}
      <div aria-hidden="true" className="hidden h-dvh w-11 shrink-0 md:block" />
      <nav
        aria-label={gt`Primary workspace navigation`}
        data-workspace-nav-rail=""
        className="ade-glass-rail fixed inset-y-0 left-0 z-30 hidden h-dvh w-11 shrink-0 flex-col items-center border-r border-border/60 bg-sidebar pb-2.5 select-none md:flex"
      >
        {/* Reserve topbar height so macOS traffic lights never overlap rail icons. */}
        <div
          className={cn(
            "h-[var(--workspace-topbar-height)] w-full shrink-0",
            isElectron && "drag-region",
          )}
        />

        <div className="flex flex-1 flex-col items-center gap-1 pt-1">
          <RailIconButton
            label={gt`Home`}
            active={pathname === "/"}
            onClick={() => void navigate({ to: "/" })}
          >
            <HomeIcon />
          </RailIconButton>

          {extensionFlags.home ? (
            <RailIconButton
              label={gt`Overview`}
              active={pathname === "/home"}
              badgeCount={needsYouCount}
              onClick={() => void navigate({ to: "/home" })}
            >
              <LayoutDashboardIcon />
            </RailIconButton>
          ) : null}

          {extensionFlags.spaces ? (
            <RailIconButton
              label={gt`Spaces`}
              active={pathname === "/spaces"}
              onClick={() => void navigate({ to: "/spaces" })}
            >
              <FolderKanbanIcon />
            </RailIconButton>
          ) : null}

          <RailIconButton
            label={gt`Task board`}
            active={pathname === "/agent-board"}
            onClick={() => void navigate({ to: "/agent-board" })}
          >
            <PanelsTopLeftIcon />
          </RailIconButton>

          {extensionFlags.reviewCenter ? (
            <RailIconButton
              label={gt`Review center`}
              active={pathname === "/review-center"}
              onClick={() => void navigate({ to: "/review-center" })}
            >
              <ClipboardCheckIcon />
            </RailIconButton>
          ) : null}

          {pullRequestsSupported && !hiddenEntries.includes("pullRequests") ? (
            <RailIconButton
              label={gt`Pull requests`}
              active={pathname === "/pull-requests"}
              onClick={() =>
                void navigate({
                  to: "/pull-requests",
                  search: readPullRequestListPreferences(),
                })
              }
            >
              <PullRequestGlyph.pullRequest />
            </RailIconButton>
          ) : null}

          {issuesSupported && !hiddenEntries.includes("issues") ? (
            <RailIconButton
              label={gt({ context: "sidebar link to the list of issues" })`Issues`}
              active={pathname === "/issues"}
              onClick={() =>
                void navigate({
                  to: "/issues",
                  search: readIssueListPreferences(),
                })
              }
            >
              <IssueGlyph.issue />
            </RailIconButton>
          ) : null}

          <RailIconButton
            label={gt`Usage`}
            active={pathname === "/usage"}
            onClick={() => void navigate({ to: "/usage" })}
          >
            <BarChart3Icon />
          </RailIconButton>
        </div>

        <div className="flex shrink-0 flex-col items-center gap-1.5 pt-2">
          <SidebarFooterQuotaPill layout="vertical" />
          <ul className="flex list-none flex-col items-center p-0 m-0">
            <SidebarUpdatePill />
          </ul>
          <RailIconButton
            label={gt`Settings`}
            active={pathname === "/settings" || pathname.startsWith("/settings/")}
            onClick={() => void navigate({ to: "/settings" })}
          >
            <SettingsIcon />
          </RailIconButton>
        </div>
      </nav>
    </>
  );
}
