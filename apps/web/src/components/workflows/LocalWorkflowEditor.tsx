import { WorkflowIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useState } from "react";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";

const origin = "http://127.0.0.1:43872";

function EditorFrame({ onRun }: { onRun: (id: string) => void }) {
  const gt = useGT();
  const [phase, setPhase] = useState<"loading" | "ready" | "offline">("loading");
  const [run, setRun] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const attach = useStableCallback((frame: HTMLIFrameElement) => {
    const connect = () => frame.contentWindow?.postMessage("workflow-connect", origin);
    const timer = window.setTimeout(() => setPhase("offline"), 5000);
    function receive(event: MessageEvent) {
      if (event.origin !== origin || event.source !== frame.contentWindow) return;
      const message: unknown = event.data;
      if (
        !message ||
        typeof message !== "object" ||
        !("type" in message) ||
        message.type !== "workflow-editor" ||
        !("runId" in message)
      )
        return;
      const id = message.runId;
      if (id !== null && (typeof id !== "string" || !/^[a-f0-9]{32}$/.test(id))) return;
      window.clearTimeout(timer);
      setRun(id);
      setPhase("ready");
    }
    window.addEventListener("message", receive);
    connect();
    return () => {
      window.removeEventListener("message", receive);
      window.clearTimeout(timer);
    };
  });

  return (
    <>
      <div className="flex items-center gap-3 pe-10">
        <DialogTitle>
          <T>本机工作流编排</T>
        </DialogTitle>
        {run && (
          <Button size="sm" variant="outline" onClick={() => onRun(run)}>
            <T>查看运行详情</T>
          </Button>
        )}
      </div>
      {phase !== "ready" && (
        <div role="status" className="m-auto space-y-3 text-sm">
          {phase === "loading" ? (
            <T>正在连接本机编排服务…</T>
          ) : (
            <>
              <p>
                <T>无法连接本机编排服务。请启动服务后重试。</T>
              </p>
              <code className="block break-all">
                node ~/PersonalProjects/workflow_automation/server.mjs --embedded
              </code>
              <Button
                size="sm"
                onClick={() => {
                  setPhase("loading");
                  setAttempt(attempt + 1);
                }}
              >
                <T>重试</T>
              </Button>
            </>
          )}
        </div>
      )}
      <iframe
        key={attempt}
        ref={attach}
        title={gt`工作流编辑器`}
        src={origin + "/editor"}
        sandbox="allow-scripts allow-same-origin"
        referrerPolicy="no-referrer"
        onLoad={(event) =>
          event.currentTarget.contentWindow?.postMessage("workflow-connect", origin)
        }
        className={phase === "ready" ? "min-h-0 w-full flex-1 border-0" : "hidden"}
      />
    </>
  );
}

export function LocalWorkflowEditor({ onRun }: { onRun: (id: string) => void }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" aria-label={gt`本机编排`} onClick={() => setOpen(true)}>
        <WorkflowIcon />
        <span className="hidden sm:inline">
          <T>本机编排</T>
        </span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup className="h-[88dvh] w-[96vw] max-w-5xl overflow-hidden">
          <div className="flex h-full min-h-0 flex-col gap-2 p-4">
            <EditorFrame
              onRun={(id) => {
                setOpen(false);
                onRun(id);
              }}
            />
          </div>
        </DialogPopup>
      </Dialog>
    </>
  );
}
