import {
  createBody,
  episodeIdOf,
  mediaBody,
  showIdOf,
  ZpodApiClient,
  type ZpodApiResult,
} from "./client.js";

export type McpTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

const idSchema = (name: string, description: string) => ({
  type: "object",
  required: [name],
  additionalProperties: false,
  properties: { [name]: { type: "string", description } },
});

/**
 * Supporter tier fields shared by create_tier and update_tier. The limits match zPod's API, which
 * refuses anything outside them.
 */
export const TIER_FIELDS = {
  description: { type: "string", maxLength: 500 },
  benefits: { type: "array", items: { type: "string", maxLength: 80 }, maxItems: 15 },
  visibility: { type: "string", enum: ["public", "hidden"], description: "hidden: not listed on the Support page; opens only by the tier link." },
  unlocks_feed: {
    type: "boolean",
    description: "Supporters get the Supporter Feed. Needs Personal Feeds on the show. Once anyone buys the tier it can be turned off (existing Supporters keep their feed until they cancel) but not turned on.",
  },
  trial_days: { type: "integer", minimum: 0, maximum: 30 },
  welcome_message: { type: "string", maxLength: 500, description: "Shown on the thank-you page after Checkout. Anyone with that link can read it." },
  welcome_page: { type: "string", description: "A path on the show's site, such as /p/welcome, to send new Supporters to after Checkout." },
} as const;

const tierIdSchema = () => ({
  type: "object",
  required: ["show_id", "tier_id"],
  additionalProperties: false,
  properties: { show_id: { type: "string" }, tier_id: { type: "string" } },
});

/** Show-level Value 4 Value (podcast:value). Episode-level value is not supported. */
const VALUE_SCHEMA = {
  type: ["object", "null"],
  description:
    "Value 4 Value block for the show feed (podcast:value). Replaces the whole block. null, or no recipients, removes it from the feed.",
  additionalProperties: false,
  properties: {
    type: { type: "string", description: "Default lightning." },
    method: { type: "string", description: "Default keysend." },
    suggested: { type: "string", description: "Optional decimal, such as 0.00000005000 (BTC for Lightning)." },
    recipients: {
      type: "array",
      maxItems: 24,
      items: {
        type: "object",
        required: ["name", "type", "address", "split"],
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          type: { type: "string", enum: ["node", "lnaddress"] },
          address: { type: "string", description: "66-character node public key, or name@example.com for lnaddress." },
          split: { type: "integer", minimum: 1, description: "Shares, a whole number of 1 or more." },
          custom_key: { type: "string" },
          custom_value: { type: "string" },
          fee: { type: "boolean" },
        },
      },
    },
  },
};

/** MCP snake_case value block to the API's camelCase body. */
function valueBody(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value ?? null;
  const v = value as Record<string, unknown>;
  const recipients = Array.isArray(v.recipients)
    ? v.recipients.map((r) => {
        if (!r || typeof r !== "object") return r;
        const { custom_key, custom_value, ...rest } = r as Record<string, unknown>;
        return {
          ...rest,
          ...(custom_key !== undefined ? { customKey: custom_key } : {}),
          ...(custom_value !== undefined ? { customValue: custom_value } : {}),
        };
      })
    : v.recipients;
  return { ...v, recipients };
}

/** Podcasting 2.0 podcast:soundbite rows. The episode holds one today; [] clears it. */
const SOUNDBITES_SCHEMA = {
  type: "array",
  maxItems: 1,
  description:
    "Podcasting 2.0 soundbite: a short clip apps can play as a preview. startTime and duration in seconds (duration above zero; 15 to 120 is typical); it must fit inside the episode. [] clears it.",
  items: {
    type: "object",
    required: ["startTime", "duration"],
    additionalProperties: false,
    properties: {
      startTime: { type: "number", minimum: 0 },
      duration: { type: "number", exclusiveMinimum: 0 },
      title: { type: "string" },
    },
  },
};

