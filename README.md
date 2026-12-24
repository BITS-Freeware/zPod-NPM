# zPod MCP

`@zpod/mcp` is the official [Model Context Protocol](https://modelcontextprotocol.io) server for [zPod](https://zpod.cc). It runs on your own machine over stdio and turns the zPod REST API (`/api/v1`) into tools an AI client can call: list shows, create draft episodes, upload audio through presigned URLs, set chapters and transcripts, read transcripts and statistics, validate, and publish.

It is a thin wrapper. Every tool call is one request to `https://zpod.cc/api/v1` with your API token, so the server can do exactly what the token can do and nothing more.

zPod also hosts the same tools at `https://zpod.cc/mcp`, for apps that sign in with OAuth and for clients that send a Bearer header, so nothing needs installing. See [Hosted Server](#hosted-server).

## Requirements

- Node.js 20 or later
- A zPod API token. Create one in Studio under **Account → Developer / API Tokens**. Tokens need a paid plan and start with `zpod_live_`. Publishing, scheduling, and unpublishing need a token with the `publish` scope.

## Set Up Your Client

Most clients take the same JSON block. Put your token in the `env` section, not in a prompt.

```json
{
  "mcpServers": {
    "zpod": {
      "command": "npx",
      "args": ["-y", "@zpod/mcp"],
      "env": {
        "ZPOD_API_TOKEN": "zpod_live_..."
      }
    }
  }
}
```

- **Claude Desktop:** add the block to `claude_desktop_config.json` and restart the app.
- **Cursor:** add it to `.cursor/mcp.json` in your project, or to the global MCP settings.
- **Claude Code:** `claude mcp add zpod --env ZPOD_API_TOKEN=zpod_live_... -- npx -y @zpod/mcp`

### Hosted Server

You can skip the install and connect to `https://zpod.cc/mcp` in either of two ways.

**Sign in (OAuth).** Apps that add remote MCP servers by URL, such as the Claude and ChatGPT apps, can add `https://zpod.cc/mcp` as a connector. The app opens a zPod page where you sign in and approve the connection. The connection then appears under Account → Developer in zPod, where Disconnect removes it. Needs zPod 1.100.0 or later.

**API token.** Clients that send custom headers can connect with `Authorization: Bearer zpod_live_...` instead. For example, in Claude Code:

```sh
claude mcp add --transport http zpod https://zpod.cc/mcp --header "Authorization: Bearer zpod_live_..."
```

Both ways need a paid plan, the same as creating an API token.

### Environment Variables

| Variable | Required | Meaning |
| --- | --- | --- |
| `ZPOD_API_TOKEN` | Yes | Your zPod API token, sent as a Bearer token. |
| `ZPOD_API_BASE` | No | API origin. Defaults to `https://zpod.cc`. `ZPOD_API_URL` is accepted as an alias. |

## Tools

| Tool | What it does |
| --- | --- |
| `whoami` | Says which account the token acts for, the studios and show count it reaches, and its scopes. Call it first. |
| `list_shows` | Lists the shows the token can see, with their canonical feed URLs. |
| `get_show` | Gets one show, its feed URL, and its Value 4 Value block. |
| `create_show` | Creates a show in one of the account's studios. Needs the `shows:write` scope. |
| `update_show` | Changes a show's title, description, author, language, category, time zone, Value 4 Value block, and similar settings. Needs the `shows:write` scope. |
| `set_show_cover` | Sets a show's cover from a public PNG or JPEG URL. Needs the `shows:write` scope. |
| `get_custom_domain` | Reads a show's custom domain, its status, and the DNS record to add. |
| `set_custom_domain` | Adds or changes a show's custom domain. Needs the `domains:write` scope and a token from the studio owner, because each domain is billed to the studio's card. |
| `check_custom_domain` | Re-checks DNS for the saved domain and attaches it once it points at zPod. Needs the `domains:write` scope. |
| `list_tiers` | Lists a show's Supporter tiers with prices and Supporter counts, plus its Support settings. Needs the `tiers:read` scope. |
| `get_tier` | Gets one Supporter tier with its prices. Needs the `tiers:read` scope. |
| `create_tier` | Creates a Supporter tier with a monthly price, a yearly price, or both, in USD. Needs the studio owner's token and the `tiers:write` scope. |
| `update_tier` | Changes a tier's name, description, benefits, visibility, free trial, or welcome message or page. Needs the studio owner's token and the `tiers:write` scope. |
| `change_tier_price` | Sets a tier's price for one interval, following the studio's price-change policy for current Supporters. Needs the studio owner's token and the `tiers:write` scope. |
| `archive_tier` | Takes a tier off sale; its Supporters keep their subscriptions. Needs the studio owner's token and the `tiers:write` scope. |
| `unarchive_tier` | Puts an archived tier back on sale. Needs the studio owner's token and the `tiers:write` scope. |
| `delete_tier` | Deletes a tier no one ever bought. Needs the studio owner's token and the `tiers:write` scope. |
| `reorder_tiers` | Puts a show's tiers in a new order. Needs the studio owner's token and the `tiers:write` scope. |
| `update_support_settings` | Sets which intervals the Support page offers, the one shown first, and the studio's price-change policy. Needs the studio owner's token and the `tiers:write` scope. |
| `list_directory_links` | Lists a show's saved and derived directory listing links. |
| `parse_directory_link` | Parses a pasted directory link without saving it. |
| `find_directory_listings` | Looks a show up on Apple Podcasts and Podcast Index and proposes ids. |
| `confirm_directory_listing` | Saves a proposal from `find_directory_listings`. |
| `set_directory_link` | Saves a directory link for a show. |
| `list_episodes` | Lists a show's episodes, optionally by status and by whether they have audio. Pages with `limit` and `offset`. |
| `get_episode` | Gets episode metadata, enclosure, artwork, chapters, and transcript URLs. |
| `get_transcript` | Returns an episode's transcript as text, with times and real speaker names, in pages of whole paragraphs. Needs the `episodes:read` scope. |
| `get_chapters` | Returns an episode's chapters JSON, to edit and save with `set_chapters`. Needs the `episodes:read` scope. |
| `create_episode` | Creates a draft episode. It never publishes. |
| `update_episode` | Updates an episode's details. A published episode also needs the `publish` scope; its date and GUID never change. |
| `get_upload_url` | Returns a presigned URL for uploading episode audio. On a published episode it starts a Replace Audio and also needs the `publish` scope. |
| `commit_media` | Attaches an uploaded audio file to the episode. On a published episode it replaces the audio in place (`publish` scope): the episode, GUID, and publish date stay. |
| `get_artwork_upload_url` | Returns a presigned URL for episode artwork. |
| `commit_artwork` | Attaches uploaded artwork. |
| `set_chapters` | Replaces the episode's Podcasting 2.0 chapters. |
| `set_transcript_generation` | Turns speech-to-text transcript generation on or off for one episode, when the show's setting is a Per Episode one. Needs the `episodes:write` scope. |
| `get_transcript_upload_url` | Returns a presigned URL for a WebVTT or plain-text transcript. |
| `commit_transcript` | Attaches an uploaded transcript. |
| `validate_episode` | Runs the publish checklist with no side effects. |
| `publish_episode` | Publishes now, or schedules when `published_at` is set. Needs the `publish` scope. |
| `unpublish_episode` | Returns an episode to draft. Files stay. Needs the `publish` scope. |
| `list_archive_candidates` | Lists imported drafts with no usable audio, with the reason for each, for a backlog imported from a show that kept audio only for a recent window. |
| `publish_as_archive` | Publishes those drafts as archive episodes: original date kept, listed on the show's website, left out of RSS, no podcast app notifications. Needs the `publish` scope. |
| `delete_episode` | Deletes an episode in two steps, as in Studio: the first emails the show owner a link that works after two hours. Needs the show owner's token, the `episodes:write` scope, and `confirm: true`. |
| `get_show_stats` | Returns a show's downloads, unique listeners, podcast apps, devices, and countries for a range of days. Needs the `stats:read` scope. |
| `get_episode_stats` | Returns the same for one episode, plus how its launch compares with the show's usual. Needs the `stats:read` scope. |
| `get_episode_launches` | Compares each new episode's first 1, 7, and 30 days with the show's usual figure. Needs the `stats:read` scope. |
| `preview_import` | Reads another host's public RSS feed and says what an import would do, without importing. Needs the `import:write` scope. |
| `start_import` | Imports a podcast from its public RSS feed into a new or existing show, keeping its GUIDs. Needs the `import:write` scope. |
| `list_imports` | Lists the imports the token can see, newest first. Needs the `import:write` scope. |
| `get_import` | Gets one import's progress and its failed items. Needs the `import:write` scope. |
| `cancel_import` | Cancels an import; items already copied stay. Needs the `import:write` scope. |
| `retry_import` | Queues an import's failed items again. Needs the `import:write` scope. |
| `resume_import` | Resumes a stalled import. Needs the `import:write` scope. |

There is no tool that deletes a show or removes a custom domain. `delete_episode` takes the same two steps and the same wait as Studio.

### Drafting From a Transcript

Ask your assistant to read an episode with `get_transcript` and draft show notes, a title, chapters, or a soundbite, then save what you approve with `update_episode` or `set_chapters`. The recipes at [zpod.cc/docs/api](https://zpod.cc/docs/api#recipes) list the calls for each. Nothing is published unless you ask for it.

### Uploading Files

Audio, artwork, and transcripts never pass through the model. Ask for an upload URL, upload the file to it yourself (for example with `curl -X PUT --upload-file`), then call the matching `commit_` tool with the returned ticket.

## Use It as a Library

The package also exports the client and the request handler.

```ts
import { ZpodApiClient, callMcpTool } from "@zpod/mcp";

const client = new ZpodApiClient({ token: process.env.ZPOD_API_TOKEN!, baseUrl: "https://zpod.cc" });
const result = await callMcpTool("list_shows", {}, client);
```

## Development

```sh
npm ci
npm run typecheck
npm test
npm run build
```

`npm start` runs the built server from `dist/`.

## Versioning and Releases

Versions follow `a.b.c`: `a` for a major release or rewrite, `b` for a feature release, and `c` for a fix. Pushing a `v<version>` tag, or creating a GitHub release with a new `v<version>` tag, publishes that version to npm through npm trusted publishing, with provenance. See [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
