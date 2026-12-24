import fs from "node:fs";
import { chromium } from "playwright";

let browser, page, monitor;
let closing = false;

function interrupted() {
  if (!closing && process.connected) process.send({ type: "failure" });
}

export async function closeMeeting() {
  closing = true;
  clearInterval(monitor);
  await browser?.close();
}

export async function joinMeeting(meetingUrl, asGuest = false) {
  browser = await chromium.launch({ headless: false });
  browser.on("disconnected", interrupted);
  const auth = process.env.MEET_AUTH_PATH || "auth.json";
  const signedIn = !asGuest && fs.existsSync(auth);
  const context = await browser.newContext({
    storageState: signedIn ? auth : undefined,
    permissions: ["microphone", "camera"],
  });
  page = await context.newPage();
  page.on("close", interrupted);
  page.on("crash", interrupted);
  await page.exposeFunction("captureFailed", interrupted);
  await page.addInitScript(() => {
    const Peer = window.RTCPeerConnection;
    window.remoteTracks = new Set();
    window.RTCPeerConnection = class extends Peer {
      constructor(...args) {
        super(...args);
        this.addEventListener("track", ({ track }) => {
          if (track.kind !== "audio") return;
          window.remoteTracks.add(track);
          track.addEventListener("ended", () =>
            window.remoteTracks.delete(track),
          );
          window.mixTrack?.(track);
        });
      }
    };
  });
  if (!asGuest && !signedIn) {
    await page.goto(
      "https://accounts.google.com/ServiceLogin?service=wise&continue=https%3A%2F%2Fmeet.google.com%2F",
    );
    await page.waitForURL("https://meet.google.com/**", { timeout: 90000 });
    await context.storageState({ path: auth });
  }
  await page.goto(meetingUrl, { waitUntil: "domcontentloaded" });
  const join = page
    .getByRole("button", { name: /^(Join now|Ask to join)$/i })
    .first();
  await join.waitFor();
  if (asGuest)
    await page.locator('input[aria-label="Your name"]').fill("MeetOwl");
  for (const device of ["microphone", "camera"]) {
    const button = page
      .locator('[aria-label*="Turn off ' + device + '"]')
      .first();
    if (await button.isVisible()) await button.click();
  }
  await join.click();
  const leave = page.locator('button[aria-label*="Leave call"]').first();
  await leave.waitFor({ timeout: 60000 });
  monitor = setInterval(async () => {
    try {
      if (!(await leave.isVisible())) interrupted();
    } catch {
      interrupted();
    }
  }, 5000);
}

export async function isMicOn() {
  return page
    .locator('[aria-label*="Turn off microphone"]')
    .first()
    .isVisible();
}
export async function playAudio() {
  if (!(await isMicOn()))
    await page.locator('[aria-label*="Turn on microphone"]').first().click();
}
export async function pauseAudio() {
  if (await isMicOn())
    await page.locator('[aria-label*="Turn off microphone"]').first().click();
}

export async function startAudioRecording(emit, target = page) {
  await target.exposeFunction("deliverAudio", (sequence, bytes) =>
    emit(sequence, Buffer.from(bytes)),
  );
  await target.evaluate(async () => {
    const context = new AudioContext();
    await context.resume();
    const mix = context.createMediaStreamDestination();
    window.mixTrack = (track) => {
      const input = context.createMediaStreamSource(new MediaStream([track]));
      input.connect(mix);
      track.addEventListener("ended", () => input.disconnect());
    };
    window.remoteTracks.forEach(window.mixTrack);
    const recorder = new MediaRecorder(mix.stream, {
      mimeType: "audio/webm;codecs=opus",
    });
    let sequence = 0;
    let writes = Promise.resolve();
    recorder.ondataavailable = ({ data }) => {
      if (!data.size) return;
      const id = sequence++;
      writes = writes.then(async () =>
        window.deliverAudio(
          id,
          Array.from(new Uint8Array(await data.arrayBuffer())),
        ),
      );
      writes.catch(window.captureFailed);
    };
    recorder.onerror = () => window.captureFailed();
    window.finishAudio = async () => {
      const stopped = new Promise((resolve) => (recorder.onstop = resolve));
      recorder.stop();
      await stopped;
      await writes;
      window.mixTrack = null;
      await context.close();
      return { count: sequence };
    };
    await new Promise((resolve, reject) => {
      recorder.onstart = () => resolve();
      recorder.addEventListener("error", () =>
        reject(new Error("Recorder failed")),
      );
      recorder.start(5000);
    });
  });
}

export async function stopAudioRecording(target = page) {
  return target.evaluate(() => window.finishAudio());
}

async function observe(kind, selector) {
  await page.evaluate(
    ({ kind, selector }) => {
      window.meetObservers ??= {};
      if (window.meetObservers[kind]) return;
      const entries = new Map();
      function collect() {
        for (const node of document.querySelectorAll(selector)) {
          const text = node.innerText.trim();
          if (!text) continue;
          const key = node.dataset.messageId || node;
          if (entries.get(key)?.text === text) continue;
          const speaker =
            node.closest(".nMcdL")?.querySelector(".NWpY1d")?.innerText ||
            node.querySelector(".poVWob")?.innerText ||
            "Unknown";
          entries.set(key, {
            speaker,
            text,
            timestamp: new Date().toISOString(),
          });
        }
      }
      const observer = new MutationObserver(collect);
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
      });
      window.meetObservers[kind] = { entries, observer };
      collect();
    },
    { kind, selector },
  );
}
async function stop(kind) {
  return page.evaluate((kind) => {
    const active = window.meetObservers?.[kind];
    if (!active) return [];
    active.observer.disconnect();
    delete window.meetObservers[kind];
    return Array.from(active.entries.values());
  }, kind);
}
export async function startCaptions() {
  const button = page.locator('[aria-label*="Turn on captions"]').first();
  if (await button.isVisible()) await button.click();
  await page.locator('[aria-label*="Turn off captions"]').first().waitFor();
  await observe("captions", ".iOzk7 .ygicle.VbkSUe");
}
export function stopCaptions() {
  return stop("captions");
}
export async function startChatScraping() {
  const button = page.locator('[aria-label="Show chat"]').first();
  if (await button.isVisible()) await button.click();
  await page.locator(".Ge9Kpc").first().waitFor();
  await observe("chat", ".Ge9Kpc .RLrADb");
}
export function stopChatScraping() {
  return stop("chat");
}