export const MCP_TOOLS: McpTool[] = [
  {
    name: "whoami",
    description:
      "Which zPod account this API token acts for, the studios and show count it reaches, and its scopes. Call this first. A hint says why the token reaches no shows.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
  },
  {
    name: "list_shows",
    description: "List shows visible to this API token. Returns ids and canonical rss.podfora.com feed URLs. Never include audio bytes.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
  },
  {
    name: "get_show",
    description: "Get one show plus its canonical feed URL and its Value 4 Value block (value, null when the feed has none).",
    inputSchema: idSchema("show_id", "Show id"),
  },
  {
    name: "create_show",
    description:
      "Create a show in one of the account's studios. Plan show limits apply, as in Studio. studio_id is required when the account belongs to more than one studio (see whoami). Requires token shows:write scope and a token with no show filter.",
    inputSchema: {
      type: "object",
      required: ["title"],
      additionalProperties: false,
      properties: {
        title: { type: "string" },
        studio_id: { type: "string" },
        description: { type: "string" },
        author: { type: "string" },
        language: { type: "string", description: "Language code, such as en or en-US." },
        time_zone: { type: "string", description: "City time zone, such as America/Chicago." },
        feed_mode: { type: "string", enum: ["public", "unlisted", "paid"] },
        category: { type: "string", description: "Apple Podcasts category." },
        subcategory: { type: "string" },
        owner_email: { type: "string" },
        copyright: { type: "string" },
        transcript_generation: {
          type: "string",
          enum: ["disabled", "disabled_per_episode", "enabled", "enabled_per_episode"],
          description:
            "Speech-to-text for new audio. disabled: never. disabled_per_episode (default): off unless an episode turns it on. enabled: every episode. enabled_per_episode: on unless an episode turns it off.",
        },
      },
    },
  },
  {
    name: "update_show",
    description:
      "Change show settings. Only the fields you pass change. owner_email needs an owner or admin role on the show. Shows cannot be deleted through the API. Requires token shows:write scope.",
    inputSchema: {
      type: "object",
      required: ["show_id"],
      additionalProperties: false,
      properties: {
        show_id: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        author: { type: "string" },
        language: { type: "string" },
        explicit: { type: "boolean" },
        copyright: { type: "string" },
        time_zone: { type: "string" },
        download_filename_strategy: { type: "string" },
        transcript_generation: {
          type: "string",
          enum: ["disabled", "disabled_per_episode", "enabled", "enabled_per_episode"],
          description:
            "Speech-to-text for new audio. disabled: never. disabled_per_episode (default): off unless an episode turns it on. enabled: every episode. enabled_per_episode: on unless an episode turns it off.",
        },
        owner_email: { type: "string" },
        category: { type: "string" },
        subcategory: { type: "string" },
        value: VALUE_SCHEMA,
      },
    },
  },
  {
    name: "set_show_cover",
    description:
      "Set a show's cover from a public PNG or JPEG URL (at least 1400x1400). WebP and AVIF are refused. Requires token shows:write scope.",
    inputSchema: {
      type: "object",
      required: ["show_id", "url"],
      additionalProperties: false,
      properties: { show_id: { type: "string" }, url: { type: "string" } },
    },
  },
  {
    name: "get_custom_domain",
    description: "A show's custom domain, its status, whether the studio has the Custom Hostname add-on, and the DNS record to add.",
    inputSchema: idSchema("show_id", "Show id"),
  },
  {
    name: "set_custom_domain",
    description:
      "Add or change a show's custom domain and try to attach it. The reply has the CNAME record to add and a plain-words diagnosis. Removing a domain is not possible through the API; it is done in Studio. Needs the Custom Hostname add-on, a token from the studio owner (each domain is billed to the studio's card; anyone else gets owner_required), and token domains:write scope.",
    inputSchema: {
      type: "object",
      required: ["show_id", "hostname"],
      additionalProperties: false,
      properties: { show_id: { type: "string" }, hostname: { type: "string" } },
    },
  },
  {
    name: "check_custom_domain",
    description: "Check Hostname: re-check DNS for the saved custom domain and attach it once it points at zPod. Requires token domains:write scope.",
    inputSchema: idSchema("show_id", "Show id"),
  },
  {
    name: "list_tiers",
    description:
      "A show's Supporter tiers in order, with prices, status, visibility, tier link and active Supporter count, plus the show's Support intervals, the studio's price-change policy and any price moves in progress. Never includes a Supporter's email. Requires token tiers:read scope.",
    inputSchema: idSchema("show_id", "Show id"),
  },
  {
    name: "get_tier",
    description: "One Supporter tier with its prices. Requires token tiers:read scope.",
    inputSchema: tierIdSchema(),
  },
  {
    name: "create_tier",
    description:
      "Create a Supporter tier with a monthly price, a yearly price, or both, in USD. Needs the studio owner's token and tiers:write scope. Pass idempotency_key so a retry returns the same tier instead of making a second one.",
    inputSchema: {
      type: "object",
      required: ["show_id", "name"],
      additionalProperties: false,
      properties: {
        show_id: { type: "string" },
        name: { type: "string", maxLength: 80 },
        monthly_amount: { type: "number", description: "USD per month, for example 5 or 4.99." },
        yearly_amount: { type: "number", description: "USD per year." },
        ...TIER_FIELDS,
        idempotency_key: { type: "string" },
      },
    },
  },
  {
    name: "update_tier",
    description:
      "Change a tier's name, description, benefits, visibility, free trial, welcome message or welcome page. Only the fields passed change; prices change with change_tier_price. Needs the studio owner's token and tiers:write scope.",
    inputSchema: {
      type: "object",
      required: ["show_id", "tier_id"],
      additionalProperties: false,
      properties: { show_id: { type: "string" }, tier_id: { type: "string" }, name: { type: "string", maxLength: 80 }, ...TIER_FIELDS },
    },
  },
  {
    name: "change_tier_price",
    description:
      "Set a tier's price for one interval. The studio's price-change policy applies: keep leaves current Supporters on their price; move_at_renewal moves them at their next renewal, and the reply counts how many were queued and skipped. Needs the studio owner's token and tiers:write scope.",
    inputSchema: {
      type: "object",
      required: ["show_id", "tier_id", "interval", "amount"],
      additionalProperties: false,
      properties: {
        show_id: { type: "string" },
        tier_id: { type: "string" },
        interval: { type: "string", enum: ["month", "year"] },
        amount: { type: "number", description: "USD, for example 7 or 69.99." },
        idempotency_key: { type: "string" },
      },
    },
  },
  {
    name: "archive_tier",
    description: "Take a tier off the Support page and Checkout. Its Supporters keep their Subscriptions. Needs the studio owner's token and tiers:write scope.",
    inputSchema: tierIdSchema(),
  },
  {
    name: "unarchive_tier",
    description: "Put an archived tier back on sale. Needs the studio owner's token and tiers:write scope.",
    inputSchema: tierIdSchema(),
  },
  {
    name: "delete_tier",
    description: "Delete a tier no one ever bought; a tier with Supporters can only be archived. Needs the studio owner's token and tiers:write scope.",
    inputSchema: tierIdSchema(),
  },
  {
    name: "reorder_tiers",
    description:
      "Put tiers in a new order: the tier_ids given come first, in that order, and any left out follow in their current order. Needs the studio owner's token and tiers:write scope.",
    inputSchema: {
      type: "object",
      required: ["show_id", "tier_ids"],
      additionalProperties: false,
      properties: { show_id: { type: "string" }, tier_ids: { type: "array", items: { type: "string" }, minItems: 1 } },
    },
  },
  {
    name: "update_support_settings",
    description:
      "Set which intervals the show's Support page offers (monthly, yearly or both), the one shown first, and the price-change policy. The policy applies to the whole studio, every show in it: keep leaves current Supporters on their price when a tier price changes; move_at_renewal moves them at their next renewal. Only the fields passed change; a default that is not offered is refused. Needs the studio owner's token and tiers:write scope.",
    inputSchema: {
      type: "object",
      required: ["show_id"],
      additionalProperties: false,
      properties: {
        show_id: { type: "string" },
        intervals: { type: "array", items: { type: "string", enum: ["month", "year"] }, minItems: 1, maxItems: 2, uniqueItems: true },
        default_interval: { type: "string", enum: ["month", "year"], description: "Must be one of the offered intervals." },
        price_change_policy: { type: "string", enum: ["keep", "move_at_renewal"], description: "Studio-wide: applies to every show in the studio." },
      },
    },
  },
  {
    name: "list_directory_links",
    description: "List stored and derived Listen Links for a show. Returns normalized https listing URLs. Does not change RSS.",
    inputSchema: idSchema("show_id", "Show id"),
  },
  {
    name: "parse_directory_link",
    description: "Parse a pasted directory listing link. Detects the directory and strips tracking. Does not save.",
    inputSchema: {
      type: "object",
      required: ["show_id", "input"],
      additionalProperties: false,
      properties: {
        show_id: { type: "string", description: "Show id" },
        input: { type: "string", description: "Pasted listing URL or Apple collection id" },
      },
    },
  },
  {
    name: "find_directory_listings",
    description: "Look up Apple Podcasts and Podcast Index by feed URL. Proposes ids only. Does not save.",
    inputSchema: idSchema("show_id", "Show id"),
  },
  {
    name: "confirm_directory_listing",
    description: "Save a Find My Listings proposal after confirm. Never invents an id.",
    inputSchema: {
      type: "object",
      required: ["show_id", "lookup_id", "directory"],
      additionalProperties: false,
      properties: {
        show_id: { type: "string" },
        lookup_id: { type: "string" },
        directory: { type: "string", enum: ["apple", "podcast_index"] },
      },
    },
  },
  {
    name: "set_directory_link",
    description: "Save a directory listing link for a show. Pasting a valid link marks that directory Listed.",
    inputSchema: {
      type: "object",
      required: ["show_id", "directory"],
      additionalProperties: false,
      properties: {
        show_id: { type: "string" },
        directory: { type: "string" },
        url: { type: "string" },
        input: { type: "string" },
        hidden: { type: "boolean" },
        status: { type: "string", enum: ["not_started", "submitted", "listed"] },
      },
    },
  },
  {
    name: "list_episodes",
    description:
      "List episodes for a show. Optional filters: status (draft, scheduled, published, unlisted) and has_audio. Pages with limit (max 200) and offset; the reply has total and nextOffset.",
    inputSchema: {
      type: "object",
      required: ["show_id"],
      additionalProperties: false,
      properties: {
        show_id: { type: "string" },
        status: { type: "string", enum: ["draft", "scheduled", "published", "unlisted"] },
        has_audio: { type: "boolean", description: "true: only episodes with playable media. false: only episodes without." },
        limit: { type: "integer" },
        offset: { type: "integer" },
      },
    },
  },
  {
    name: "get_episode",
    description: "Get episode metadata, enclosure URL, artwork, chapters, and transcript URLs. Do not fetch audio into context.",
    inputSchema: idSchema("episode_id", "Episode id"),
  },
  {
    name: "get_transcript",
    description:
      "An episode's transcript as text, to draft show notes, a title, chapters, or a soundbite from what was said. format timed (default) gives paragraphs that each start with a [m:ss] or [h:mm:ss] time, from the WebVTT transcript, with real speaker names kept (generated labels such as Speaker 2 are left out); text gives the plain transcript. Falls back to the other file when the episode has only one. Long transcripts come in pages of whole paragraphs: call again with offset set to nextOffset until it is null. Save what you draft with update_episode (title, description, soundbites) or set_chapters; nothing here publishes. Requires token episodes:read scope.",
    inputSchema: {
      type: "object",
      required: ["episode_id"],
      additionalProperties: false,
      properties: {
        episode_id: { type: "string" },
        format: { type: "string", enum: ["timed", "text"], description: "timed (default): paragraphs with start times. text: the plain transcript." },
        offset: { type: "integer", minimum: 0, description: "Character position to start from: 0, or nextOffset from the previous page." },
        limit: { type: "integer", minimum: 1000, maximum: 200000, description: "Most characters in one page. Default 50000." },
      },
    },
  },
  {
    name: "get_chapters",
    description:
      "An episode's chapters as Podcasting 2.0 chapters JSON (chapters: startTime in seconds, title, optional url and img), or not_found when it has none. Edit them and save the whole list with set_chapters. Requires token episodes:read scope.",
    inputSchema: idSchema("episode_id", "Episode id"),
  },
  {
    name: "create_episode",
    description: "Create a draft episode. Never auto-publishes. Title required.",
    inputSchema: {
      type: "object",
      required: ["show_id", "title"],
      additionalProperties: false,
      properties: {
        show_id: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        allow_html: { type: "boolean" },
        season_number: { type: "integer" },
        episode_number: { type: "integer" },
        explicit: { type: "boolean" },
        episode_type: { type: "string" },
        published_at: { type: "string", description: "Stored as draft metadata only until publish/schedule." },
        transcript_generation: {
          type: "string",
          enum: ["enabled", "disabled", "show"],
          description:
            "Per-episode override. Only shows set to disabled_per_episode or enabled_per_episode take one; show clears it.",
        },
        soundbites: SOUNDBITES_SCHEMA,
      },
    },
  },
  {
    name: "update_episode",
    description:
      "Patch episode metadata; send only the fields to change. On a published or unlisted episode the token also needs the publish scope, published_at must stay as it is (409 published_date_locked), and the GUID never changes; a published episode's feed refreshes. To replace the audio, use get_upload_url and commit_media.",
    inputSchema: {
      type: "object",
      required: ["episode_id"],
      additionalProperties: false,
      properties: {
        episode_id: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        allow_html: { type: "boolean" },
        season_number: { type: "integer" },
        episode_number: { type: "integer" },
        explicit: { type: "boolean" },
        episode_type: { type: "string" },
        published_at: { type: "string" },
        transcript_generation: {
          type: "string",
          enum: ["enabled", "disabled", "show"],
          description:
            "Per-episode override. Only shows set to disabled_per_episode or enabled_per_episode take one; show clears it.",
        },
        soundbites: SOUNDBITES_SCHEMA,
      },
    },
  },
  {
    name: "get_upload_url",
    description:
      "Presign an audio PUT URL for a draft, scheduled, published, or unlisted episode; then PUT the file and call commit_media. On a published or unlisted episode this replaces its audio, and the token also needs the publish scope. The file must be MP3, or AAC in M4A or MP4; commit refuses anything else. PUT with the returned headers. Never pass base64 audio through this tool.",
    inputSchema: {
      type: "object",
      required: ["episode_id", "byte_size"],
      additionalProperties: false,
      properties: {
        episode_id: { type: "string" },
        filename: { type: "string" },
        content_type: { type: "string" },
        byte_size: { type: "integer", description: "Exact file size in bytes. Required: the upload URL accepts only a file of this size." },
      },
    },
  },
  {
    name: "commit_media",
    description:
      "Bind a completed audio upload ticket to its episode. The status never changes. On a published or unlisted episode this replaces the audio in place, like Studio's Replace Audio (publish scope needed): the same episode, GUID, publish date, title, and notes, and the feed shows the new file on its next fetch. A soundbite past the end of the new audio is cleared (soundbiteCleared). Committing the same ticket again changes nothing. Fires media.ready for webhooks, and episode.updated for a published episode.",
    inputSchema: {
      type: "object",
      required: ["episode_id", "ticket"],
      additionalProperties: false,
      properties: {
        episode_id: { type: "string" },
        ticket: { type: "string" },
        byte_size: { type: "integer" },
        duration_seconds: { type: "number" },
      },
    },
  },
  {
    name: "get_artwork_upload_url",
    description: "Presign episode artwork PUT (square PNG/JPEG 1400–3000). Do not send image bytes in the model context.",
    inputSchema: {
      type: "object",
      required: ["episode_id", "byte_size"],
      additionalProperties: false,
      properties: {
        episode_id: { type: "string" },
        filename: { type: "string" },
        content_type: { type: "string" },
        byte_size: { type: "integer", description: "Exact file size in bytes. Required: the upload URL accepts only a file of this size." },
      },
    },
  },
  {
    name: "commit_artwork",
    description: "Commit episode artwork after the presigned PUT.",
    inputSchema: {
      type: "object",
      required: ["episode_id", "ticket"],
      additionalProperties: false,
      properties: { episode_id: { type: "string" }, ticket: { type: "string" } },
    },
  },
  {
    name: "set_chapters",
    description: "Replace Podcasting 2.0 chapters JSON (startTime + title).",
    inputSchema: {
      type: "object",
      required: ["episode_id", "chapters"],
      additionalProperties: false,
      properties: {
        episode_id: { type: "string" },
        chapters: {
          type: "array",
          items: {
            type: "object",
            required: ["startTime", "title"],
            properties: {
              startTime: { type: "number" },
              title: { type: "string" },
              url: { type: "string" },
              img: { type: "string" },
            },
          },
        },
      },
    },
  },
  {
    name: "set_transcript_generation",
    description:
      "Turn speech-to-text transcript generation on or off for one episode, on any status. Only shows whose transcript_generation is disabled_per_episode or enabled_per_episode accept it (409 transcript_generation_locked otherwise). Turning it on queues a transcript when the episode already has audio and no transcript. Requires token episodes:write scope.",
    inputSchema: {
      type: "object",
      required: ["episode_id", "generation"],
      additionalProperties: false,
      properties: {
        episode_id: { type: "string" },
        generation: { type: "string", enum: ["enabled", "disabled", "show"], description: "show follows the show setting." },
      },
    },
  },
  {
    name: "get_transcript_upload_url",
    description: "Presign a WebVTT or plain-text transcript PUT. Do not send the transcript file through the model if it is large; use the URL.",
    inputSchema: {
      type: "object",
      required: ["episode_id", "byte_size"],
      additionalProperties: false,
      properties: {
        episode_id: { type: "string" },
        filename: { type: "string" },
        content_type: { type: "string" },
        byte_size: { type: "integer", description: "Exact file size in bytes. Required: the upload URL accepts only a file of this size." },
      },
    },
  },
  {
    name: "commit_transcript",
    description: "Commit a transcript sidecar after the presigned PUT.",
    inputSchema: {
      type: "object",
      required: ["episode_id", "ticket"],
      additionalProperties: false,
      properties: { episode_id: { type: "string" }, ticket: { type: "string" } },
    },
  },
  {
    name: "validate_episode",
    description: "Publish checklist with no side effects. Same items as Studio.",
    inputSchema: idSchema("episode_id", "Episode id"),
  },
  {
    name: "publish_episode",
    description:
      "Publish now, or schedule when published_at is set. Safe to retry after a timeout: an episode that is already published comes back unchanged with alreadyPublished: true. Requires token publish scope; otherwise returns insufficient_scope.",
    inputSchema: {
      type: "object",
      required: ["episode_id"],
      additionalProperties: false,
      properties: {
        episode_id: { type: "string" },
        published_at: {
          type: "string",
          description: "If set, POST /schedule in the show timezone. ISO, naive local, or dd MMM YYYY HH:mm.",
        },
      },
    },
  },
  {
    name: "unpublish_episode",
    description: "Soft-hide to draft. Files stay. Requires token publish scope.",
    inputSchema: idSchema("episode_id", "Episode id"),
  },
  {
    name: "list_archive_candidates",
    description:
      "For a backlog imported from a show that kept audio only for a recent window: imported drafts with no usable audio, each with a reason. eligible (no enclosure in the source, or the audio returned 404/410) can be published as archive episodes; attention (other copy failures) should be retried from the import instead.",
    inputSchema: idSchema("show_id", "Show id"),
  },
  {
    name: "publish_as_archive",
    description:
      "Publish imported drafts whose source audio is gone as archive episodes: keeps GUID and original date, clears the dead audio reference, lists them on the show's website, keeps them out of RSS, and notifies no podcast apps. Pass episode_ids (up to 5,000) or all: true. Ineligible ids come back in skipped with a reason. Requires token publish scope.",
    inputSchema: {
      type: "object",
      required: ["show_id"],
      additionalProperties: false,
      properties: {
        show_id: { type: "string" },
        episode_ids: { type: "array", items: { type: "string" }, maxItems: 5000 },
        all: { type: "boolean", description: "Every eligible draft in the show." },
      },
    },
  },
  {
    name: "delete_episode",
    description:
      "Delete an episode. Needs the show owner's token, token episodes:write scope, and confirm: true on every call. It takes two calls with a wait between, as in Studio: the first (confirm_name: the episode's exact title or slug; confirm_phrase: Delete for a published episode) emails the owner a one-time link that becomes active in 2 hours; after that, call again with confirm_token from the link and the same confirm_name and confirm_phrase. A never-published import draft deletes in one call with step: import_draft. An episode Supporters have had in their feeds is refused unless confirm_supporter_history is true. Audio and files are removed, its public pages answer 410, and its GUID is never given to another episode.",
    inputSchema: {
      type: "object",
      required: ["episode_id", "confirm"],
      additionalProperties: false,
      properties: {
        episode_id: { type: "string" },
        confirm: { type: "boolean", const: true, description: "Must be true. A delete cannot be undone." },
        confirm_name: { type: "string", description: "The episode's exact title or slug." },
        confirm_phrase: { type: "string", description: "Delete (for a published episode)." },
        confirm_token: { type: "string", description: "The token from the emailed link, for the second call." },
        step: { type: "string", enum: ["challenge", "confirm", "import_draft"], description: "Default challenge, or confirm when confirm_token is sent." },
        confirm_supporter_history: { type: "boolean", description: "Delete even though Supporters have had this episode in their feeds." },
      },
    },
  },
  {
    name: "get_show_stats",
    description:
      "A show's download statistics for a range of UTC days: total downloads, a daily series (downloads and unique listeners, one listener per episode per day), downloads per episode, podcast apps, device classes (phone, tablet, desktop, smart_speaker, watch, car, web, unknown) and countries, and reach (listener-days over the last 30 days: each listener counts once for each UTC day they listened; null until zPod has one). Default range is the last 30 days; at most 366. Requires token stats:read scope.",
    inputSchema: {
      type: "object",
      required: ["show_id"],
      additionalProperties: false,
      properties: {
        show_id: { type: "string" },
        from: { type: "string", description: "First UTC day, YYYY-MM-DD." },
        to: { type: "string", description: "Last UTC day, YYYY-MM-DD. Default today." },
        days: { type: "integer", minimum: 1, maximum: 366, description: "Instead of from: this many days ending at to." },
      },
    },
  },
  {
    name: "get_episode_stats",
    description:
      "One episode's download statistics for a range of UTC days: total downloads, a daily series, podcast apps, device classes and countries, plus launch: its first 1, 7, and 30 days beside the show's usual figure (as in get_episode_launches). Default range is the last 30 days. Requires token stats:read scope.",
    inputSchema: {
      type: "object",
      required: ["episode_id"],
      additionalProperties: false,
      properties: {
        episode_id: { type: "string" },
        from: { type: "string", description: "First UTC day, YYYY-MM-DD." },
        to: { type: "string", description: "Last UTC day, YYYY-MM-DD. Default today." },
        days: { type: "integer", minimum: 1, maximum: 366 },
      },
    },
  },
  {
    name: "get_episode_launches",
    description:
      "How a show's newest released episodes did in their first 1, 7, and 30 days beside the show's usual figure, newest first. Days are UTC days; day 1 is the release day. usual: for each window, the median of the show's 10 most recent episodes of the same audience (public or supporter) whose window has ended (null with fewer than 3). Each episode's windows give downloads so far, complete, and compared: the days compared (the whole window, or the days ended so far), its downloads, the usual figure for the same days, and changePercent. excluded says why an episode has no comparison (trailer, no_audio, before_counting, not_released). Requires token stats:read scope.",
    inputSchema: {
      type: "object",
      required: ["show_id"],
      additionalProperties: false,
      properties: {
        show_id: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "Episodes to return, newest first. Default 20." },
      },
    },
  },
  {
    name: "preview_import",
    description:
      "Read another host's public podcast RSS feed and say what an import would do, without importing: the show it would go into (new or existing), item count, archive completeness, storage estimate, items whose GUID is already in another show, and warnings. Requires token import:write scope.",
    inputSchema: {
      type: "object",
      required: ["source_url"],
      additionalProperties: false,
      properties: {
        source_url: { type: "string", description: "The source feed URL." },
        show_id: { type: "string", description: "Import into this existing show. Required for a token with a show filter." },
        studio_id: { type: "string", description: "Required when the account belongs to more than one studio and show_id is not given." },
        full_backlog: { type: "boolean", description: "Follow the feed's paging links for older items." },
      },
    },
  },
  {
    name: "start_import",
    description:
      "Import a podcast from its public RSS feed, as Studio's Start Import does: a new show (plan show limits apply) or an existing one, GUIDs kept from the source, audio copied in the background. A podcast:locked feed needs confirm_locked; an incomplete archive needs confirm_incomplete. Poll get_import for progress. Pass idempotency_key so a retry does not start twice. Requires token import:write scope.",
    inputSchema: {
      type: "object",
      required: ["source_url"],
      additionalProperties: false,
      properties: {
        source_url: { type: "string" },
        show_id: { type: "string" },
        studio_id: { type: "string" },
        full_backlog: { type: "boolean" },
        confirm_locked: { type: "boolean", description: "You own this podcast:locked feed." },
        confirm_incomplete: { type: "boolean", description: "Import even though the archive looks incomplete (when the preview says it can be overridden)." },
        skip_same_guid: { type: "boolean", description: "Default true: skip items whose GUID is already in another show of the studio." },
        enrich_thin_notes: { type: "boolean", description: "Default false: load the item's web page when its show notes are thin (one page load per item on the source site)." },
        archive_no_audio: { type: "boolean", description: "Default true: keep items without usable audio as archive drafts." },
        notify_directories: { type: "boolean", description: "Default true. false finishes without pinging podcast directories (a staging import)." },
        idempotency_key: { type: "string" },
      },
    },
  },
  {
    name: "list_imports",
    description: "Imports this token can see, newest first, with status and counts. Requires token import:write scope.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: { studio_id: { type: "string", description: "Only this studio's imports." } },
    },
  },
  {
    name: "get_import",
    description: "One import's status and counts, items by status, and up to 100 failed items with their errors. Requires token import:write scope.",
    inputSchema: idSchema("import_id", "Import id"),
  },
  {
    name: "cancel_import",
    description: "Cancel an import. Items already copied stay. Needs a show role that can edit the show and token import:write scope.",
    inputSchema: idSchema("import_id", "Import id"),
  },
  {
    name: "retry_import",
    description: "Queue an import's failed items again. Needs a show role that can edit the show and token import:write scope.",
    inputSchema: idSchema("import_id", "Import id"),
  },
  {
    name: "resume_import",
    description: "Resume a stalled or stuck import: lost copies and unfinished preparation are sent again. Needs a show role that can edit the show and token import:write scope.",
    inputSchema: idSchema("import_id", "Import id"),
  },
];

