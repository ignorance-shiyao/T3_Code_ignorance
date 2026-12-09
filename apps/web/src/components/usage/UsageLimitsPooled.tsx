import {
  CHATGPT_USAGE_URL,
  collectHttpQuotaSources,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitAccount,
  type LimitPool,
  type LimitPoolMember,
  type LimitPoolWindow,
  paceRemainingPercent,
  remainingPercent,
  type ResetCreditChoice,
} from "@t3tools/shared/usageLimits";
import { T, Var, useGT, useMessages, plural, part } from "gt-react";
import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import { AlertTriangleIcon, ExternalLinkIcon, TicketIcon } from "lucide-react";
import {
  createContext,
  Fragment,
  type ReactNode,
  type RefObject,
  use,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { ensureLocalApi } from "../../localApi";
import { usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { RedactedSensitiveText } from "../settings/RedactedSensitiveText";
import { Button } from "../ui/button";
import { OpenAI } from "../Icons";
import { Alert, AlertTitle } from "../ui/alert";
import { Popover, PopoverCreateHandle, PopoverPopup, PopoverTrigger } from "../ui/popover";
import {
  PaceIcon,
  ResetCreditDialog,
  SegmentedBatteryBar,
  barColor,
  limitHealthColor,
  limitHealthTextClass,
  useResetCredit,
} from "./UsageLimits";
import {
  formatCompactLimitLabel,
  groupCompactLimitWindows,
} from "../chat/ThreadDetailsUsage.logic";
import {
  collectExternalUsageLinks,
  collectLimitNotices,
  cursorUsageWindowDetails,
  formatDuration,
  formatResetsIn,
  resetCreditChoices,
} from "@t3tools/shared/usageLimitsCopy";

function accountInitials(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local[0] ?? ""}${domain[0] ?? ""}`.toUpperCase() || "?";
}

function accountHue(email: string): number {
  let hash = 0;
  for (let index = 0; index < email.length; index += 1) {
    hash = (hash * 31 + email.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) % 360;
}

function AccountChip({ email }: { readonly email: string }) {
  const hue = accountHue(email);
  const gt = useGT();
  return (
    <span
      role="img"
      aria-label={gt`Account ${{ initials: accountInitials(email) }}`}
      className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-3xs leading-none font-semibold"
      style={{ backgroundColor: `oklch(0.85 0.08 ${hue})`, color: `oklch(0.35 0.1 ${hue})` }}
    >
      {accountInitials(email)}
    </span>
  );
}

function AccountAvatar({
  account,
  className,
}: {
  readonly account: LimitAccount;
  readonly className?: string;
}) {
  if (account.redeem) {
    return (
      <ProviderInstanceIcon
        driverKind={account.driver}
        displayName={
          account.displayName ??
          providerClients.get(account.driver)?.label ??
          String(account.driver)
        }
        accentColor={account.accentColor}
        showBadge={Boolean(account.displayName)}
        indicatorBackground="var(--popover)"
        className={cn("size-5", className)}
        iconClassName="size-4 text-foreground/80"
      />
    );
  }
  return account.email ? <AccountChip email={account.email} /> : null;
}

function AccountName({
  account,
  duplicateIndex,
  className,
}: {
  readonly account: LimitAccount;
  readonly duplicateIndex?: number | undefined;
  readonly className?: string;
}) {
  const suffix = duplicateIndex !== undefined ? ` #${duplicateIndex}` : "";
  if (account.displayName) {
    return (
      <span className={className}>
        {account.displayName}
        {suffix}
      </span>
    );
  }
  if (account.email) {
    return (
      <span className={cn("inline-flex min-w-0 items-center", className)}>
        <AccountChip email={account.email} />
      </span>
    );
  }
  return (
    <span className={className}>
      {providerClients.get(account.driver)?.label ?? String(account.driver)}
      {suffix}
    </span>
  );
}

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 text-foreground tabular-nums">{children}</span>
    </div>
  );
}

