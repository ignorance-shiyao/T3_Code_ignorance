import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useGT, useLocale } from "gt-react";
import { useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { UsageDay, type UsageSummaryInput } from "@t3tools/contracts";

import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Popover, PopoverClose, PopoverPopup, PopoverTrigger } from "../ui/popover";

const RANGE_ZH = {
  rangeCaption: "自定义日期范围",
  startDate: "开始日期",
  endDate: "结束日期",
  quickPresets: "快捷范围",
  last14Days: "近 14 天",
  thisMonth: "本月",
  lastMonth: "上月",
  last180Days: "近半年",
  cancel: "取消",
  apply: "应用",
  prevMonth: "上个月",
  nextMonth: "下个月",
  weekdays: ["一", "二", "三", "四", "五", "六", "日"] as const,
} as const;

const WEEKDAYS_EN = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] as const;
const CALENDAR_DAY_OFFSETS = new Map([["ArrowLeft", -1], ["ArrowRight", 1], ["ArrowUp", -7], ["ArrowDown", 7]]);

function getLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function formatLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const HOUR_MS = 60 * 60 * 1000;

export function makeTodayHourlyUsageWindow(now = new Date()): UsageSummaryInput {
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  const today = UsageDay.make(formatLocalIsoDate(dayStart));
  const day = { sinceDay: today, untilDay: today, timeZone: getLocalTimeZone() };
  // The hourly endpoint caps requests at 24 hours. On a longer local day, keep the
  // full day's total by using the normal day resolution rather than truncating it.
  if (nextDay.getTime() - dayStart.getTime() > 24 * HOUR_MS) {
    return { ...day, resolution: "day" };
  }
  return {
    ...day,
    resolution: "hour",
    sinceTime: dayStart.toISOString(),
    untilTime: nextDay.toISOString(),
  };
}