export function mcpToolResult(result: ZpodApiResult) {
  const text = JSON.stringify(result.body, null, 2);
  const isError = !result.ok;
  return {
    content: [{ type: "text" as const, text: isError ? formatApiError(result) : text }],
    isError,
  };
}

/**
 * get_transcript: the paging facts as JSON, then the transcript itself as plain text, so the model
 * reads the words rather than an escaped JSON string.
 */
function transcriptToolResult(result: ZpodApiResult) {
  const body = result.body as { text?: unknown } | null;
  if (!result.ok || !body || typeof body !== "object" || typeof body.text !== "string") return mcpToolResult(result);
  const { text, ...facts } = body as Record<string, unknown> & { text: string };
  return {
    content: [
      { type: "text" as const, text: JSON.stringify(facts, null, 2) },
      { type: "text" as const, text },
    ],
    isError: false,
  };
}

function formatApiError(result: ZpodApiResult) {
  const body = result.body as { error?: string; message?: string } | null;
  const code = body && typeof body === "object" ? body.error : undefined;
  const message = body && typeof body === "object" ? body.message : undefined;
  if (code === "insufficient_scope") {
    return `insufficient_scope (${result.status}): ${message || "This token is missing a required scope."}`;
  }
  return JSON.stringify(result.body, null, 2);
}