function SegmentPopover({
  account,
  window,
  reset,
  now,
  redeem,
  onRedeem,
}: {
  readonly account: LimitAccount;
  readonly window: LimitPoolMember["window"];
  readonly reset: LimitPoolWindow["resets"][number] | undefined;
  readonly now: number;
  readonly redeem: ReturnType<typeof useResetCredit> | null;
  readonly onRedeem: (choice: ResetCreditChoice) => void;
}) {
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const gt = useGT();
  const m = useMessages();
  const remaining = remainingPercent(window);
  const timeLeft = paceRemainingPercent(window, now);
  const resetsIn = formatResetsIn(window, now, m, "in");
  const where =
    account.environments.length > 0
      ? account.environments.map((environment) => environment.label).join(", ")
      : account.sourceLabel;
  const choices =
    redeem && account.redeem && account.limits.resetCredits?.availableCount
      ? resetCreditChoices(account.limits.resetCredits, account.redeem.input, now, true, m)
      : [];
  return (
    <div className="flex w-72 max-w-[calc(100vw-3rem)] flex-col gap-2.5 text-xs">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 text-sm font-medium text-foreground">
          <AccountAvatar account={account} />
          <span className="truncate">
            {account.displayName ?? providerClients.get(account.driver)?.label ?? account.driver}
          </span>
        </span>
        {account.email ? (
          <RedactedSensitiveText
            value={account.email}
            ariaLabel={gt`Toggle account email visibility`}
            revealTooltip={gt`Click to reveal email`}
            hideTooltip={gt`Click to hide email`}
            className="w-fit"
          />
        ) : null}
      </div>
      <div className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
        {account.plan ? (
          <Row label={gt({ context: "subscription plan" })`Plan`}>{account.plan}</Row>
        ) : null}
        {where ? (
          <Row
            label={
              account.environments.length > 0
                ? gt`Signed in`
                : gt({ context: "signed in through a source" })`Via`
            }
          >
            {where}
          </Row>
        ) : null}
      </div>
      <div className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
        <Row label={gt({ context: "remaining usage" })`Left`}>{remaining}%</Row>
        {window.resetsAt ? (
          <Row label={gt({ context: "when the usage window resets" })`Resets`}>
            {formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m)}
            {resetsIn ? ` · ${resetsIn}` : ""}
          </Row>
        ) : null}
        {timeLeft !== null ? (
          <Row label={gt`Even pace`}>{gt`${{ timeLeft }}% left by now`}</Row>
        ) : null}
        {reset && reset.restoresPercent > 0 ? (
          <Row label={gt({ context: "a reset credit restores part of the pool" })`Restores`}>
            {gt`+${{ percent: reset.restoresPercent }}% of pool`}
          </Row>
        ) : null}
      </div>
      {choices.length > 0 && redeem ? (
        <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2.5 text-muted-foreground">
          {choices.map((choice) => (
            <span key={choice.key} className="flex items-center gap-3">
              <span className="tabular-nums">{choice.summary}</span>
              {choice.availableCount > 0 ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={redeem.busy || !redeem.canManageProviders}
                  className="ms-auto"
                  onClick={() => onRedeem(choice)}
                >
                  {redeem.busy ? gt`Using…` : choice.actionLabel}
                </Button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Every segment on the page shares one popover, so hovering or clicking another
 * segment moves it instead of opening a second one. The payload is the segment
 * it currently describes.
 */
type SegmentPayload = Omit<Parameters<typeof SegmentPopover>[0], "now" | "onRedeem">;
const SegmentPopoverContext = createContext<ReturnType<
  typeof PopoverCreateHandle<SegmentPayload>
> | null>(null);

function ActiveSegmentPopover({
  handle,
  actions,
  payload,
  pools,
  now,
}: {
  readonly handle: ReturnType<typeof PopoverCreateHandle<SegmentPayload>>;
  readonly actions: RefObject<PopoverPrimitive.Root.Actions | null>;
  readonly payload: SegmentPayload;
  readonly pools: readonly LimitPool[];
  readonly now: number;
}) {
  const available = pools.some((pool) =>
    displayLimitWindows(pool).some((window) =>
      window.members.some(
        (member) =>
          member.account.key === payload.account.key &&
          member.window.id === payload.window.id &&
          member.window.kind === payload.window.kind &&
          Boolean(member.account.redeem) === Boolean(payload.redeem),
      ),
    ),
  );
  // The trigger is gone, so the popup has nothing to anchor to: an exit transition would
  // slide it to the viewport origin. Unmount it outright, which also clears Base UI's
  // active-trigger bookkeeping so the segment can open again when it comes back.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the popover handle and unmounts the Base UI popup before paint when its trigger is gone
  useLayoutEffect(() => {
    if (available) return;
    handle.close();
    actions.current?.unmount();
  }, [available, handle, actions]);
  return (
    <PopoverPopup side="top" sideOffset={6}>
      <SegmentPopover
        {...payload}
        now={now}
        onRedeem={(choice) => {
          handle.close();
          payload.redeem?.confirm(choice);
        }}
      />
    </PopoverPopup>
  );
}

/**
 * The confirm is a sibling of the popover, not a child: dialogs stack under
 * popovers, and the popover closes as the confirm opens.
 */
function PoolSegment({
  account,
  ...props
}: {
  readonly account: LimitAccount;
  readonly window: LimitPoolMember["window"];
  readonly reset: LimitPoolWindow["resets"][number] | undefined;
  readonly brandColor: string;
  readonly now: number;
  readonly index: number;
  readonly size: "sm" | "md";
}) {
  return account.redeem ? (
    <RedeemableSegment account={account} redeemAt={account.redeem} {...props} />
  ) : (
    <SegmentTriggers account={account} redeem={null} {...props} />
  );
}

function RedeemableSegment({
  redeemAt,
  ...props
}: Omit<Parameters<typeof SegmentTriggers>[0], "redeem"> & {
  readonly redeemAt: NonNullable<LimitAccount["redeem"]>;
}) {
  const redeem = useResetCredit(redeemAt.environmentId);
  const gt = useGT();
  return (
    <>
      <SegmentTriggers redeem={redeem} {...props} />
      <ResetCreditDialog
        open={redeem.confirming}
        onOpenChange={redeem.setConfirming}
        choice={redeem.choice}
        onConfirm={() => void redeem.redeem()}
        disabled={!redeem.canManageProviders}
      />
      {/* The popover closed before the confirm, so progress and the outcome need a home outside it. */}
      {redeem.busy || redeem.status ? (
        <span role="status" className="col-span-full text-xs text-muted-foreground">
          <AccountName account={props.account} className="font-medium text-foreground" />{" "}
          {redeem.busy ? gt`Using reset credit…` : redeem.status}
        </span>
      ) : null}
    </>
  );
}

function SegmentTriggers({
  account,
  window,
  reset,
  redeem,
  brandColor,
  now,
  index,
  size,
}: SegmentPayload & {
  readonly brandColor: string;
  readonly now: number;
  readonly index: number;
  readonly size: "sm" | "md";
}) {
  const popover = use(SegmentPopoverContext) ?? undefined;
  const payload: SegmentPayload = { account, window, reset, redeem };
  const remaining = remainingPercent(window);
  const timeLeft = paceRemainingPercent(window, now);
  const m = useMessages();
  const resetsIn = formatResetsIn(window, now, m);
  const credits = account.limits.resetCredits?.availableCount ?? 0;
  const gt = useGT();
  const segmentLabel = [
    gt`${{ name: account.displayName ?? (account.email ? accountInitials(account.email) : account.driver) }}: ${{ remaining }}% left`,
    resetsIn,
    timeLeft === null ? null : gt`${{ timeLeft }}% of the window left`,
    credits
      ? gt`${plural(
          { count: credits },
          {
            one: part`${{ count: credits }} reset credit banked`,
            other: part`${{ count: credits }} reset credits banked`,
          },
        )}`
      : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <PopoverTrigger
      handle={popover}
      payload={payload}
      openOnHover
      render={
        <button
          type="button"
          style={{ gridColumn: index, gridRow: 1 }}
          aria-label={segmentLabel}
          className="relative flex min-w-0 cursor-pointer items-center rounded-sm py-0.5 text-start outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[popup-open]:opacity-90"
        />
      }
    >
      <SegmentedBatteryBar
        percent={remaining}
        size={size}
        tick={timeLeft}
        brandColor={brandColor}
        driver={account.driver}
      />
    </PopoverTrigger>
  );
}

function PoolBar({
  pool,
  brandColor,
  now,
  size = "md",
}: {
  readonly pool: LimitPoolWindow;
  readonly brandColor: string;
  readonly now: number;
  readonly size?: "sm" | "md";
}) {
  const restores = new Map(pool.resets.map((reset) => [reset.member.account.key, reset]));
  const gt = useGT();
  return (
    <div
      className="grid items-center gap-1.5"
      style={{ gridTemplateColumns: `repeat(${pool.columns.length}, minmax(0, 1fr))` }}
    >
      {pool.columns.map((member, position) =>
        member.window ? (
          <PoolSegment
            key={member.account.key}
            account={member.account}
            window={member.window}
            reset={restores.get(member.account.key)}
            brandColor={normalizeProviderAccentColor(member.account.accentColor) ?? brandColor}
            now={now}
            index={position + 1}
            size={size}
          />
        ) : pool.kind === "monthly" && member.account.limits.zeroSpendCap ? (
          <div
            key={member.account.key}
            style={{ gridColumn: position + 1, gridRow: 1 }}
            className="flex h-2 min-w-0 items-center justify-center overflow-hidden rounded-xs border border-dashed border-border"
            aria-label={gt`$0 cap`}
          />
        ) : null,
      )}
    </div>
  );
}

function PoolWindowCard({
  pool,
  brandColor,
  now,
  label,
  badge,
  description,
  compact = false,
}: {
  readonly pool: LimitPoolWindow;
  readonly brandColor: string;
  readonly now: number;
  readonly label?: string | null | undefined;
  readonly badge?: string | null | undefined;
  readonly description?: string | undefined;
  readonly compact?: boolean;
}) {
  const m = useMessages();
  const nextRefill = pool.resets.find((reset) => reset.at > now && reset.restoresPercent > 0);
  const singleMember = pool.columns.length === 1 ? pool.columns[0] : undefined;
  const singleRefillIn = singleMember?.window
    ? formatResetsIn(singleMember.window, now, m, "refill")
    : null;
  const totalCredits = pool.columns.reduce(
    (sum, member) => sum + (member.account.limits.resetCredits?.availableCount ?? 0),
    0,
  );
  const remainingTone = limitHealthTextClass(pool.remainingPercent);
  const hasFooter =
    Boolean(singleRefillIn) ||
    totalCredits > 0 ||
    Boolean(nextRefill && pool.columns.length > 1) ||
    pool.columns.length > 1 ||
    Boolean(description);

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1.5",
        !compact && "rounded-lg bg-muted/35 px-3 py-2.5",
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          {badge ? (
            <span className="inline-flex shrink-0 rounded-xs bg-foreground/8 px-1.5 py-px text-3xs leading-tight font-medium text-muted-foreground">
              {badge}
            </span>
          ) : label !== null ? (
            <span className="min-w-0 truncate text-xs font-medium text-foreground">
              {label ?? pool.label}
            </span>
          ) : null}
          {compact && singleRefillIn ? (
            <span className="truncate text-3xs text-muted-foreground tabular-nums">
              {singleRefillIn}
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 items-baseline gap-1.5 tabular-nums">
          <span
            className={cn(
              "font-semibold leading-none",
              compact ? "text-xs" : "text-base",
              remainingTone,
            )}
          >
            {pool.remainingPercent}%
          </span>
          <span className="text-2xs text-muted-foreground">
            <T context="remaining usage percentage">left</T>
          </span>
          {pool.pace ? (
            <span className="inline-flex self-center">
              <PaceIcon pace={pool.pace} />
            </span>
          ) : null}
        </span>
      </div>

      <PoolBar pool={pool} brandColor={brandColor} now={now} size={compact ? "sm" : "md"} />

      {hasFooter && (!compact || pool.columns.length > 1 || totalCredits > 0 || description) ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-2xs text-muted-foreground tabular-nums">
          <span className="flex min-w-0 items-center gap-1.5">
            {pool.columns.length > 1 && nextRefill ? (
              <span>
                <T context="usage limit refill">
                  <span className="font-medium text-foreground">
                    ↻ +<Var>{nextRefill.restoresPercent}</Var>%
                  </span>{" "}
                  in <Var>{formatDuration(nextRefill.at - now, m)}</Var>
                </T>
              </span>
            ) : !compact && singleRefillIn ? (
              <span>{singleRefillIn}</span>
            ) : null}
            {totalCredits > 0 ? (
              <>
                {(!compact && singleRefillIn) || (pool.columns.length > 1 && nextRefill) ? (
                  <span aria-hidden>·</span>
                ) : null}
                <span className="inline-flex items-center gap-0.5 font-medium text-foreground/80">
                  <TicketIcon className="size-3" aria-hidden />
                  {totalCredits}
                </span>
              </>
            ) : null}
          </span>
          {pool.columns.length > 1 ? (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {(() => {
                const labelCounts = new Map<string, number>();
                for (const col of pool.columns) {
                  if (!col.window) continue;
                  const base =
                    col.account.displayName ??
                    col.account.email ??
                    providerClients.get(col.account.driver)?.label ??
                    String(col.account.driver);
                  labelCounts.set(base, (labelCounts.get(base) ?? 0) + 1);
                }
                const seenCounts = new Map<string, number>();
                return pool.columns.map((member) => {
                  if (!member.window) return null;
                  const base =
                    member.account.displayName ??
                    member.account.email ??
                    providerClients.get(member.account.driver)?.label ??
                    String(member.account.driver);
                  const nextIndex = (seenCounts.get(base) ?? 0) + 1;
                  seenCounts.set(base, nextIndex);
                  const duplicateIndex = (labelCounts.get(base) ?? 0) > 1 ? nextIndex : undefined;
                  return (
                    <span
                      key={member.account.key}
                      className="inline-flex items-center gap-1 text-3xs"
                    >
                      <AccountName
                        account={member.account}
                        duplicateIndex={duplicateIndex}
                        className="max-w-24 truncate text-muted-foreground"
                      />
                      <span
                        className={cn(
                          "font-medium",
                          limitHealthTextClass(remainingPercent(member.window)),
                        )}
                      >
                        {remainingPercent(member.window)}%
                      </span>
                    </span>
                  );
                });
              })()}
            </span>
          ) : null}
          {description ? (
            <p className="w-full text-2xs text-muted-foreground">{description}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PoolSection({
  pool,
  now,
  externalLinkUrl,
}: {
  readonly pool: LimitPool;
  readonly now: number;
  readonly externalLinkUrl?: string | undefined;
}) {
  const gt = useGT();
  const color = barColor(pool.driver);
  const label = providerClients.get(pool.driver)?.label ?? String(pool.driver);
  const windows = displayLimitWindows(pool);
  const m = useMessages();
  const lowestRemaining =
    windows.length > 0 ? Math.min(...windows.map((window) => window.remainingPercent)) : null;
  const groups = groupCompactLimitWindows(windows, (window) => window.label);
  const hasNamedGroups = groups.some((group) => group.groupName !== null);

  return (
    <section className="rounded-xl border border-border/55 bg-card/60 px-4 py-3.5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium text-foreground">
          <ProviderInstanceIcon
            driverKind={pool.driver}
            displayName={label}
            indicatorBackground="var(--card)"
            className="size-5"
            iconClassName="size-4 text-foreground/80"
          />
          {label}
        </h2>
        <div className="flex items-center gap-2">
          {externalLinkUrl ? (
            <Button
              variant="ghost-muted"
              size="xs"
              onClick={() => void ensureLocalApi().shell.openExternal(externalLinkUrl)}
            >
              {gt`Manage usage`}
              <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
            </Button>
          ) : null}
          {lowestRemaining !== null ? (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-2xs font-semibold tabular-nums",
                limitHealthTextClass(lowestRemaining),
              )}
            >
              <span
                aria-hidden
                className="size-1.5 rounded-full"
                style={{ backgroundColor: limitHealthColor(lowestRemaining, color, pool.driver) }}
              />
              {lowestRemaining}%
            </span>
          ) : null}
        </div>
      </div>

      {hasNamedGroups ? (
        <div className={cn("grid grid-cols-1 gap-2.5", groups.length > 1 && "md:grid-cols-2")}>
          {groups.map((group, groupIndex) => (
            <div
              key={group.groupName ?? `group:${groupIndex}`}
              className="flex min-w-0 flex-col gap-2 rounded-lg bg-muted/35 px-3 py-2.5"
            >
              {group.groupName !== null ? (
                <span className="text-xs font-medium text-foreground">{group.groupName}</span>
              ) : null}
              <div className="flex flex-col gap-2">
                {group.items.map(({ item: window, badge }) => {
                  const details =
                    pool.driver === "cursor"
                      ? cursorUsageWindowDetails(window.id, pool, m)
                      : undefined;
                  return (
                    <PoolWindowCard
                      key={`${window.kind}:${window.id}`}
                      pool={window}
                      brandColor={color}
                      now={now}
                      label={details?.label}
                      badge={group.groupName !== null ? badge : null}
                      description={details?.description}
                      compact={group.groupName !== null}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className={cn("grid grid-cols-1 gap-2.5", windows.length > 1 && "md:grid-cols-2")}>
          {windows.map((window) => {
            const details =
              pool.driver === "cursor" ? cursorUsageWindowDetails(window.id, pool, m) : undefined;
            const compactLabel =
              details?.label === undefined ? formatCompactLimitLabel(window.label) : null;
            return (
              <PoolWindowCard
                key={`${window.kind}:${window.id}`}
                pool={window}
                brandColor={color}
                now={now}
                label={details?.label ?? compactLabel?.name}
                badge={compactLabel?.badge}
                description={details?.description}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

export function UsageLimitsPooled({
  presentations,
  now,
}: {
  readonly presentations: Parameters<typeof collectLimitAccounts>[0];
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const [segmentPopover] = useState(() => PopoverCreateHandle<SegmentPayload>());
  const segmentPopoverActions = useRef<PopoverPrimitive.Root.Actions | null>(null);
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const quotaSources = collectHttpQuotaSources(presentations);
  const resolvedProviderLabels = new Set(
    pools
      .filter((pool) => displayLimitWindows(pool).length > 0)
      .map((pool) =>
        (providerClients.get(pool.driver)?.label ?? String(pool.driver)).toLowerCase(),
      ),
  );
  const notices = collectLimitNotices(presentations, m).filter((notice) => {
    const lower = notice.toLowerCase();
    for (const label of resolvedProviderLabels) {
      if (lower.includes(label)) return false;
    }
    return true;
  });
  const allExternalLinks = collectExternalUsageLinks(presentations, m);
  const hasCodexPool = pools.some((pool) => pool.driver === "codex");
  const codexExternalLink = hasCodexPool
    ? allExternalLinks.find((link) => link.url === CHATGPT_USAGE_URL)
    : undefined;
  const externalLinks = codexExternalLink
    ? allExternalLinks.filter((link) => link.url !== CHATGPT_USAGE_URL)
    : allExternalLinks;
  return (
    <div className="flex flex-col gap-3.5">
      {pools.length === 0 &&
      notices.length === 0 &&
      externalLinks.length === 0 &&
      quotaSources.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>No provider on the selected environments reports subscription limits.</T>
        </p>
      ) : null}
      <SegmentPopoverContext value={segmentPopover}>
        {pools.map((pool) => (
          <Fragment key={pool.driver}>
            <PoolSection
              pool={pool}
              now={now}
              externalLinkUrl={pool.driver === "codex" ? codexExternalLink?.url : undefined}
            />
          </Fragment>
        ))}
      </SegmentPopoverContext>
      <Popover handle={segmentPopover} actionsRef={segmentPopoverActions}>
        {({ payload }) =>
          payload ? (
            <ActiveSegmentPopover
              handle={segmentPopover}
              actions={segmentPopoverActions}
              payload={payload}
              pools={pools}
              now={now}
            />
          ) : null
        }
      </Popover>
      {quotaSources.map((source) => (
        <section key={source.key} className="space-y-3 rounded-xl border p-4">
          <h2 className="text-sm font-medium">{source.label}</h2>
          {source.quotaAccounts?.map((account) => (
            <div key={account.id} className="space-y-1">
              <h3 className="text-sm font-medium">{account.label}</h3>
              {account.windows.map((window) => {
                const reset = formatResetsIn(window, now, m);
                return (
                  <div
                    key={window.id}
                    className="flex justify-between gap-3 text-sm text-muted-foreground"
                  >
                    <span>{window.label}</span>
                    <span>
                      {gt`${{ remaining: remainingPercent(window) }}% left`}
                      {reset ? ` · ${reset}` : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </section>
      ))}
      {externalLinks.map((link) => (
        <section
          key={link.url}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {link.url === CHATGPT_USAGE_URL ? (
              <OpenAI className="size-5 shrink-0" aria-hidden="true" />
            ) : null}
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm font-medium">{link.label}</h2>
              <p className="text-xs break-words text-muted-foreground">
                {link.accounts.join(", ")}
              </p>
              {link.url === CHATGPT_USAGE_URL ? (
                <p className="text-xs text-muted-foreground">
                  <T>View usage in ChatGPT with your connected account.</T>
                </p>
              ) : link.message ? (
                <p className="max-w-xl text-xs text-muted-foreground">{link.message}</p>
              ) : null}
            </div>
          </div>
          <Button
            variant="ghost-muted"
            size="xs"
            onClick={() => void ensureLocalApi().shell.openExternal(link.url)}
          >
            {gt`Manage usage`}
            <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
          </Button>
        </section>
      ))}
      <LimitNotices notices={notices} />
    </div>
  );
}

function LimitNotices({ notices }: { readonly notices: readonly string[] }) {
  if (notices.length === 0) return null;
  return (
    <Alert variant="warning" controlAlignment="first-line">
      <AlertTriangleIcon />
      {notices.map((notice) => (
        <AlertTitle key={notice} className="break-words">
          {notice}
        </AlertTitle>
      ))}
    </Alert>
  );
}
