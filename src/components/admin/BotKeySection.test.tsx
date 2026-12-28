// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/client-api", () => ({
  apiGetBotKeyStatus: vi.fn(),
  apiIssueBotKey: vi.fn(),
  apiRevokeBotKey: vi.fn(),
}));
vi.mock("./kit/toast", () => ({ notify: vi.fn(), notifyError: vi.fn() }));

import {
  apiGetBotKeyStatus,
  apiIssueBotKey,
  apiRevokeBotKey,
} from "@/lib/api/client-api";
import BotKeySection from "./BotKeySection";

const USED = { created_at: "2026-12-29T00:00:00Z", last_used_at: null };
let container: HTMLDivElement;
let root: Root;

const flush = () => act(() => new Promise((r) => setTimeout(r, 20)));
const button = (text: string) =>
  [...container.querySelectorAll("button")].find((b) =>
    b.textContent?.startsWith(text),
  );
const click = async (text: string) => {
  act(() => button(text)?.click());
  await flush();
};

async function render() {
  act(() =>
    root.render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <BotKeySection userId="u1" />
      </QueryClientProvider>,
    ),
  );
  await flush();
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("BotKeySection", () => {
  it("shows a new key once, with a reminder to save it", async () => {
    vi.mocked(apiGetBotKeyStatus)
      .mockResolvedValueOnce({ status: null })
      .mockResolvedValue({ status: USED });
    vi.mocked(apiIssueBotKey).mockResolvedValue({ key: "hetu_bot_abc" });
    await render();
    await click("生成密钥");
    expect(apiIssueBotKey).toHaveBeenCalledWith("u1");
    expect(container.textContent).toContain("hetu_bot_abc");
    expect(container.textContent).toContain("只显示这一次");
    expect(container.textContent).toContain("还没用过");
  });

  it("replaces and revokes only after a second click", async () => {
    vi.mocked(apiGetBotKeyStatus).mockResolvedValue({ status: USED });
    await render();
    await click("更换");
    await click("吊销");
    expect(apiIssueBotKey).not.toHaveBeenCalled();
    expect(apiRevokeBotKey).not.toHaveBeenCalled();
    await click("确认吊销");
    expect(apiRevokeBotKey).toHaveBeenCalledWith("u1");
  });

  it("offers a retry when the status cannot be loaded", async () => {
    vi.mocked(apiGetBotKeyStatus).mockRejectedValue(
      new Error("获取密钥状态失败"),
    );
    await render();
    expect(container.textContent).toContain("获取密钥状态失败");
    expect(button("重试")).toBeDefined();
    expect(button("生成密钥")).toBeUndefined();
  });
});