/** MCP snake_case show fields to the API's camelCase body. Only fields that were passed are sent. */
function showBody(args: Record<string, unknown>) {
  const map: Record<string, string> = {
    title: "title",
    studio_id: "studioId",
    description: "description",
    author: "author",
    language: "language",
    explicit: "explicit",
    copyright: "copyright",
    time_zone: "timeZone",
    feed_mode: "feedMode",
    download_filename_strategy: "downloadFilenameStrategy",
    transcript_generation: "transcriptGeneration",
    owner_email: "ownerEmail",
    category: "category",
    subcategory: "subcategory",
  };
  const body: Record<string, unknown> = {};
  for (const [from, to] of Object.entries(map)) if (args[from] !== undefined) body[to] = args[from];
  if (args.value !== undefined) body.value = valueBody(args.value);
  return body;
}

/** MCP snake_case tier fields to the API body. Only fields that were passed are sent. */
function mcpTierBody(args: Record<string, unknown>) {
  const map: Record<string, string> = {
    name: "name",
    description: "description",
    benefits: "benefits",
    visibility: "visibility",
    unlocks_feed: "unlocksFeed",
    trial_days: "trialDays",
    welcome_message: "welcomeMessage",
    welcome_page: "welcomePath",
    monthly_amount: "monthlyAmount",
    yearly_amount: "yearlyAmount",
  };
  const body: Record<string, unknown> = {};
  for (const [from, to] of Object.entries(map)) if (args[from] !== undefined) body[to] = args[from];
  return body;
}