const ISO_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDay(value: string | undefined): value is string {
  if (!value || !ISO_DAY_PATTERN.test(value)) return false;
  const [y, m, d] = value.split("-").map((v) => Number.parseInt(v, 10));
  if (y === undefined || m === undefined || d === undefined) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function makeCustomUsageWindow(
  sinceDay: string,
  untilDay: string,
  now = new Date(),
): UsageSummaryInput {
  const fallbackDay = formatLocalIsoDate(now);
  const safeSince = isValidIsoDay(sinceDay) ? sinceDay : fallbackDay;
  const safeUntil = isValidIsoDay(untilDay) ? untilDay : fallbackDay;
  const [start, end] = safeSince <= safeUntil ? [safeSince, safeUntil] : [safeUntil, safeSince];
  return {
    sinceDay: UsageDay.make(start),
    untilDay: UsageDay.make(end),
    timeZone: getLocalTimeZone(),
    resolution: "day",
  };
}

export function makeAllTimeUsageWindow(now = new Date()): UsageSummaryInput {
  return {
    sinceDay: UsageDay.make("2020-01-01"),
    untilDay: UsageDay.make(formatLocalIsoDate(now)),
    timeZone: getLocalTimeZone(),
    resolution: "day",
  };
}

function parseIsoParts(iso: string): { year: number; month: number; day: number } {
  const [y = 2026, m = 1, d = 1] = iso.split("-").map((v) => Number.parseInt(v, 10));
  return { year: y, month: m, day: d };
}

function addDaysIso(baseIso: string, deltaDays: number): string {
  const { year, month, day } = parseIsoParts(baseIso);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function buildMonthGrid(
  year: number,
  monthIndex: number,
): Array<{ key: string; iso: string | null }> {
  const firstDay = new Date(year, monthIndex, 1);
  // Monday = 0, Sunday = 6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: Array<{ key: string; iso: string | null }> = [];
  for (let i = 0; i < startOffset; i += 1) {
    cells.push({ key: `pad-start-${year}-${monthIndex}-${i}`, iso: null });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const mm = String(monthIndex + 1).padStart(2, "0");
    const dd = String(d).padStart(2, "0");
    const iso = `${year}-${mm}-${dd}`;
    cells.push({ key: iso, iso });
  }
  let trail = 0;
  while (cells.length % 7 !== 0) {
    cells.push({ key: `pad-end-${year}-${monthIndex}-${trail}`, iso: null });
    trail += 1;
  }
  return cells;
}

export interface UsageCustomDateRangePopoverProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly sinceDay: string;
  readonly untilDay: string;
  readonly onApply: (sinceDay: string, untilDay: string) => void;
  readonly trigger?: React.ReactElement;
  readonly anchor?: RefObject<HTMLButtonElement | null>;
}

export function UsageCustomDateRangePopover({
  open,
  onOpenChange,
  sinceDay,
  untilDay,
  onApply,
  trigger,
  anchor,
}: UsageCustomDateRangePopoverProps) {
  const gt = useGT();
  const locale = useLocale();
  const isZh = locale.toLowerCase().startsWith("zh");
  const firstDateField = useRef<HTMLButtonElement>(null);
  const pendingCalendarFocus = useRef<string | null>(null);
  const [todayIso, setTodayIso] = useState(() => formatLocalIsoDate(new Date()));

  const [draftSince, setDraftSince] = useState(sinceDay);
  const [draftUntil, setDraftUntil] = useState(untilDay);
  const [pickingEnd, setPickingEnd] = useState(false);
  const initialParts = parseIsoParts(untilDay || todayIso);
  const [viewYear, setViewYear] = useState(initialParts.year);
  const [viewMonth, setViewMonth] = useState(initialParts.month - 1);

  const handleOpenChange = (nextOpen: boolean) => {
    pendingCalendarFocus.current = null;
    if (nextOpen) {
      const openingDay = formatLocalIsoDate(new Date());
      setTodayIso(openingDay);
      setDraftSince(sinceDay);
      setDraftUntil(untilDay);
      setPickingEnd(false);
      const parts = parseIsoParts(untilDay || openingDay);
      setViewYear(parts.year);
      setViewMonth(parts.month - 1);
    }
    onOpenChange(nextOpen);
  };

  const handleDayClick = (iso: string) => {
    if (iso > todayIso) return;
    if (!pickingEnd) {
      setDraftSince(iso);
      setDraftUntil(iso);
      setPickingEnd(true);
    } else {
      if (iso < draftSince) {
        setDraftUntil(draftSince);
        setDraftSince(iso);
      } else {
        setDraftUntil(iso);
      }
      setPickingEnd(false);
    }
  };

  const applyPreset = (start: string, end: string) => {
    setDraftSince(start);
    setDraftUntil(end);
    setPickingEnd(false);
    const parts = parseIsoParts(end);
    setViewYear(parts.year);
    setViewMonth(parts.month - 1);
  };

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const todayParts = parseIsoParts(todayIso);
  const canViewNextMonth = viewYear * 12 + viewMonth < todayParts.year * 12 + todayParts.month - 1;
  const nextMonth = () => {
    if (!canViewNextMonth) return;
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const cells = buildMonthGrid(viewYear, viewMonth);
  const navigateCalendarDays = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const step = CALENDAR_DAY_OFFSETS.get(event.key);
    const target = event.target;
    if (step === undefined || !(target instanceof HTMLButtonElement)) return;
    const iso = target.dataset.calendarDay;
    if (!iso) return;
    event.preventDefault();
    event.stopPropagation();
    const next = addDaysIso(iso, step);
    if (next > todayIso) return;
    const nextDay = event.currentTarget.querySelector<HTMLButtonElement>(`[data-calendar-day="${next}"]`);
    if (nextDay) {
      nextDay.focus({preventScroll:true});
      return;
    }
    const {year, month} = parseIsoParts(next);
    pendingCalendarFocus.current = next;
    setViewYear(year);
    setViewMonth(month - 1);
  };

  const weekdays = isZh ? RANGE_ZH.weekdays : WEEKDAYS_EN;
  const monthLabel = isZh
    ? `${viewYear}年${viewMonth + 1}月`
    : new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short" }).format(
        new Date(viewYear, viewMonth, 1),
      );

  const thisMonthStart = `${todayParts.year}-${String(todayParts.month).padStart(2, "0")}-01`;
  const lastMonthDate = new Date(todayParts.year, todayParts.month - 2, 1);
  const lastMonthEndDate = new Date(todayParts.year, todayParts.month - 1, 0);
  const lastMonthStart = formatLocalIsoDate(lastMonthDate);
  const lastMonthEnd = formatLocalIsoDate(lastMonthEndDate);

  const presets = [
    {
      label: isZh ? RANGE_ZH.last14Days : gt`Last 14d`,
      start: addDaysIso(todayIso, -13),
      end: todayIso,
    },
    {
      label: isZh ? RANGE_ZH.thisMonth : gt`This month`,
      start: thisMonthStart,
      end: todayIso,
    },
    {
      label: isZh ? RANGE_ZH.lastMonth : gt`Last month`,
      start: lastMonthStart,
      end: lastMonthEnd,
    },
    {
      label: isZh ? RANGE_ZH.last180Days : gt`Last 180d`,
      start: addDaysIso(todayIso, -179),
      end: todayIso,
    },
  ];

  const [rangeStart, rangeEnd] =
    draftSince <= draftUntil ? [draftSince, draftUntil] : [draftUntil, draftSince];

  return (
    <Popover open={open} onOpenChange={handleOpenChange} modal={anchor ? "trap-focus" : undefined}>
      {trigger ? <PopoverTrigger render={trigger} /> : null}
      <PopoverPopup
        data-usage-date-picker=""
        anchor={anchor}
        initialFocus={anchor ? firstDateField : undefined}
        finalFocus={anchor}
        onKeyDown={
          anchor
            ? (event) => {
                if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                handleOpenChange(false);
              }
            : undefined
        }
        align="end"
        sideOffset={6}
        className="w-72"
      >
        <div className="space-y-3 p-1">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <CalendarIcon className="size-3.5 text-muted-foreground" />
              {isZh ? RANGE_ZH.rangeCaption : gt`Custom date range`}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              ref={firstDateField}
              type="button"
              onClick={() => setPickingEnd(false)}
              className={cn(
                "rounded-md border px-2 py-1 text-left transition-colors",
                !pickingEnd
                  ? "border-primary/60 bg-primary/5"
                  : "border-border/70 bg-muted/30 hover:bg-muted/50",
              )}
            >
              <div className="text-3xs text-muted-foreground">
                {isZh ? RANGE_ZH.startDate : gt`Start`}
              </div>
              <div className="font-mono text-xs font-medium tabular-nums text-foreground">
                {rangeStart}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setPickingEnd(true)}
              className={cn(
                "rounded-md border px-2 py-1 text-left transition-colors",
                pickingEnd
                  ? "border-primary/60 bg-primary/5"
                  : "border-border/70 bg-muted/30 hover:bg-muted/50",
              )}
            >
              <div className="text-3xs text-muted-foreground">
                {isZh ? RANGE_ZH.endDate : gt`End`}
              </div>
              <div className="font-mono text-xs font-medium tabular-nums text-foreground">
                {rangeEnd}
              </div>
            </button>
          </div>

          <div className="flex flex-wrap gap-1">
            {presets.map((preset) => {
              const active = rangeStart === preset.start && rangeEnd === preset.end;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPreset(preset.start, preset.end)}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-2xs transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={prevMonth}
                aria-label={isZh ? RANGE_ZH.prevMonth : gt`Previous month`}
              >
                <ChevronLeftIcon className="size-3.5" />
              </Button>
              <span className="text-xs font-medium text-foreground">{monthLabel}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={nextMonth}
                aria-disabled={!canViewNextMonth || undefined}
                aria-label={isZh ? RANGE_ZH.nextMonth : gt`Next month`}
              >
                <ChevronRightIcon className="size-3.5" />
              </Button>
            </div>

            <div className="grid grid-cols-7 gap-0.5 text-center" onKeyDown={navigateCalendarDays}>
              {weekdays.map((wd) => (
                <div key={wd} className="py-0.5 text-3xs font-medium text-muted-foreground">
                  {wd}
                </div>
              ))}
              {cells.map((cell) => {
                if (cell.iso === null) {
                  return <div key={cell.key} className="h-7" />;
                }
                const iso = cell.iso;
                const dayNum = Number.parseInt(iso.slice(8, 10), 10);
                const isDisabled = iso > todayIso;
                const isStart = iso === rangeStart;
                const isEnd = iso === rangeEnd;
                const isInRange = iso > rangeStart && iso < rangeEnd;
                const isToday = iso === todayIso;
                return (
                  <button
                    key={iso}
                    type="button"
                    data-calendar-day={iso}
                    ref={(day) => {
                      if (day && pendingCalendarFocus.current === iso) {
                        pendingCalendarFocus.current = null;
                        day.focus({preventScroll:true});
                      }
                    }}
                    disabled={isDisabled}
                    onClick={() => handleDayClick(iso)}
                    className={cn(
                      "flex h-7 items-center justify-center rounded-md text-xs tabular-nums transition-colors",
                      isDisabled && "cursor-not-allowed text-muted-foreground/35",
                      !isDisabled && !isStart && !isEnd && !isInRange && "hover:bg-muted",
                      isInRange && "bg-primary/12 text-foreground",
                      (isStart || isEnd) && "bg-primary font-medium text-primary-foreground",
                      isToday && !isStart && !isEnd && "ring-1 ring-primary/50",
                    )}
                  >
                    {dayNum}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-1.5 border-t border-border/60 pt-2">
            <PopoverClose render={<Button type="button" variant="ghost" size="xs" />}>
              {isZh ? RANGE_ZH.cancel : gt`Cancel`}
            </PopoverClose>
            <Button
              type="button"
              size="xs"
              onClick={() => {
                onApply(rangeStart, rangeEnd);
                onOpenChange(false);
              }}
            >
              {isZh ? RANGE_ZH.apply : gt`Apply`}
            </Button>
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
