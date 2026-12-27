# Use Glean from chat or build your own app

Grade a Recall card in chat and Glean updates its schedule. You can build your own practice screen with the same cards, photos and recordings.

## Connect to Glean

Copy the server address from [Connected apps](https://app.glean.ianm.app/#/connections) or use `https://app.glean.ianm.app/api/mcp`.

- **ChatGPT** — In [Plugins](https://chatgpt.com/plugins), choose **+ → Add custom MCP server**. Name it Glean and enter a short description. Paste the address under **Connection**, choose **OAuth** and follow the prompts to create and install the plugin. Type `@` in a new chat and select Glean. [Setup guide](https://developers.openai.com/plugins/deploy/connect-chatgpt)
- **Claude** — In [Connectors](https://claude.ai/customize/connectors), choose **+ Add → Add custom connector**. Paste the address, choose **OAuth** with **Automatic registration (DCR)** and add the connector. Choose **Connect**. [Setup guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

Sign in with the email you use for Glean. **Every connected app gets full access to your synced library.** It can read, add, edit and delete lessons, photos and recordings. Check the account and return address before choosing **Allow full access**.

If you connected when Glean only accepted drafts, that connection no longer works. Remove Glean from the other app and add it again to reconnect.

## Try it with your lessons

Audio playback and file uploads depend on the app you connect.

> Find the words I saved from my last story. Show me each one next to the transcript line where I heard it. Which lines still need a speaker check?

> Make a Routine called “Making tea” from these notes. Keep the steps in order and attach my photos and recordings to the matching steps. Leave missing words blank.

> Give me five cards due for Recall, one at a time. Wait for my answer, then show me the original. Save my grade when I say No, With effort or Yes.

> Quiz me on “Making tea.” Play a recording and let me pick the picture. Score my first try on each step in Glean. Show me which ones I missed.

> Export the examples a speaker checked in this story. Keep the exact wording.

Only mark a line as checked when a speaker has confirmed those exact words. Practice answers don’t verify a transcript. Glean doesn’t currently train models on these examples.

## Build your own practice screen

> Build me a local app using `https://app.glean.ianm.app/api/mcp`. Show one Indonesian Recall card at a time. Give me a big replay button. Hide the answer until I press space. Map 1, 2 and 3 to No, With effort and Yes. Save each grade in Glean.

To try the [example client](../examples/glean.mjs), run `node examples/glean.mjs` from the repository root after `npm ci`. See the [MCP reference](mcp.md) for the full set of tools.

Use a local process to connect over Streamable HTTP. Register a public OAuth client with a loopback callback such as `http://127.0.0.1:8765/callback`. Use dynamic registration and PKCE (S256). Glean has one OAuth scope, `library:manage`.

1. Call `get_library` for the language ID and current `revision`.
2. Fetch cards with `get_recall_queue`. Pass each card’s `prompt` unchanged to `grade_recall` with the learner’s grade (`again`, `hard` or `good`).
3. Send the latest `revision` as `expectedRevision` with each library change, including grades. Each save returns a new revision. On a conflict, read the library again and check what changed before retrying.

## Review a draft first

You can ask for a draft whenever you want to review a lesson before adding it. The app keeps full access.

> Use `draft_lesson` to send me a Words lesson for Indonesian. I want to ask about a cup, a bowl and a cooking pot. Leave the translations blank and give me the review link.

Open the link, choose the language and edit the wording. **Skip repeats** leaves out possible duplicates. Choose **Keep** for a word with a different meaning. **Add lesson** saves it to your library.

Drafts hold up to 100 words, phrases or routine steps. They stay online even when sync is paused and expire after seven days.

## Sync and access

Missing a lesson? Check **Settings → Sync** on the device where you made it. Pausing sync leaves the online copy accessible. To stop access, choose **Disconnect** for each connection in [Your apps](https://app.glean.ianm.app/#/connections).
