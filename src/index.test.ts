import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ZpodApiClient,
  callMcpTool,
  clientFromEnv,
  handleMcpRequest,
  MCP_SERVER_VERSION,
  MCP_TOOLS,
  parseMcpFrames,
  parseStdioMessages,
  encodeMcpFrame,
  encodeMcpLine,
} from "./index.js";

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

describe("zpod mcp", () => {
  it("lists the tool catalog without audio-byte tools", () => {
    const names = MCP_TOOLS.map((t) => t.name);
    expect(names).toEqual([
      "whoami",
      "list_shows",
      "get_show",
      "create_show",
      "update_show",
      "set_show_cover",
      "get_custom_domain",
      "set_custom_domain",
      "check_custom_domain",
      "list_tiers",
      "get_tier",
      "create_tier",
      "update_tier",
      "change_tier_price",
      "archive_tier",
      "unarchive_tier",
      "delete_tier",
      "reorder_tiers",
      "update_support_settings",
      "list_directory_links",
      "parse_directory_link",
      "find_directory_listings",
      "confirm_directory_listing",
      "set_directory_link",
      "list_episodes",
      "get_episode",
      "get_transcript",
      "get_chapters",
      "create_episode",
      "update_episode",
      "get_upload_url",
      "commit_media",
      "get_artwork_upload_url",
      "commit_artwork",
      "set_chapters",
      "set_transcript_generation",
      "get_transcript_upload_url",
      "commit_transcript",
      "validate_episode",
      "publish_episode",
      "unpublish_episode",
      "list_archive_candidates",
      "publish_as_archive",
      // Owner token, confirm: true, and Studio's emailed two-hour wait.
      "delete_episode",
      "get_show_stats",
      "get_episode_stats",
      "get_episode_launches",
      "preview_import",
      "start_import",
      "list_imports",
      "get_import",
      "cancel_import",
      "retry_import",
      "resume_import",
    ]);
    // zPod's staff-only 404 tools are not part of this package.
    expect(names.some((n) => n.includes("404"))).toBe(false);
    expect(names).not.toContain("delete_show");
    expect(names).not.toContain("remove_custom_domain");
    for (const tool of MCP_TOOLS) {
      const props = (tool.inputSchema.properties ?? {}) as Record<string, unknown>;
      expect(Object.keys(props).some((k) => k.toLowerCase().includes("base64") || k.toLowerCase().includes("audio_bytes"))).toBe(
        false,
      );
    }
  });

  it("creates and edits shows and sets a custom domain, with no removal tool", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url, init) => {
        calls.push({ method: String(init?.method || "GET"), url, body: typeof init?.body === "string" ? init.body : undefined });
        return { status: 200, body: { ok: true } };
      }),
    });
    await callMcpTool("create_show", { title: "New Show", studio_id: "org1", time_zone: "America/Chicago" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "https://zpod.cc/api/v1/shows" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ title: "New Show", studioId: "org1", timeZone: "America/Chicago" });
    expect((await callMcpTool("create_show", {}, client)).isError).toBe(true);

    await callMcpTool("update_show", { show_id: "s1", explicit: true, owner_email: "host@example.com" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", url: "https://zpod.cc/api/v1/shows/s1" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ explicit: true, ownerEmail: "host@example.com" });

    await callMcpTool("set_show_cover", { show_id: "s1", url: "https://example.com/cover.png" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "https://zpod.cc/api/v1/shows/s1/artwork/url" });

    await callMcpTool("get_custom_domain", { show_id: "s1" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "GET", url: "https://zpod.cc/api/v1/shows/s1/custom-domain" });
    await callMcpTool("set_custom_domain", { show_id: "s1", hostname: "pod.example.com" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "PUT", url: "https://zpod.cc/api/v1/shows/s1/custom-domain" });
    const before = calls.length;
    expect((await callMcpTool("set_custom_domain", { show_id: "s1", hostname: " " }, client)).isError).toBe(true);
    expect(calls.length).toBe(before);
    await callMcpTool("check_custom_domain", { show_id: "s1" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "https://zpod.cc/api/v1/shows/s1/custom-domain/check" });
  });

  it("wraps the Supporter tier routes with typed inputs and Idempotency-Key", async () => {
    const calls: Array<{ method: string; url: string; body?: string; key?: string }> = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url, init) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        calls.push({ method: String(init?.method || "GET"), url, body: typeof init?.body === "string" ? init.body : undefined, key: headers["idempotency-key"] });
        return { status: 200, body: { ok: true } };
      }),
    });
    const base = "https://zpod.cc/api/v1/shows/s1/tiers";
    await callMcpTool("list_tiers", { show_id: "s1" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "GET", url: base });
    await callMcpTool("create_tier", { show_id: "s1", name: "Backstage", monthly_amount: 15, visibility: "hidden", trial_days: 7, welcome_page: "/p/welcome", idempotency_key: "k1" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: base, key: "k1" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ name: "Backstage", monthlyAmount: 15, visibility: "hidden", trialDays: 7, welcomePath: "/p/welcome" });
    await callMcpTool("update_tier", { show_id: "s1", tier_id: "t1", description: "Inner circle" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", url: `${base}/t1` });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ description: "Inner circle" });
    await callMcpTool("change_tier_price", { show_id: "s1", tier_id: "t1", interval: "month", amount: 20, idempotency_key: "k2" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: `${base}/t1/price`, key: "k2" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ interval: "month", amount: "20" });
    for (const [tool, method, tail] of [["get_tier", "GET", ""], ["archive_tier", "POST", "/archive"], ["unarchive_tier", "POST", "/unarchive"], ["delete_tier", "DELETE", ""]] as const) {
      await callMcpTool(tool, { show_id: "s1", tier_id: "t1" }, client);
      expect(calls.at(-1)).toMatchObject({ method, url: `${base}/t1${tail}` });
    }
    await callMcpTool("reorder_tiers", { show_id: "s1", tier_ids: ["t2", "t1"] }, client);
    expect(calls.at(-1)).toMatchObject({ method: "PUT", url: `${base}/order` });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ tierIds: ["t2", "t1"] });
    const before = calls.length;
    expect((await callMcpTool("create_tier", { show_id: "s1" }, client)).isError).toBe(true);
    expect((await callMcpTool("change_tier_price", { show_id: "s1", tier_id: "t1", interval: "week", amount: 5 }, client)).isError).toBe(true);
    expect((await callMcpTool("archive_tier", { show_id: "s1" }, client)).isError).toBe(true);
    expect(calls.length).toBe(before);
    const create = MCP_TOOLS.find((t) => t.name === "create_tier")!.inputSchema as { properties: Record<string, { type?: string; enum?: string[] }> };
    expect(create.properties.visibility?.enum).toEqual(["public", "hidden"]);
    expect(create.properties.monthly_amount?.type).toBe("number");
    expect(create.properties).toMatchObject({ trial_days: { maximum: 30 }, description: { maxLength: 500 }, welcome_message: { maxLength: 500 }, benefits: { maxItems: 15, items: { maxLength: 80 } } });
  });

  it("sets the Support intervals, default and studio-wide policy through support-settings, sending only what was passed", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url, init) => {
        calls.push({ method: String(init?.method || "GET"), url, body: typeof init?.body === "string" ? init.body : undefined });
        return { status: 200, body: { ok: true } };
      }),
    });
    await callMcpTool("update_support_settings", { show_id: "s1", intervals: ["month", "year"], default_interval: "month", price_change_policy: "keep" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", url: "https://zpod.cc/api/v1/shows/s1/support-settings" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ supportIntervals: ["month", "year"], supportDefaultInterval: "month", priceChangePolicy: "keep" });
    await callMcpTool("update_support_settings", { show_id: "s1", price_change_policy: "move_at_renewal" }, client);
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ priceChangePolicy: "move_at_renewal" });
    const before = calls.length;
    expect((await callMcpTool("update_support_settings", { show_id: "s1" }, client)).isError).toBe(true);
    expect((await callMcpTool("update_support_settings", {}, client)).isError).toBe(true);
    expect(calls.length).toBe(before);
    const tool = MCP_TOOLS.find((t) => t.name === "update_support_settings")!;
    expect(tool.description).toContain("whole studio");
  });

  it("sends a show's Value 4 Value block in the API's field names, and null to clear it", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url, init) => {
        calls.push({ method: String(init?.method || "GET"), url, body: typeof init?.body === "string" ? init.body : undefined });
        return { status: 200, body: { ok: true } };
      }),
    });
    const update = MCP_TOOLS.find((t) => t.name === "update_show")!;
    expect((update.inputSchema.properties as Record<string, unknown>).value).toBeTruthy();
    await callMcpTool(
      "update_show",
      {
        show_id: "s1",
        value: {
          type: "lightning",
          method: "keysend",
          recipients: [
            { name: "Host", type: "node", address: "03abc", split: 95, custom_key: "696969", custom_value: "v" },
            { name: "App", type: "lnaddress", address: "fees@app.example", split: 5, fee: true },
          ],
        },
      },
      client,
    );
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", url: "https://zpod.cc/api/v1/shows/s1" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({
      value: {
        type: "lightning",
        method: "keysend",
        recipients: [
          { name: "Host", type: "node", address: "03abc", split: 95, customKey: "696969", customValue: "v" },
          { name: "App", type: "lnaddress", address: "fees@app.example", split: 5, fee: true },
        ],
      },
    });
    await callMcpTool("update_show", { show_id: "s1", value: null }, client);
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ value: null });
  });


  it("passes soundbites through episode create and update", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url, init) => {
        calls.push({ method: String(init?.method || "GET"), url, body: typeof init?.body === "string" ? init.body : undefined });
        return { status: 200, body: { ok: true } };
      }),
    });
    const bite = [{ startTime: 30, duration: 45, title: "The Hook" }];
    await callMcpTool("create_episode", { show_id: "s1", title: "One", soundbites: bite }, client);
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ title: "One", soundbites: bite });
    await callMcpTool("update_episode", { episode_id: "e1", soundbites: [] }, client);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", url: "https://zpod.cc/api/v1/episodes/e1" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ soundbites: [] });
    const schema = MCP_TOOLS.find((t) => t.name === "update_episode")!.inputSchema as { properties: Record<string, { maxItems?: number }> };
    expect(schema.properties.soundbites?.maxItems).toBe(1);
  });



  it("reads a transcript as its paging facts, then the words as plain text", async () => {
    const calls: string[] = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url) => {
        calls.push(url);
        if (url.includes("/episodes/missing/")) return { status: 404, body: { error: "no_transcript", message: "This episode has no transcript." } };
        if (url.endsWith("/chapters")) return { status: 200, body: { version: "1.2.0", chapters: [{ startTime: 0, title: "Welcome" }] } };
        return {
          status: 200,
          body: { episodeId: "e1", format: "timed", source: "vtt", durationSeconds: 60, offset: 0, nextOffset: 12, totalChars: 30, text: "[0:00] Ann Lee: Hello." },
        };
      }),
    });
    const page = await callMcpTool("get_transcript", { episode_id: "e1", format: "timed", offset: 0, limit: 1000 }, client);
    expect(Object.fromEntries(new URL(calls.at(-1)!).searchParams)).toEqual({ format: "timed", offset: "0", limit: "1000" });
    expect(new URL(calls.at(-1)!).pathname).toBe("/api/v1/episodes/e1/transcript");
    expect(page.isError).toBe(false);
    expect(page.content).toHaveLength(2);
    expect(JSON.parse(page.content[0]!.text)).toEqual({ episodeId: "e1", format: "timed", source: "vtt", durationSeconds: 60, offset: 0, nextOffset: 12, totalChars: 30 });
    expect(page.content[1]!.text).toBe("[0:00] Ann Lee: Hello.");

    await callMcpTool("get_transcript", { episode_id: "e1" }, client);
    expect(calls.at(-1)).toBe("https://zpod.cc/api/v1/episodes/e1/transcript");

    const none = await callMcpTool("get_transcript", { episode_id: "missing" }, client);
    expect(none.isError).toBe(true);
    expect(none.content[0]!.text).toContain("no_transcript");
    expect((await callMcpTool("get_transcript", {}, client)).isError).toBe(true);

    const chapters = await callMcpTool("get_chapters", { episode_id: "e1" }, client);
    expect(calls.at(-1)).toBe("https://zpod.cc/api/v1/episodes/e1/chapters");
    expect(JSON.parse(chapters.content[0]!.text)).toEqual({ version: "1.2.0", chapters: [{ startTime: 0, title: "Welcome" }] });
  });

  it("reads statistics and episode launches", async () => {
    const calls: string[] = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url) => {
        calls.push(url);
        return { status: 200, body: { ok: true } };
      }),
    });
    await callMcpTool("get_episode_launches", { show_id: "s 1", limit: 5 }, client);
    expect(calls.at(-1)).toBe("https://zpod.cc/api/v1/shows/s%201/launches?limit=5");
    await callMcpTool("get_episode_launches", { show_id: "s1" }, client);
    expect(calls.at(-1)).toBe("https://zpod.cc/api/v1/shows/s1/launches");
    expect((await callMcpTool("get_episode_launches", {}, client)).isError).toBe(true);
    await callMcpTool("get_show_stats", { show_id: "s1" }, client);
    expect(new URL(calls.at(-1)!).pathname).toBe("/api/v1/shows/s1/stats");
    await callMcpTool("get_episode_stats", { episode_id: "e1" }, client);
    expect(new URL(calls.at(-1)!).pathname).toBe("/api/v1/episodes/e1/stats");
  });

  it("deletes an episode only with confirm, through the API's own checks", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url, init) => {
        calls.push({ method: String(init?.method || "GET"), url, body: typeof init?.body === "string" ? init.body : undefined });
        return { status: 202, body: { step: "email_sent" } };
      }),
    });
    const refused = await callMcpTool("delete_episode", { episode_id: "e1" }, client);
    expect(refused.isError).toBe(true);
    expect(calls).toHaveLength(0);
    await callMcpTool("delete_episode", { episode_id: "e1", confirm: true, confirm_name: "Episode One" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "https://zpod.cc/api/v1/episodes/e1/delete" });
    expect(JSON.parse(calls.at(-1)!.body!)).toMatchObject({ confirm: true, confirmName: "Episode One" });
  });

  it("sets transcript generation on shows and episodes", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url, init) => {
        calls.push({ method: String(init?.method || "GET"), url, body: typeof init?.body === "string" ? init.body : undefined });
        return { status: 200, body: { ok: true } };
      }),
    });
    await callMcpTool("update_show", { show_id: "s1", transcript_generation: "enabled_per_episode" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", url: "https://zpod.cc/api/v1/shows/s1" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ transcriptGeneration: "enabled_per_episode" });
    await callMcpTool("create_episode", { show_id: "s1", title: "One", transcript_generation: "enabled" }, client);
    expect(JSON.parse(calls.at(-1)!.body!)).toMatchObject({ title: "One", transcriptGeneration: "enabled" });
    await callMcpTool("set_transcript_generation", { episode_id: "e1", generation: "disabled" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "PUT", url: "https://zpod.cc/api/v1/episodes/e1/transcript-generation" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ generation: "disabled" });
    const before = calls.length;
    expect((await callMcpTool("set_transcript_generation", { episode_id: "e1" }, client)).isError).toBe(true);
    expect(calls.length).toBe(before);
  });

  it("wraps /api/v1 and maps insufficient_scope on publish", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url, init) => {
        calls.push({ method: String(init?.method || "GET"), url, body: typeof init?.body === "string" ? init.body : undefined });
        if (url.endsWith("/api/v1/shows")) {
          return { status: 200, body: { shows: [{ id: "s1", feedUrl: "https://rss.podfora.com/show-abc123" }] } };
        }
        if (url.includes("/publish")) {
          return { status: 403, body: { error: "insufficient_scope", message: "This token needs publish." } };
        }
        if (url.includes("/schedule")) {
          return { status: 200, body: { episode: { id: "e1", status: "scheduled" } } };
        }
        return { status: 200, body: { ok: true } };
      }),
    });
    const listed = await callMcpTool("list_shows", {}, client);
    expect(listed.isError).toBe(false);
    expect(listed.content[0]?.text).toContain("rss.podfora.com");
    expect(calls[0]?.url).toBe("https://zpod.cc/api/v1/shows");
    expect(calls[0]?.method).toBe("GET");

    await callMcpTool("whoami", {}, client);
    expect(calls.at(-1)?.url).toBe("https://zpod.cc/api/v1/me");
    expect(calls.at(-1)?.method).toBe("GET");

    const denied = await callMcpTool("publish_episode", { episode_id: "e1" }, client);
    expect(denied.isError).toBe(true);
    expect(denied.content[0]?.text).toContain("insufficient_scope");

    const scheduled = await callMcpTool("publish_episode", { episode_id: "e1", published_at: "06 Oct 2026 09:00" }, client);
    expect(scheduled.isError).toBe(false);
    expect(calls.at(-1)?.url).toContain("/schedule");
    expect(calls.at(-1)?.body).toContain("publishedAt");
  });

  it("lists drafts without audio and publishes them as archive episodes", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch((url, init) => {
        calls.push({ method: String(init?.method || "GET"), url, body: typeof init?.body === "string" ? init.body : undefined });
        return { status: 200, body: { ok: true } };
      }),
    });
    await callMcpTool("list_episodes", { show_id: "s1", status: "draft", has_audio: false, limit: 200, offset: 200 }, client);
    const listUrl = new URL(calls.at(-1)!.url);
    expect(listUrl.pathname).toBe("/api/v1/shows/s1/episodes");
    expect(Object.fromEntries(listUrl.searchParams)).toEqual({ status: "draft", limit: "200", offset: "200", hasAudio: "false" });

    await callMcpTool("list_archive_candidates", { show_id: "s1" }, client);
    expect(calls.at(-1)).toMatchObject({ method: "GET", url: "https://zpod.cc/api/v1/shows/s1/episodes/archive-candidates" });

    await callMcpTool("publish_as_archive", { show_id: "s1", episode_ids: ["e1", "e2"] }, client);
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "https://zpod.cc/api/v1/shows/s1/episodes/publish-archive" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ episodeIds: ["e1", "e2"] });

    await callMcpTool("publish_as_archive", { show_id: "s1", all: true }, client);
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ all: true });

    const before = calls.length;
    const missing = await callMcpTool("publish_as_archive", { show_id: "s1" }, client);
    expect(missing.isError).toBe(true);
    expect(calls.length).toBe(before);
  });

  it("handles MCP initialize and tools/list over JSON-RPC", async () => {
    const client = new ZpodApiClient({
      token: "zpod_live_test",
      baseUrl: "https://zpod.cc",
      fetchImpl: mockFetch(() => ({ status: 200, body: { shows: [] } })),
    });
    const init = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, client);
    expect(init?.result).toMatchObject({ protocolVersion: "2025-03-26", serverInfo: { name: "zpod", version: MCP_SERVER_VERSION } });
    const listed = await handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" }, client);
    const tools = (listed?.result as { tools: Array<{ name: string }> }).tools;
    expect(tools.map((t) => t.name)).toContain("get_upload_url");
    const frame = encodeMcpFrame({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    const parsed = parseMcpFrames(frame);
    expect(parsed.messages[0]?.method).toBe("tools/list");
  });

  it("reports the package version as the server version", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    expect(MCP_SERVER_VERSION).toBe(pkg.version);
  });

  it("reads newline-delimited stdio messages and keeps partial lines", () => {
    const first = encodeMcpLine({ jsonrpc: "2.0", id: 1, method: "initialize" });
    const second = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const parsed = parseStdioMessages(first + second.slice(0, 10));
    expect(parsed.messages).toEqual([{ message: { jsonrpc: "2.0", id: 1, method: "initialize" }, framing: "line" }]);
    const done = parseStdioMessages(parsed.rest + second.slice(10) + "\n");
    expect(done.messages[0]).toMatchObject({ message: { method: "tools/list" }, framing: "line" });
    expect(done.rest).toBe("");
  });

  it("still reads Content-Length frames, counting bytes", () => {
    const frame = encodeMcpFrame({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_show", arguments: { show_id: "Psalmé ✝" } } });
    const parsed = parseStdioMessages(frame + encodeMcpLine({ jsonrpc: "2.0", id: 2, method: "ping" }));
    expect(parsed.messages.map((m) => m.framing)).toEqual(["content-length", "line"]);
    expect((parsed.messages[0]?.message.params as { arguments: { show_id: string } }).arguments.show_id).toBe("Psalmé ✝");
    const partial = parseMcpFrames(frame.slice(0, -2));
    expect(partial.messages).toEqual([]);
  });

  it("requires a token and defaults to zpod.cc", () => {
    expect(() => clientFromEnv({})).toThrow(/ZPOD_API_TOKEN/);
    expect(clientFromEnv({ ZPOD_API_TOKEN: "t" }).baseUrl).toBe("https://zpod.cc");
    expect(clientFromEnv({ ZPOD_API_TOKEN: "t", ZPOD_API_BASE: "https://example.test/" }).baseUrl).toBe("https://example.test");
  });
});