type McpTierIds = { show: string; tier: string } | { missing: string };

/** show_id and tier_id, URL-encoded, or the first one missing. */
function mcpTierIds(args: Record<string, unknown>): McpTierIds {
  const showId = showIdOf(args);
  if (!showId) return { missing: "show_id" };
  const tierId = typeof args.tier_id === "string" ? args.tier_id.trim() : "";
  if (!tierId) return { missing: "tier_id" };
  return { show: encodeURIComponent(showId), tier: encodeURIComponent(tierId) };
}

function mcpIdempotencyKey(args: Record<string, unknown>): string | undefined {
  return typeof args.idempotency_key === "string" && args.idempotency_key.trim() ? args.idempotency_key.trim() : undefined;
}

/** from, to and days for the stats tools, as query strings. */
function statsQuery(args: Record<string, unknown>) {
  const str = (v: unknown) => (v == null || v === "" ? undefined : String(v));
  return { from: str(args.from), to: str(args.to), days: str(args.days) };
}

/** MCP snake_case import fields to the API body. Only fields that were passed are sent. */
function importBody(args: Record<string, unknown>) {
  const map: Record<string, string> = {
    source_url: "sourceUrl",
    show_id: "showId",
    studio_id: "studioId",
    full_backlog: "fullBacklog",
    confirm_locked: "confirmLocked",
    confirm_incomplete: "confirmIncomplete",
    skip_same_guid: "skipSameGuid",
    enrich_thin_notes: "importEnrichLink",
    archive_no_audio: "archiveNoAudio",
    notify_directories: "fanout",
  };
  const body: Record<string, unknown> = {};
  for (const [from, to] of Object.entries(map)) if (args[from] !== undefined) body[to] = args[from];
  return body;
}

