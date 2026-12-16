import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  XIcon,
} from "lucide-react";
import { useGT, useLocale } from "gt-react";
import { useState } from "react";

import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function todayIsoDate(): string {
  return formatIsoDate(new Date());
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return formatIsoDate(d);
}

function datePickerMonth(value: string): Date {
  const date = value ? new Date(`${value}T00:00:00`) : new Date();
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

export function BoardDatePicker({
  value,
  onChange,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [viewDate, setViewDate] = useState(() => datePickerMonth(value));
  const viewYear = viewDate.getFullYear();
  const viewMonth = viewDate.getMonth();
  const todayStr = todayIsoDate();
  const weekdayFormatter = new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" });
  const weekdays = [0, 1, 2, 3, 4, 5, 6].map((dayOffset) => ({
    id: dayOffset,
    label: weekdayFormatter.format(new Date(Date.UTC(2026, 0, 4 + dayOffset))),
  }));
  const monthLabel = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
  }).format(new Date(viewYear, viewMonth, 1));

  const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: Array<{ key: string; iso: string | null; day: number | null }> = [];
  for (let i = 0; i < firstDayOfMonth; i += 1) {
    cells.push({ key: `pad-${i}`, iso: null, day: null });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({ key: iso, iso, day: d });
  }

  function shiftMonth(delta: number) {
    setViewDate(new Date(viewYear, viewMonth + delta, 1));
  }

  const presets = [
    { label: gt`Today`, iso: addDaysIso(0) },
    { label: gt`Tomorrow`, iso: addDaysIso(1) },
    { label: gt`In 3 days`, iso: addDaysIso(3) },
    { label: gt`Next week`, iso: addDaysIso(7) },
  ];

  return (
    <div className="relative">
      <Popover
        open={open}
        onOpenChange={(next) => {
          // Each new visit starts on the schedule already shown by the trigger.
          if (next) setViewDate(datePickerMonth(value));
          setOpen(next);
        }}
      >
        <PopoverTrigger
          render={
            <button
              type="button"
              className="inline-flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 pr-8 text-left text-sm shadow-xs transition-colors hover:border-ring/60 focus-visible:border-ring focus-visible:outline-none"
            />
          }
        >
          <span className="flex items-center gap-2 tabular-nums">
            <CalendarIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
            <span className={value ? "text-foreground" : "text-muted-foreground"}>
              {value || gt`Select date`}
            </span>
          </span>
          {!value ? (
            <ChevronDownIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
          ) : null}
        </PopoverTrigger>
        <PopoverPopup align="start" sideOffset={6} className="w-68">
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {presets.map((preset) => (
              <button
                key={preset.iso}
                type="button"
                onClick={() => {
                  onChange(preset.iso);
                  setOpen(false);
                }}
                className={`rounded-md border px-2 py-0.5 text-2xs font-medium transition-colors ${
                  value === preset.iso
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border/80 bg-muted/40 text-muted-foreground hover:border-border hover:text-foreground"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              aria-label={gt`Previous month`}
              onClick={() => shiftMonth(-1)}
              className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <ChevronLeftIcon aria-hidden="true" className="size-4" />
            </button>
            <span className="text-xs font-semibold tabular-nums text-foreground">{monthLabel}</span>
            <button
              type="button"
              aria-label={gt`Next month`}
              onClick={() => shiftMonth(1)}
              className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <ChevronRightIcon aria-hidden="true" className="size-4" />
            </button>
          </div>
          <div className="mb-1 grid grid-cols-7 text-center text-2xs font-medium text-muted-foreground">
            {weekdays.map((wd) => (
              <span key={wd.id} className="py-1">
                {wd.label}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center text-xs tabular-nums">
            {cells.map((cell) =>
              cell.iso ? (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => {
                    onChange(cell.iso!);
                    setOpen(false);
                  }}
                  className={`flex h-7 items-center justify-center rounded-lg transition-colors ${
                    value === cell.iso
                      ? "bg-primary font-semibold text-primary-foreground"
                      : cell.iso === todayStr
                        ? "bg-primary/10 font-semibold text-primary hover:bg-primary/20"
                        : "text-foreground hover:bg-accent"
                  }`}
                >
                  {cell.day}
                </button>
              ) : (
                <span key={cell.key} />
              ),
            )}
          </div>
          {value && (
            <div className="mt-2 flex justify-end border-t border-border/60 pt-2">
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                className="text-2xs font-medium text-muted-foreground hover:text-foreground"
              >
                {gt`Clear`}
              </button>
            </div>
          )}
        </PopoverPopup>
      </Popover>
      {value ? (
        <button
          type="button"
          aria-label={gt`Clear`}
          onClick={() => onChange("")}
          className="absolute top-1/2 right-2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <XIcon aria-hidden="true" className="size-3" />
        </button>
      ) : null}
    </div>
  );
}
