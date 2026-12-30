# Friendly Feud

Friendly Feud is a two-team survey guessing game with a host console, game editor, and separate player display. It ships with three original sample rounds and runs without dependencies.

## Run locally

With Node.js 20 or later, run the following from this directory.

```sh
npm start
```

Open [http://localhost:4173](http://localhost:4173). Set the `PORT` environment variable to use a different port. Run `npm test` to check the scoring and configuration logic.

## Host a game

1. Edit the team names in the scorecards. Open the player display, move its window to the projector or television, and select its fullscreen icon. For a separate device, use **Share player link** as described below.
2. In classic rounds, click an answer tile or its entry in **Round controls** to toggle it. Visible answers add their listed points, multiplied by the round multiplier, to the round bank.
3. In reverse rounds, the player display starts with the answers visible. Click **Reveal question** when a team guesses the question. Revealing it banks the sum of the displayed points times the multiplier.
4. Use **+ Strike** or **− Strike** on the corresponding team’s scorecard. Each team starts each round with three lives. The board shows three pale Xs. Each strike lights one X red and briefly enlarges the three marks. Removing a strike restores one life. Award the bank to either team. You can reassign or clear the award, and changes to a revealed answer update an existing award automatically. Use the scorecard buttons for one-point adjustments.
5. Awarding a round celebrates with confetti when animations are enabled. On the last round, select **Finish game · Show winner** to display the winner and final scores on every connected screen. Equal scores display a tie. Use **Back to game** to continue adjusting the game.
6. Navigate rounds freely. Previous rounds retain their reveals, strikes, and awards. Sound plays on the host device. Use **Restart game** to clear progress and keep the saved configuration.

## Customize and reuse a game

Open **Game editor** to edit the rounds, choose their modes and multipliers, and adjust the answers and points. A game supports 1–100 rounds and 1–12 answers per round. Set the title and colors, and optionally upload a PNG, JPEG, WebP, or GIF up to 1 MB per image.

**Save configuration** applies your changes to the live game and saves them locally with the current session. Saving changed rounds restarts play, with a confirmation when a game is already underway. **Export JSON** downloads the current editor configuration, including embedded images. **Import JSON** loads a configuration into the editor. Save it to apply it. Keep JSON exports for backups, sharing, and using your game in a different browser or on a different computer.

## Connect a TV or tablet

Start the Node server and keep the host console open. Choose **Share player link** in the host console. The dialog provides a TV display link and a player join link. Send the join link to players; they enter a name and then watch the live board. The host sees joined names in the sharing dialog. Players cannot change scores or reveal answers. Audio plays through the host device.

When the app is deployed online, open it using its public URL and use the same sharing dialog. Players can connect over the internet. For local play, connect the TV or tablet to the same network and choose the link for the laptop’s Wi-Fi or Ethernet address.

If the device cannot connect, confirm both devices can reach each other on the local network, choose the correct address if the laptop has several, and allow incoming connections to the game server port. Guest Wi-Fi can isolate devices. A localhost address only works on the laptop itself.

The host tab keeps its sharing key across reloads. Reopening the host in a new tab may generate a new link. The server holds the shared board in memory. After a server restart, reload the original host tab to republish to its existing link.

## Custom sound effects

The host plays the supplied good-answer clip on a reveal and the buzzer on a strike. The supplied replacement intro plays automatically on the winner screen with confetti. Moving to the next question starts suspense from the beginning. Use the intro and suspense controls to play, pause, or resume music. Pausing or switching tracks fades out the previous music over 0.6 seconds. Sound off silences playback immediately. Round awards show confetti.

Under **Game editor → Sound effects**, select a short MP3, WAV, Ogg, or M4A file (up to 512 KB per cue). Save the configuration. The clips travel with JSON exports and play on the host. Each cue can be restored to its built-in effect. Browser storage limits apply to the combined size of images and sounds.

## Deploy

### Vercel

Import this GitHub repository as a Vercel project with the **Other** framework preset. The `npm run build` script copies the browser files into `public/`; `api/live.js` provides the room API. Add an Upstash for Redis database through the Vercel Marketplace and connect it to the project. The integration provides `KV_REST_API_URL` and `KV_REST_API_TOKEN` to Production. Redeploy after connecting storage. Existing Upstash integrations that provide `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` also work.

Open the production URL as host and choose **Create / invite room**. The TV and player links point to that URL. Room boards and joined player names live in Redis for 24 hours after the host's last update; the host tab refreshes active rooms periodically. The complete game configuration and progress still live in the host browser's local storage, so keep that browser for the duration of a game. Live displays poll every 2.5 seconds.

### Render or another Node host

For online rooms, deploy this directory to a single Node.js 20+ service and use `npm start`. A `render.yaml` Blueprint is included for Render's free web service: connect the GitHub repository in Render, create a Blueprint from it, and open the resulting HTTPS URL as host. The server listens on the configured `PORT` (default 4173). Serve the site and its `/api/live` endpoints from the same origin at the site root. Configure any reverse proxy to pass through streaming responses without buffering.

The host's game configuration and progress remain in that browser's local storage. The server keeps live room boards and joined names in memory; they reset on a server restart or after 24 hours without host updates. Keep one server instance and the host tab open during a game. A persistent database and host accounts would be needed for games that survive restarts or for hosting from a new device.

For same-browser play only, publish `index.html`, `styles.css`, `app.js`, `live.js`, `game.js`, and the `assets/` directory together on a static host. No build step is required.
