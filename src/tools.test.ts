import { describe, expect, it } from "vitest";
import { ZpodApiClient } from "./client.js";
import { callMcpTool } from "./tools.js";

function mockFetch(handler: (url: string, init?: RequestInit) => { status: number; body: unknown }): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const out = handler(url, init);
    return new Response(JSON.stringify(out.body), {
      status: out.status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

describe("import tools map MCP snake_case fields to the API body", () => {
  it("sends start_import fields in the API's camelCase names, only what was passed", async () => {
    const calls: Array<{ method: string; url: string; body?: string; key?: string }> = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url, init) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        calls.push({
          method: String(init?.method || "GET"),
          url,
          body: typeof init?.body === "string" ? init.body : undefined,
          key: headers["idempotency-key"],
        });
        return { status: 200, body: { ok: true } };
      }),
    });

    await callMcpTool(
      "start_import",
      {
        source_url: "https://feeds.example.com/show.xml",
        show_id: "s1",
        studio_id: "org1",
        full_backlog: true,
        confirm_locked: true,
        confirm_incomplete: true,
        skip_same_guid: false,
        enrich_thin_notes: true,
        archive_no_audio: false,
        notify_directories: false,
        idempotency_key: "imp-1",
      },
      client,
    );
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "https://zpod.cc/api/v1/imports", key: "imp-1" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({
      sourceUrl: "https://feeds.example.com/show.xml",
      showId: "s1",
      studioId: "org1",
      fullBacklog: true,
      confirmLocked: true,
      confirmIncomplete: true,
      skipSameGuid: false,
      importEnrichLink: true,
      archiveNoAudio: false,
      fanout: false,
    });

    await callMcpTool("start_import", { source_url: "https://feeds.example.com/show.xml" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "https://zpod.cc/api/v1/imports" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ sourceUrl: "https://feeds.example.com/show.xml" });
    expect(calls.at(-1)!.key).toBeUndefined();

    const before = calls.length;
    expect((await callMcpTool("start_import", {}, client)).isError).toBe(true);
    expect((await callMcpTool("start_import", { source_url: "   " }, client)).isError).toBe(true);
    expect(calls.length).toBe(before);
  });

  it("sends preview_import fields to the preview route", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url, init) => {
        calls.push({ method: String(init?.method || "GET"), url, body: typeof init?.body === "string" ? init.body : undefined });
        return { status: 200, body: { ok: true } };
      }),
    });

    await callMcpTool(
      "preview_import",
      { source_url: "https://feeds.example.com/other.xml", show_id: "s2", full_backlog: true },
      client,
    );
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "https://zpod.cc/api/v1/imports/preview" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({
      sourceUrl: "https://feeds.example.com/other.xml",
      showId: "s2",
      fullBacklog: true,
    });

    await callMcpTool("preview_import", { source_url: "https://feeds.example.com/other.xml", studio_id: "org1" }, client);
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ sourceUrl: "https://feeds.example.com/other.xml", studioId: "org1" });

    const before = calls.length;
    expect((await callMcpTool("preview_import", { show_id: "s2" }, client)).isError).toBe(true);
    expect(calls.length).toBe(before);
  });
});
