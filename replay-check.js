import { startAudioRecording, stopAudioRecording } from "./services/meetBot.js";
import { Chunks } from "./services/chunks.js";
import { chromium } from "playwright";
import { once } from "node:events";
import { app } from "./server.js";
import assert from "node:assert/strict";

const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  const page = await browser.newPage({ viewport: { width: 375, height: 760 } });
  page.setDefaultTimeout(6000);
  const runs = [];
  for (let i = 0; i < 5; i++) {
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.locator("#transcript button").first().waitFor();
    runs.push(
      await page.evaluate(
        () => performance.getEntriesByName("transcript-ready")[0].startTime,
      ),
    );
  }
  assert.equal(await page.locator("#tasks button").count(), 2);
  await page.locator("#tasks button").last().click();
  assert.equal(await page.locator("#clock").textContent(), "0:18 / 0:24");
  await page.locator("#play").click();
  await page.waitForFunction(() =>
    document.querySelector("#clock").textContent.startsWith("0:19"),
  );
  await page.locator("#play").click();
  console.log("Navigation to rendered transcript (ms)", runs);
  console.log("Median (ms)", runs.sort((a, b) => a - b)[2]);
  if (process.argv[2]) {
    await page.locator("#file").setInputFiles(process.argv[2]);
    await page.waitForFunction(
      () => document.querySelector("audio").readyState >= 1,
    );
    for (const [index, seconds] of [6, 12, 18].entries()) {
      await page.locator("#decision button, #tasks button").nth(index).click();
      await page.waitForFunction((t) => {
        const player = document.querySelector("audio");
        return (
          !player.paused &&
          player.currentTime >= t &&
          player.currentTime < t + 2
        );
      }, seconds);
    }
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    // Exercise the real browser recorder with the synthetic clip as its only input.
    await page.evaluate(async () => {
      const player = document.querySelector("audio");
      player.currentTime = 0;
      await player.play();
      window.remoteTracks = new Set(player.captureStream().getAudioTracks());
      if (!window.remoteTracks.size) throw Error("No fixture track");
    });
    const chunks = new Chunks();
    await startAudioRecording((index, bytes) => chunks.add(index, bytes), page);
    await page.waitForTimeout(5500);
    const { count } = await stopAudioRecording(page);
    const audio = chunks.finish(count);
    assert(count >= 2);
    assert.equal(audio.subarray(0, 4).toString("hex"), "1a45dfa3");
    console.log(
      "Browser recording chunks, duplicates",
      count,
      chunks.duplicates,
    );
  }
} finally {
  await browser?.close();
  server.close();
}
