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

Start the Node server and keep your laptop awake with the host console open. Connect the TV or tablet to the same network and choose **Share player link** in the host console. Copy the link for the laptop’s Wi-Fi or Ethernet address and open it in the other device’s browser. Use the fullscreen icon on that device. The link is view-only and receives the current board as soon as it opens or reconnects. Audio plays through the laptop.

If the device cannot connect, confirm both devices can reach each other on the local network, choose the correct address if the laptop has several, and allow incoming connections to the game server port. Guest Wi-Fi can isolate devices. A localhost address only works on the laptop itself.

The host tab keeps its sharing key across reloads. Reopening the host in a new tab may generate a new link. The server holds the shared board in memory. After a server restart, reload the original host tab to republish to its existing link.

## Custom sound effects

The host plays the supplied good-answer clip on a reveal and the buzzer on a strike. The supplied replacement intro plays automatically on the winner screen with confetti. Moving to the next question starts suspense from the beginning. Use the intro and suspense controls to play, pause, or resume music. Pausing or switching tracks fades out the previous music over 0.6 seconds. Sound off silences playback immediately. Round awards show confetti.

Under **Game editor → Sound effects**, select a short MP3, WAV, Ogg, or M4A file (up to 512 KB per cue). Save the configuration. The clips travel with JSON exports and play on the host. Each cue can be restored to its built-in effect. Browser storage limits apply to the combined size of images and sounds.

## Deploy

For cross-device links, deploy this directory to a single Node.js 20+ service and use `npm start`. The server listens on the configured `PORT` (default 4173). Serve the site and its `/api/live` endpoints from the same origin at the site root. For internet hosting, use HTTPS and configure any reverse proxy to pass through streaming responses without buffering. Use the public hostname when opening the host console to generate public display links.

For same-browser play only, publish `index.html`, `styles.css`, `app.js`, `live.js`, `game.js`, and the `assets/` directory together on a static host. No build step is required.
