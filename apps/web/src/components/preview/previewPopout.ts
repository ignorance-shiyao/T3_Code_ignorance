import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";

import {
  closeServerPictureInPicture,
  openServerPictureInPicture,
} from "~/browser/serverPictureInPicture";
import { m } from "~/i18n/messages";
import { toastManager } from "~/components/ui/toast";
import { previewBridge } from "./previewBridge";

export async function setPreviewPoppedOut(input: {
  readonly threadRef: ScopedThreadRef;
  readonly tabId: string;
  readonly runtimeTabId: string;
  readonly streamed: boolean;
  readonly open: boolean;
  readonly seed?: HTMLCanvasElement | null;
}): Promise<void> {
  try {
    if (input.streamed) {
      if (input.open) {
        await openServerPictureInPicture({
          ...input.threadRef,
          tabId: input.tabId,
          seed: input.seed ?? null,
        });
      } else {
        closeServerPictureInPicture();
      }
    } else if (previewBridge) {
      const operation = input.open
        ? previewBridge.pictureInPicture.open
        : previewBridge.pictureInPicture.close;
      await operation(input.runtimeTabId);
    }
  } catch (error) {
    toastManager.add({
      type: "error",
      title: m(
        input.open ? msg("Unable to pop out preview") : msg("Unable to update popped-out preview"),
      ),
      description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
    });
  }
}
