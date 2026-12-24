import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  joinMeeting,
  sendCommand,
  getJob,
  killAllMeetings,
  killMeeting,
} from "../services/parent.js";
import { app } from "../server.js";

const url = "https://meet.google.com/abc-defg-hij";
const start = { action: "startRecording", consent: true };
const stop = { action: "stopRecording" };
afterEach(killAllMeetings);
class Worker extends EventEmitter {
  calls = [];
  send(msg) {
    this.calls.push(msg);
  }
  reply(result = {}, type = "ack") {
    this.emit("message", {
      type,
      result,
      requestId: this.calls.at(-1).requestId,
    });
  }
  chunk(sequence) {
    this.emit("message", {
      type: "chunk",
      sequence,
      bytes: Buffer.from([sequence]),
    });
  }
  kill() {
    this.killed = true;
  }
}
async function ready(id = "demo") {
  const worker = new Worker();
  const joined = joinMeeting(url, id, () => worker);
  assert.equal(getJob(id).state, "joining");
  worker.reply();
  await joined;
  return worker;
}

test("join failure and worker exit reject outstanding commands", async () => {
  const worker = new Worker();
  const pending = joinMeeting(url, "bad", () => worker);
  worker.reply({}, "error");
  await assert.rejects(pending);
  assert.equal(getJob("bad").state, "failed");
  const live = await ready();
  const recording = sendCommand("demo", start);
  live.emit("exit", 1);
  await assert.rejects(recording);
  assert.equal(getJob("demo").state, "failed");
});

test("consent, idempotent start/stop, reordered and duplicate chunks", async () => {
  const worker = await ready();
  await assert.rejects(sendCommand("demo", { action: "startRecording" }), {
    status: 403,
  });
  const requests = [sendCommand("demo", start), sendCommand("demo", start)];
  worker.reply();
  await Promise.all(requests);
  for (const index of [2, 0, 2, 1]) worker.chunk(index);
  const stops = [sendCommand("demo", stop), sendCommand("demo", stop)];
  assert.equal(getJob("demo").state, "finalizing");
  worker.reply({ count: 3 });
  await Promise.all(stops);
  const result = await sendCommand("demo", stop);
  assert.equal(result.state, "completed");
  assert.equal(result.duplicates, 1);
  assert.deepEqual([...getJob("demo").audio], [0, 1, 2]);
  assert.equal(worker.calls.length, 3);
  killMeeting("demo");
  assert.throws(() => getJob("demo"));
});

test("missing chunk fails closed without affecting another meeting", async () => {
  const worker = await ready();
  await ready("other");
  const started = sendCommand("demo", start);
  worker.reply();
  await started;
  worker.chunk(0);
  worker.chunk(2);
  const stopped = sendCommand("demo", stop);
  worker.reply({ count: 3 });
  await assert.rejects(stopped, /Incomplete/);
  assert.equal(getJob("demo").state, "failed");
  assert.equal(getJob("other").state, "joined");
});

test("public replay and protected controls", async (t) => {
  process.env.MEET_API_TOKEN = "fixture";
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  assert.equal((await fetch(base + "/")).status, 200);
  assert.equal((await fetch(base + "/api/meet/record/status")).status, 401);
  await ready();
  const response = await fetch(
    base + "/api/meet/record/status?meetingId=demo",
    { headers: { authorization: "Bearer fixture" } },
  );
  assert.equal((await response.json()).state, "joined");
});
