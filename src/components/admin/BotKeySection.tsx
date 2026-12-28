"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  apiGetBotKeyStatus,
  apiIssueBotKey,
  apiRevokeBotKey,
} from "@/lib/api/client-api";
import { ConfirmButton } from "./kit/parts";
import {
  LABEL_CLASS,
  PANEL_CLASS,
  TEXT_BUTTON_CLASS,
  TEXT_PRIMARY_CLASS,
} from "./kit/styles";
import { notify, notifyError } from "./kit/toast";

function formatTime(iso: string) {
  return new Date(iso).toLocaleString("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/** 一个机器人账号的接口密钥（docs/BOT.md）。明文只在刚生成时有，收起这一行就看不到了 */
export default function BotKeySection({ userId }: { userId: string }) {
  const [newKey, setNewKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, error, refetch } = useQuery({
    queryKey: ["admin", "bot-key", userId],
    queryFn: () => apiGetBotKeyStatus(userId),
  });

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      await refetch();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };

  const issue = () =>
    void run(async () => setNewKey((await apiIssueBotKey(userId)).key));

  const revoke = () =>
    void run(async () => {
      await apiRevokeBotKey(userId);
      setNewKey(null);
      notify({ type: "success", text: "密钥已吊销" });
    });

  const copy = async () => {
    if (!newKey) return;
    try {
      await navigator.clipboard.writeText(newKey);
      notify({ type: "success", text: "已复制" });
    } catch {
      notify({ type: "error", text: "复制失败，请手动选中复制" });
    }
  };

  const status = data?.status;

  return (
    <div className="space-y-2">
      <span className={LABEL_CLASS}>接口密钥</span>
      {newKey && (
        <div className={`${PANEL_CLASS} max-w-2xl space-y-2 p-3`}>
          <code className="block select-all break-all text-xs text-ink-body">
            {newKey}
          </code>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button
              type="button"
              onClick={() => void copy()}
              className={TEXT_PRIMARY_CLASS}
            >
              复制
            </button>
            <span className="text-xs text-ink-muted">
              只显示这一次，请现在存好
            </span>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {error ? (
          <>
            <span className="text-ink-muted">{error.message}</span>
            <button
              type="button"
              onClick={() => void refetch()}
              className={TEXT_BUTTON_CLASS}
            >
              重试
            </button>
          </>
        ) : status === undefined ? (
          <span className="text-ink-meta">加载中…</span>
        ) : status === null ? (
          <>
            <span className="text-ink-prose">还没有密钥</span>
            <button
              type="button"
              onClick={issue}
              disabled={busy}
              className={TEXT_PRIMARY_CLASS}
            >
              生成密钥
            </button>
          </>
        ) : (
          <>
            <span className="text-ink-prose">
              {formatTime(status.created_at)} 生成，
              {status.last_used_at
                ? `最近使用 ${formatTime(status.last_used_at)}`
                : "还没用过"}
            </span>
            <ConfirmButton
              onConfirm={issue}
              busy={busy}
              label="更换"
              confirmLabel="确认更换，旧密钥立即失效"
            />
            <ConfirmButton
              onConfirm={revoke}
              busy={busy}
              label="吊销"
              confirmLabel="确认吊销"
            />
          </>
        )}
      </div>
    </div>
  );
}
