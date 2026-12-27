# Turn a chat into a Glean lesson

Send up to 100 words, phrases or steps at a time. You can start before you’ve recorded a word.

## Connect your chat app

Copy the server address from [Connected apps](https://app.glean.ianm.app/#/connections) or use `https://app.glean.ianm.app/api/mcp`.

- **ChatGPT** — Open [Plugins](https://chatgpt.com/plugins) and choose **+ → Add custom MCP server**. Name it Glean, enter “Send lesson drafts to Glean” as the description and paste the address under **Connection**. Choose **OAuth**. Read the warning, choose **Create as a plugin**, then review the `draft_lesson` tool and install the plugin. Type `@` in a new chat to select Glean. [ChatGPT setup guide](https://developers.openai.com/plugins/deploy/connect-chatgpt)
- **Claude** — In [Connectors](https://claude.ai/customize/connectors), choose **+ Add → Add custom connector**. Paste the address and choose **OAuth** with **Automatic registration (DCR)**. Add the connector, then choose **Connect**. [Claude setup guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

If asked about [OAuth settings](https://developers.openai.com/plugins/build/auth), choose dynamic client registration (DCR) with a public client. Leave the client ID and secret blank. Your account or workspace may restrict custom connections.

Sign in when Glean opens. Check your email address and the site you’ll return to before choosing **Connect**.

## Try a lesson

Use the local name for the language you’re learning.

> Send Glean a Words lesson for [language]. I want to ask about a cup, a bowl and a cooking pot. Leave the translations blank so I can record them tomorrow.

> Send Glean a Routine for [language] called “Making tea.” Keep the steps in the order I wrote them. Use only the words I supplied. Add a question for the speaker to each step.

## Choose what to keep

Open the review link in chat or go to **Settings → Connected apps → Connections and drafts** in Glean. Choose the language, edit the wording and put any steps in order.

**Possible repeat** means the reminder or wording matches another entry in the draft or in that language on this device. Choose **Skip repeats** to leave those out. Use **Keep** to bring back a word with a different meaning.

Choose **Add lesson** to save it. You can record missing answers offline and use **Check** with a speaker later. Adding a lesson leaves all wording unverified.

## What stays online

The chat app can send drafts, but it can’t read or change your library. Leave names and sensitive details out of the chat. Under **Your apps**, choose **Disconnect** to remove a connection. If you connected the same app twice, disconnect both to stop new drafts from that app. Existing drafts and lessons stay in place.

Drafts stay online even when sync is paused. Adding or discarding a draft clears its contents from the inbox. After seven days you can’t open the draft. Glean deletes expired drafts on the next inbox load or draft submission. Saved lessons follow your sync settings.
