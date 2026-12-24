# Changelog

## 1.42.0

Replace the audio of a published episode, as Studio's Replace Audio does. Release it only once zPod 1.205.0 is live; until then zPod answers 409 `episode_not_draft` on a published episode, as before.

- `get_upload_url` and `commit_media` work on published and unlisted episodes. Commit replaces the audio in place: the episode, its GUID, publish date, status, title, and notes stay, and the feed shows the new file on its next fetch. Both calls then also need the `publish` scope.
- `commit_media` clears a soundbite past the end of the new audio and says so (`soundbiteCleared`). Committing the same ticket again changes nothing, so a commit that timed out can be retried.
- `update_episode` no longer says the audio never changes; it points to `get_upload_url` and `commit_media`.

## 1.41.0

The package now has the same tools as the hosted server at `https://zpod.cc/mcp`. Until now it lacked 23 of them. Release it only once zPod serves `GET /api/v1/episodes/{id}/transcript` and `GET /api/v1/shows/{id}/launches`; every other tool here already works against zPod today.

- **Transcripts.** `get_transcript` returns an episode's transcript as text to draft show notes, a title, chapters, or a soundbite from. The default `timed` format gives paragraphs that each start with a time such as `[12:40]`, with real speaker names kept and generated labels such as `Speaker 2` left out; `text` gives the plain transcript. Long transcripts come in pages: call again with `offset` set to `nextOffset` until it is null. The reply is two text items, the paging facts as JSON and then the transcript itself. `get_chapters` returns the episode's chapters JSON, to edit and save whole with `set_chapters`. Both need the `episodes:read` scope.
- **Statistics.** `get_show_stats` and `get_episode_stats` return downloads, unique listeners, podcast apps, devices, and countries for a range of days. `get_episode_launches` compares each new episode's first 1, 7, and 30 days with the show's usual figure, and `get_episode_stats` includes the same `launch` for one episode. They need the `stats:read` scope.
- **Supporter tiers.** `list_tiers`, `get_tier`, `create_tier`, `update_tier`, `change_tier_price`, `archive_tier`, `unarchive_tier`, `delete_tier`, `reorder_tiers`, and `update_support_settings`. Reading needs `tiers:read`; changes need the studio owner's token and `tiers:write`. `create_tier` takes `idempotency_key`, so a retry returns the same tier.
- **Imports.** `preview_import`, `start_import`, `list_imports`, `get_import`, `cancel_import`, `retry_import`, and `resume_import` import a podcast from its public RSS feed, as Studio does. They need the `import:write` scope.
- **Deleting an episode.** `delete_episode` needs the show owner's token, the `episodes:write` scope, and `confirm: true` on every call. As in Studio, the first call emails the owner a link that works after two hours, and a second call with its `confirm_token` deletes. The episode's GUID is never given to another episode. There is still no tool that deletes a show or removes a custom domain.
- `create_episode` and `update_episode` take `soundbites`. `get_show` and `update_show` read and set a show's Value 4 Value block. `update_episode` can now change a published episode's details with the `publish` scope; its date, GUID, and audio never change.
- Descriptions now say that `get_upload_url` takes MP3, or AAC in M4A or MP4, and that `publish_episode` is safe to retry.

## 1.40.2

- `set_custom_domain` describes who may use it: only the studio owner's token can save a domain, because each domain is billed to the studio's card. zPod answers 403 `owner_required` for an admin. The tool's behavior is unchanged.

## 1.40.1

- `get_upload_url`, `get_artwork_upload_url` and `get_transcript_upload_url` now require `byte_size`, the file's exact size in bytes. zPod 1.130.0 and later sign that size into the upload URL, so the PUT must send a file of exactly that size, and a presign without it answers 400 `byte_size_required`.

## 1.40.0

Transcript generation settings, which need zPod 1.106.0 or later.

- `create_show` and `update_show` take `transcript_generation`: `disabled`, `disabled_per_episode` (zPod's default), `enabled`, or `enabled_per_episode`. It decides whether zPod writes a transcript from each episode's audio.
- `create_episode` and `update_episode` take `transcript_generation` (`enabled`, `disabled`, or `show`) to override the show on a Per Episode show.
- New `set_transcript_generation` tool turns generation on or off for one episode on any status, and queues a transcript when the episode already has audio. It needs the `episodes:write` scope.

## 1.39.1

- Release workflow only: `npm publish` now logs verbosely, so a failed trusted-publishing token exchange shows its reason. The 1.38.0 and 1.39.0 releases did not reach npm; this release carries their changes. The package itself is unchanged.

## 1.39.0

- The hosted server at `https://zpod.cc/mcp` now supports OAuth sign-in (zPod 1.100.0 or later), so apps that connect only through OAuth, such as the Claude and ChatGPT apps, can add it as a connector. The README's Hosted Server section explains both ways to connect. The tools are unchanged.

## 1.38.0

Tools for shows and custom domains, which need zPod 1.99.0 or later.

- `create_show` creates a show in one of the account's studios. `update_show` changes its settings. `set_show_cover` sets the cover from a public PNG or JPEG URL. These need the `shows:write` scope.
- `get_custom_domain` reads a show's custom domain and the DNS record to add. `set_custom_domain` adds or changes the domain, and `check_custom_domain` runs Check Hostname. Setting and checking need the `domains:write` scope.
- There is no tool to delete a show or remove a custom domain. Both stay in Studio.

## 1.37.0

Tools for archive episodes, which need zPod 1.98.0 or later.

- `list_episodes` takes `has_audio` and `offset`.
- `list_archive_candidates` lists imported drafts with no usable audio and why.
- `publish_as_archive` publishes the eligible ones as archive episodes, by id or all at once.

## 1.36.0

- New `whoami` tool. It calls `GET /api/v1/me` and returns the account the token acts for, the studios and show count it reaches, and its scopes, with a plain-words hint when the token reaches no shows. Needs zPod 1.97.0 or later.

## 1.35.0

First release from this repository.

- Published as a compiled package with type declarations. It no longer needs a TypeScript loader at runtime and has no runtime dependencies.
- The stdio transport now speaks newline-delimited JSON, as the MCP specification requires. Content-Length framing still works, and each reply uses the framing of its request.
- Content-Length frames are measured in bytes, so non-ASCII text no longer breaks framing.
- `serverInfo.version` now reports the package version.
