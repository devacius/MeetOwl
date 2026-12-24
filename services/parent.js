import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Chunks } from "./chunks.js";

const jobs = new Map();
const terminal = new Set(["failed", "completed"]);
const lifetime = 60 * 60 * 1000;

function problem(status, message) {
  return Object.assign(new Error(message), { status });
}

export function getJob(id) {
  const job = jobs.get(id);
  if (!job) throw problem(404, "Unknown meeting");
  return job;
}

export function summary(job) {
  return {
    meetingId: job.id,
    jobId: job.jobId,
    state: job.state,
    chunks: job.finalCount ?? job.chunks.parts.size,
    duplicates: job.chunks.duplicates,
    expiresAt: job.expiresAt,
    error: job.error,
  };
}

function fail(job, message) {
  if (terminal.has(job.state)) return;
  job.state = "failed";
  job.error = message;
  job.pending?.reject(problem(502, message));
  job.chunks.parts.clear();
  job.child.kill();
}

function request(job, action, data = {}) {
  return new Promise((resolve, reject) => {
    const requestId = randomUUID();
    const timer = setTimeout(() => fail(job, "Worker timed out"), 120000);
    job.pending = { requestId, resolve, reject, timer };
    try {
      job.child.send({ action, requestId, ...data }, (err) => {
        if (err) fail(job, "Worker unavailable");
      });
    } catch {
      fail(job, "Worker unavailable");
    }
  }).finally(() => {
    clearTimeout(job.pending.timer);
    job.pending = null;
  });
}

export async function joinMeeting(
  url,
  id,
  spawn = () =>
    fork(new URL("./meetingWorker.js", import.meta.url), [], {
      serialization: "advanced",
    }),
) {
  if (
    typeof id !== "string" ||
    !/^[a-zA-Z0-9_-]{1,80}$/.test(id) ||
    typeof url !== "string" ||
    !/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}(\?[^#\s]*)?$/.test(
      url,
    )
  )
    throw problem(400, "Provide a meetingId and a Google Meet URL");
  const prior = jobs.get(id);
  if (prior) {
    if (prior.url !== url || terminal.has(prior.state))
      throw problem(409, "Use a new meeting ID");
    return prior.state === "joining" ? prior.joined : summary(prior);
  }
  if (jobs.size >= 12) throw problem(429, "Meeting limit reached");
  const child = spawn();
  const job = {
    id,
    url,
    child,
    jobId: randomUUID(),
    state: "requested",
    chunks: new Chunks(),
    expiresAt: Date.now() + lifetime,
  };
  jobs.set(id, job);
  job.expiry = setTimeout(() => killMeeting(id), lifetime);
  job.expiry.unref();
  child.on("exit", () => fail(job, "Worker exited"));
  child.on("error", () => fail(job, "Worker unavailable"));
  child.on("message", (msg) => {
    if (terminal.has(job.state)) return;
    if (msg.type === "chunk") {
      if (!["starting", "recording", "finalizing"].includes(job.state))
        return fail(job, "Unexpected audio");
      try {
        job.chunks.add(msg.sequence, msg.bytes);
      } catch (err) {
        fail(job, err.message);
      }
      return;
    }
    if (msg.type === "failure") return fail(job, "Capture interrupted");
    if (!job.pending || job.pending.requestId !== msg.requestId) return;
    if (msg.type === "ack") job.pending.resolve(msg.result);
    else fail(job, "Worker action failed");
  });
  job.state = "joining";
  job.joined = request(job, "join", { url }).then(() => {
    if (job.state === "failed") throw problem(502, job.error);
    job.state = "joined";
    return summary(job);
  });
  return job.joined;
}

export async function sendCommand(id, { action, consent }) {
  const job = getJob(id);
  if (
    ["startRecording", "startChatScraping", "startCaptions"].includes(action) &&
    consent !== true
  )
    throw problem(403, "Participant consent confirmation required");
  const start = action === "startRecording";
  const stop = action === "stopRecording";
  if (
    (start && job.state === "recording") ||
    (stop && job.state === "completed")
  )
    return summary(job);
  if (job.operation === action && job.inFlight) return job.inFlight;
  if (
    job.pending ||
    !["joined", "recording"].includes(job.state) ||
    (stop && job.state !== "recording")
  )
    throw problem(409, "Action unavailable in this meeting state");
  if (start) job.state = "starting";
  if (stop) job.state = "finalizing";
  job.operation = action;
  job.inFlight = request(job, action)
    .then((result) => {
      if (job.state === "failed") throw problem(502, job.error);
      if (start) job.state = "recording";
      if (stop) {
        try {
          job.audio = job.chunks.finish(result.count);
        } catch (err) {
          fail(job, err.message);
          throw problem(502, err.message);
        }
        job.finalCount = result.count;
        job.chunks.parts.clear();
        job.state = "completed";
        job.child.kill();
        return summary(job);
      }
      return { ...summary(job), ...result };
    })
    .finally(() => {
      job.inFlight = null;
      job.operation = null;
    });
  return job.inFlight;
}

export function killMeeting(id) {
  const job = jobs.get(id);
  if (!job) return;
  clearTimeout(job.expiry);
  fail(job, "Meeting deleted");
  job.chunks.parts.clear();
  job.audio = null;
  jobs.delete(id);
}

export function killAllMeetings() {
  for (const id of jobs.keys()) killMeeting(id);
}
export const shutdown = killAllMeetings;
