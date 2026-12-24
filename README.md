# MeetOwl

Review a synthetic pilot meeting and jump from a decision or task to the corresponding transcript line. The local demo works without signing in or joining a call.

## Try the review

With Node 22+, run `npm install`, then `npm start`. Open http://localhost:5000/ and play the 24-second transcript. The optional audio picker uses a local browser object URL. Select a matching synthetic clip if you have one. The transcript and labels are curated examples and stay fixed when you select a file.

## Live controls

Install Chromium with `npx playwright install chromium`. Live joins require a graphical display and an authorized Google account. Set a private, randomly generated `MEET_API_TOKEN` in the server environment. Set `MEET_AUTH_PATH` to a private Playwright state path outside the repository or use the ignored auth.json. The first interactive login must finish within the join timeout.

Send `Authorization: Bearer <token>` to the routes below under `/api/meet`. This is a single-operator service. Anyone with the token can manage all its jobs. Use POST JSON with a meetingId, or a meetingId query parameter for GET.

| Method and path | Behavior |
| --- | --- |
| POST /signin | Provide a unique meetingId and meetingUrl. Waits for the in-call UI. |
| POST /record/start | Confirm participant consent with `"consent": true`. Waits for the recorder to start. |
| POST /record/stop | Waits for the final audio chunk, checks sequence continuity and closes the worker. |
| GET /record/status | Returns job ID, state, expiry and chunk counts. |
| GET /record/audio | Returns finalized WebM. Add `&format=wav` for conversion with FFmpeg. |
| POST /start and /stop | Start captions with consent and retrieve them on stop. |
| POST /chat/start and GET /chat/stop | Start chat observation with consent and retrieve messages on stop. |
| POST /audio and /pauseaudio | Enable or mute the microphone. |
| DELETE /:id | Stop the worker and discard the job and audio. |
| GET /health | Public health check. |

Consent is an operator attestation. Obtain permission from participants before capturing any content. Stop chat and caption collection before finalizing the recording to retrieve those results. Commands now go through the meeting's own child process. Audio travels over private process IPC, replacing the public audio socket. A repeated start or stop shares the pending result. Failed jobs require a new ID.

The server retains jobs in memory for one hour from creation, including active meetings. It limits the process to 12 jobs and 64 MiB of compressed audio per job. Deletion, expiry and server shutdown discard the server copy. A downloaded file remains under the operator's control.

## Verification

Run `npm test` for worker acknowledgement, exit, authorization, consent, duplicate operations, missing chunks and meeting isolation. Run `node replay-check.js` to time five local navigations in Chromium. Supply a path to a local 24-second synthetic audio fixture as the first argument to exercise playback and recording. Set `CHROMIUM_PATH` if using a separate browser installation.

- Local navigation to the first complete scripted transcript took 37.4 ms median over five loads at 375 px width. This measures DOM setup, excluding speech recognition.
- In the reordered sequence 2, 0, 2, 1 the assembler ignored one duplicate out of four deliveries and recovered all three chunks. Omitting chunk 1 from a three-chunk stream prevented finalization.
- The Chromium recorder received two chunks with zero duplicates and zero gaps during a 5.5-second local capture. The review links sought to 6, 12 and 18 seconds. Listening to the synthetic recap confirmed the Friday pilot decision, Maya’s Thursday invitation deadline and the speaker’s Wednesday signup check.
- Live Google Meet admission and selectors require a separate consented integration check.
