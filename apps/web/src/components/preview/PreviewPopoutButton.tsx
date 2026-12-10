import { useGT } from "gt-react";
import { PanelTopClose, PictureInPicture2 } from "lucide-react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";

export function PreviewPopoutButton({
  poppedOut = false,
  disabled,
  onClick,
}: {
  readonly poppedOut?: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}) {
  const gt = useGT();
  const label = poppedOut ? gt`Return preview` : gt`Pop preview into separate window`;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <Button
          type="button"
          variant={poppedOut ? "secondary" : "ghost"}
          size="icon-xs"
          aria-label={label}
          disabled={disabled}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClick}
        />
      }
    >
      {poppedOut ? <PanelTopClose /> : <PictureInPicture2 />}
    </SharedTooltipTrigger>
  );
}