function missing(field: string) {
  return mcpToolResult({ ok: false, status: 400, body: { error: "invalid_arguments", message: `${field} is required.` } });
}

export async function callMcpTool(name: string, rawArgs: unknown, client: ZpodApiClient) {
  const args = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? (rawArgs as Record<string, unknown>) : {};
  switch (name) {
    case "whoami":
      return mcpToolResult(await client.request("GET", "/api/v1/me"));
    case "list_shows":
      return mcpToolResult(await client.request("GET", "/api/v1/shows"));
    case "get_show": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      return mcpToolResult(await client.request("GET", `/api/v1/shows/${encodeURIComponent(showId)}`));
    }
    case "create_show": {
      const title = typeof args.title === "string" ? args.title : "";
      if (!title) return missing("title");
      return mcpToolResult(await client.request("POST", "/api/v1/shows", { json: showBody(args) }));
    }
    case "update_show": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      return mcpToolResult(await client.request("PATCH", `/api/v1/shows/${encodeURIComponent(showId)}`, { json: showBody(args) }));
    }
    case "set_show_cover": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      const url = typeof args.url === "string" ? args.url : "";
      if (!url) return missing("url");
      return mcpToolResult(await client.request("POST", `/api/v1/shows/${encodeURIComponent(showId)}/artwork/url`, { json: { url } }));
    }
    case "get_custom_domain": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      return mcpToolResult(await client.request("GET", `/api/v1/shows/${encodeURIComponent(showId)}/custom-domain`));
    }
    case "set_custom_domain": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      const hostname = typeof args.hostname === "string" ? args.hostname.trim() : "";
      if (!hostname) return missing("hostname");
      return mcpToolResult(
        await client.request("PUT", `/api/v1/shows/${encodeURIComponent(showId)}/custom-domain`, { json: { hostname } }),
      );
    }
    case "check_custom_domain": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      return mcpToolResult(await client.request("POST", `/api/v1/shows/${encodeURIComponent(showId)}/custom-domain/check`));
    }
    case "list_tiers": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      return mcpToolResult(await client.request("GET", `/api/v1/shows/${encodeURIComponent(showId)}/tiers`));
    }
    case "get_tier": {
      const ids = mcpTierIds(args);
      if ("missing" in ids) return missing(ids.missing);
      return mcpToolResult(await client.request("GET", `/api/v1/shows/${ids.show}/tiers/${ids.tier}`));
    }
    case "create_tier": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      if (typeof args.name !== "string" || !args.name.trim()) return missing("name");
      return mcpToolResult(
        await client.request("POST", `/api/v1/shows/${encodeURIComponent(showId)}/tiers`, { json: mcpTierBody(args), idempotencyKey: mcpIdempotencyKey(args) }),
      );
    }
    case "update_tier": {
      const ids = mcpTierIds(args);
      if ("missing" in ids) return missing(ids.missing);
      return mcpToolResult(await client.request("PATCH", `/api/v1/shows/${ids.show}/tiers/${ids.tier}`, { json: mcpTierBody(args) }));
    }
    case "change_tier_price": {
      const ids = mcpTierIds(args);
      if ("missing" in ids) return missing(ids.missing);
      if (args.interval !== "month" && args.interval !== "year") return missing("interval (month or year)");
      if (args.amount === undefined || args.amount === null || args.amount === "") return missing("amount");
      return mcpToolResult(
        await client.request("POST", `/api/v1/shows/${ids.show}/tiers/${ids.tier}/price`, {
          json: { interval: args.interval, amount: String(args.amount) },
          idempotencyKey: mcpIdempotencyKey(args),
        }),
      );
    }
    case "archive_tier": {
      const ids = mcpTierIds(args);
      if ("missing" in ids) return missing(ids.missing);
      return mcpToolResult(await client.request("POST", `/api/v1/shows/${ids.show}/tiers/${ids.tier}/archive`));
    }
    case "unarchive_tier": {
      const ids = mcpTierIds(args);
      if ("missing" in ids) return missing(ids.missing);
      return mcpToolResult(await client.request("POST", `/api/v1/shows/${ids.show}/tiers/${ids.tier}/unarchive`));
    }
    case "delete_tier": {
      const ids = mcpTierIds(args);
      if ("missing" in ids) return missing(ids.missing);
      return mcpToolResult(await client.request("DELETE", `/api/v1/shows/${ids.show}/tiers/${ids.tier}`));
    }
    case "reorder_tiers": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      if (!Array.isArray(args.tier_ids) || !args.tier_ids.length) return missing("tier_ids");
      return mcpToolResult(await client.request("PUT", `/api/v1/shows/${encodeURIComponent(showId)}/tiers/order`, { json: { tierIds: args.tier_ids.map(String) } }));
    }
    case "update_support_settings": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      const json: Record<string, unknown> = {};
      if (args.intervals !== undefined) json.supportIntervals = args.intervals;
      if (args.default_interval !== undefined) json.supportDefaultInterval = args.default_interval;
      if (args.price_change_policy !== undefined) json.priceChangePolicy = args.price_change_policy;
      if (!Object.keys(json).length) return missing("intervals, default_interval or price_change_policy");
      return mcpToolResult(await client.request("PATCH", `/api/v1/shows/${encodeURIComponent(showId)}/support-settings`, { json }));
    }
    case "list_directory_links": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      return mcpToolResult(await client.request("GET", `/api/v1/shows/${encodeURIComponent(showId)}/directory-links`));
    }
    case "parse_directory_link": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      const input = typeof args.input === "string" ? args.input : "";
      if (!input) return missing("input");
      return mcpToolResult(
        await client.request("POST", `/api/v1/shows/${encodeURIComponent(showId)}/directory-links/parse`, {
          json: { input },
        }),
      );
    }
    case "find_directory_listings": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      return mcpToolResult(
        await client.request("POST", `/api/v1/shows/${encodeURIComponent(showId)}/directory-links/find`),
      );
    }
    case "confirm_directory_listing": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      const lookupId = typeof args.lookup_id === "string" ? args.lookup_id : "";
      const directory = typeof args.directory === "string" ? args.directory : "";
      if (!lookupId) return missing("lookup_id");
      if (!directory) return missing("directory");
      return mcpToolResult(
        await client.request("POST", `/api/v1/shows/${encodeURIComponent(showId)}/directory-links/find/confirm`, {
          json: { lookupId, directory },
        }),
      );
    }
    case "set_directory_link": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      const directory = typeof args.directory === "string" ? args.directory : "";
      if (!directory) return missing("directory");
      return mcpToolResult(
        await client.request("PUT", `/api/v1/shows/${encodeURIComponent(showId)}/directory-links/${encodeURIComponent(directory)}`, {
          json: {
            url: args.url,
            input: args.input,
            hidden: args.hidden,
            status: args.status,
          },
        }),
      );
    }
    case "list_episodes": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      const status = typeof args.status === "string" ? args.status : undefined;
      const limit = args.limit != null ? String(args.limit) : undefined;
      const offset = args.offset != null ? String(args.offset) : undefined;
      const hasAudio = typeof args.has_audio === "boolean" ? String(args.has_audio) : undefined;
      return mcpToolResult(
        await client.request("GET", `/api/v1/shows/${encodeURIComponent(showId)}/episodes`, {
          query: { status, limit, offset, hasAudio },
        }),
      );
    }
    case "list_archive_candidates": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      return mcpToolResult(await client.request("GET", `/api/v1/shows/${encodeURIComponent(showId)}/episodes/archive-candidates`));
    }
    case "publish_as_archive": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      const ids = Array.isArray(args.episode_ids) ? args.episode_ids.filter((id): id is string => typeof id === "string") : [];
      if (args.all !== true && !ids.length) return missing("episode_ids or all");
      return mcpToolResult(
        await client.request("POST", `/api/v1/shows/${encodeURIComponent(showId)}/episodes/publish-archive`, {
          json: args.all === true ? { all: true } : { episodeIds: ids },
        }),
      );
    }
    case "get_episode": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(await client.request("GET", `/api/v1/episodes/${encodeURIComponent(episodeId)}`));
    }
    case "get_transcript": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      const str = (v: unknown) => (v == null || v === "" ? undefined : String(v));
      const result = await client.request("GET", `/api/v1/episodes/${encodeURIComponent(episodeId)}/transcript`, {
        query: { format: str(args.format), offset: str(args.offset), limit: str(args.limit) },
      });
      return transcriptToolResult(result);
    }
    case "get_chapters": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(await client.request("GET", `/api/v1/episodes/${encodeURIComponent(episodeId)}/chapters`));
    }
    case "create_episode": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      return mcpToolResult(
        await client.request("POST", `/api/v1/shows/${encodeURIComponent(showId)}/episodes`, { json: createBody(args) }),
      );
    }
    case "update_episode": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(
        await client.request("PATCH", `/api/v1/episodes/${encodeURIComponent(episodeId)}`, { json: createBody(args) }),
      );
    }
    case "get_upload_url": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(
        await client.request("POST", `/api/v1/episodes/${encodeURIComponent(episodeId)}/media/presign`, { json: mediaBody(args) }),
      );
    }
    case "commit_media": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(
        await client.request("POST", `/api/v1/episodes/${encodeURIComponent(episodeId)}/media/commit`, { json: mediaBody(args) }),
      );
    }
    case "get_artwork_upload_url": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(
        await client.request("POST", `/api/v1/episodes/${encodeURIComponent(episodeId)}/artwork/presign`, { json: mediaBody(args) }),
      );
    }
    case "commit_artwork": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(
        await client.request("POST", `/api/v1/episodes/${encodeURIComponent(episodeId)}/artwork/commit`, { json: mediaBody(args) }),
      );
    }
    case "set_chapters": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(
        await client.request("PUT", `/api/v1/episodes/${encodeURIComponent(episodeId)}/chapters`, {
          json: { chapters: args.chapters },
        }),
      );
    }
    case "set_transcript_generation": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      if (typeof args.generation !== "string" || !args.generation) return missing("generation");
      return mcpToolResult(
        await client.request("PUT", `/api/v1/episodes/${encodeURIComponent(episodeId)}/transcript-generation`, {
          json: { generation: args.generation },
        }),
      );
    }
    case "get_transcript_upload_url": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(
        await client.request("POST", `/api/v1/episodes/${encodeURIComponent(episodeId)}/transcript/presign`, {
          json: mediaBody(args),
        }),
      );
    }
    case "commit_transcript": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(
        await client.request("POST", `/api/v1/episodes/${encodeURIComponent(episodeId)}/transcript/commit`, {
          json: mediaBody(args),
        }),
      );
    }
    case "validate_episode": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(await client.request("POST", `/api/v1/episodes/${encodeURIComponent(episodeId)}/validate`));
    }
    case "publish_episode": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      const publishedAt = args.published_at ?? args.publishedAt ?? args.publish_at;
      if (publishedAt) {
        return mcpToolResult(
          await client.request("POST", `/api/v1/episodes/${encodeURIComponent(episodeId)}/schedule`, {
            json: { publishedAt },
          }),
        );
      }
      return mcpToolResult(await client.request("POST", `/api/v1/episodes/${encodeURIComponent(episodeId)}/publish`));
    }
    case "unpublish_episode": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(await client.request("POST", `/api/v1/episodes/${encodeURIComponent(episodeId)}/unpublish`));
    }
    case "delete_episode": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      if (args.confirm !== true) return missing("confirm (true)");
      const json: Record<string, unknown> = { confirm: true };
      const map: Record<string, string> = {
        confirm_name: "confirmName",
        confirm_phrase: "confirmPhrase",
        confirm_token: "confirmToken",
        step: "step",
        confirm_supporter_history: "confirmSupporterHistory",
      };
      for (const [from, to] of Object.entries(map)) if (args[from] !== undefined) json[to] = args[from];
      return mcpToolResult(await client.request("POST", `/api/v1/episodes/${encodeURIComponent(episodeId)}/delete`, { json }));
    }
    case "get_show_stats": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      return mcpToolResult(await client.request("GET", `/api/v1/shows/${encodeURIComponent(showId)}/stats`, { query: statsQuery(args) }));
    }
    case "get_episode_stats": {
      const episodeId = episodeIdOf(args);
      if (!episodeId) return missing("episode_id");
      return mcpToolResult(await client.request("GET", `/api/v1/episodes/${encodeURIComponent(episodeId)}/stats`, { query: statsQuery(args) }));
    }
    case "get_episode_launches": {
      const showId = showIdOf(args);
      if (!showId) return missing("show_id");
      const query: Record<string, string> = {};
      if (args.limit !== undefined && args.limit !== null) query.limit = String(args.limit);
      return mcpToolResult(await client.request("GET", `/api/v1/shows/${encodeURIComponent(showId)}/launches`, { query }));
    }
    case "preview_import": {
      if (typeof args.source_url !== "string" || !args.source_url.trim()) return missing("source_url");
      return mcpToolResult(await client.request("POST", "/api/v1/imports/preview", { json: importBody(args) }));
    }
    case "start_import": {
      if (typeof args.source_url !== "string" || !args.source_url.trim()) return missing("source_url");
      return mcpToolResult(await client.request("POST", "/api/v1/imports", { json: importBody(args), idempotencyKey: mcpIdempotencyKey(args) }));
    }
    case "list_imports": {
      const studioId = typeof args.studio_id === "string" && args.studio_id.trim() ? args.studio_id.trim() : undefined;
      return mcpToolResult(await client.request("GET", "/api/v1/imports", { query: { studioId } }));
    }
    case "get_import":
    case "cancel_import":
    case "retry_import":
    case "resume_import": {
      const importId = typeof args.import_id === "string" ? args.import_id.trim() : "";
      if (!importId) return missing("import_id");
      const path = `/api/v1/imports/${encodeURIComponent(importId)}`;
      if (name === "get_import") return mcpToolResult(await client.request("GET", path));
      return mcpToolResult(await client.request("POST", `${path}/${name.replace(/_import$/, "")}`));
    }
    default:
      return mcpToolResult({ ok: false, status: 404, body: { error: "unknown_tool", message: `Unknown tool: ${name}` } });
  }
}
