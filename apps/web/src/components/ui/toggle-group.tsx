import type { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group";
import type { VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "~/lib/utils";
import { Toggle as ToggleComponent, type toggleVariants } from "~/components/ui/toggle";
import {
  T3GlassLens,
  useWebGL2GlassActive,
} from "~/workspace/liquid-glass-ui/T3LiquidGlassAdapter";

interface ToggleGroupContextValue extends VariantProps<typeof toggleVariants> {
  readonly activeValue?: string | undefined;
  readonly webglGlass?: boolean | undefined;
}

const ToggleGroupContext = React.createContext<ToggleGroupContextValue>({
  size: "default",
  variant: "default",
});

function ToggleGroup({
  className,
  variant = "segmented",
  size: sizeProp,
  orientation = "horizontal",
  children,
  ...props
}: ToggleGroupPrimitive.Props & VariantProps<typeof toggleVariants>) {
  const size =
    sizeProp === undefined ? (variant === "segmented" ? "segmented" : "default") : sizeProp;
  const webglGlassActive = useWebGL2GlassActive();
  const useGlassLens = variant === "segmented" && webglGlassActive;
  const firstValue = Array.isArray(props.value) ? props.value[0] : undefined;
  const activeValue = typeof firstValue === "string" ? firstValue : undefined;
  const value: ToggleGroupContextValue = {
    size,
    variant,
    activeValue,
    webglGlass: useGlassLens,
  };
  return (
    <ToggleGroupPrimitive
      className={cn(
        "flex w-fit *:focus-visible:z-10 dark:*:[[data-slot=separator]:has(+[data-slot=toggle]:hover)]:before:bg-input/64 dark:*:[[data-slot=separator]:has(+[data-slot=toggle][data-pressed])]:before:bg-input dark:*:[[data-slot=toggle]:hover+[data-slot=separator]]:before:bg-input/64 dark:*:[[data-slot=toggle][data-pressed]+[data-slot=separator]]:before:bg-input",
        orientation === "horizontal"
          ? "*:pointer-coarse:after:min-w-auto"
          : "*:pointer-coarse:after:min-h-auto",
        variant === "segmented"
          ? "gap-0.5 rounded-lg bg-input/40 p-0.5"
          : variant === "default"
            ? "gap-0.5"
            : orientation === "horizontal"
              ? "*:not-first:not-data-[slot=separator]:before:-start-[0.5px] *:not-last:not-data-[slot=separator]:before:-end-[0.5px] *:not-first:rounded-s-none *:not-last:rounded-e-none *:not-first:border-s-0 *:not-last:border-e-0 *:not-first:before:rounded-s-none *:not-last:before:rounded-e-none"
              : "*:not-first:not-data-[slot=separator]:before:-top-[0.5px] *:not-last:not-data-[slot=separator]:before:-bottom-[0.5px] flex-col *:not-first:rounded-t-none *:not-last:rounded-b-none *:not-first:border-t-0 *:not-last:border-b-0 *:not-first:before:rounded-t-none *:not-last:before:rounded-b-none *:data-[slot=toggle]:not-last:before:hidden dark:*:last:before:hidden dark:*:first:before:block",
        useGlassLens && "relative isolate rounded-full bg-black/[0.05] p-1 dark:bg-white/[0.08]",
        className,
      )}
      data-glass-host={useGlassLens ? "" : undefined}
      data-size={size}
      data-slot="toggle-group"
      data-variant={variant}
      orientation={orientation}
      {...props}
    >
      {useGlassLens && activeValue !== undefined ? <T3GlassLens value={activeValue} /> : null}
      <ToggleGroupContext value={value}>{children}</ToggleGroupContext>
    </ToggleGroupPrimitive>
  );
}

function Toggle({
  className,
  children,
  variant,
  size,
  ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  const context = React.use(ToggleGroupContext);

  const resolvedVariant = variant ?? context.variant;
  const resolvedSize = size ?? context.size;
  const useGlassLens = context.webglGlass === true && resolvedVariant === "segmented";
  const isSelected =
    useGlassLens && context.activeValue !== undefined && props.value === context.activeValue;

  return (
    <ToggleComponent
      className={cn(useGlassLens && "relative rounded-full", className)}
      data-size={resolvedSize}
      data-variant={resolvedVariant}
      role={useGlassLens ? "radio" : props.role}
      aria-checked={useGlassLens ? isSelected : props["aria-checked"]}
      size={resolvedSize}
      variant={resolvedVariant}
      {...props}
    >
      {isSelected ? (
        <span
          data-glass-highlight=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full bg-background shadow-xs dark:bg-card [[data-glass-moving]_&]:opacity-0"
        />
      ) : null}
      {useGlassLens ? (
        <span className="relative z-20 inline-flex items-center gap-1">{children}</span>
      ) : (
        children
      )}
    </ToggleComponent>
  );
}

export { ToggleGroup, Toggle, Toggle as ToggleGroupItem };
