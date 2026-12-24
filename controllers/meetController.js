import { spawn } from "node:child_process";
import {
  getJob,
  summary,
  joinMeeting,
  sendCommand,
  killMeeting,
} from "../services/parent.js";

function meetingId(req) {
  return req.body?.meetingId ?? req.query.meetingId;
}

export async function loginController(req, res) {
  res.json(await joinMeeting(req.body?.meetingUrl, meetingId(req)));
}

export function control(action) {
  return async (req, res) => {
    const result = await sendCommand(meetingId(req), {
      action,
      consent: req.body?.consent,
    });
    res.json(result);
  };
}

export function status(req, res) {
  res.json(summary(getJob(meetingId(req))));
}

export function remove(req, res) {
  killMeeting(req.params.id);
  res.sendStatus(204);
}

export function download(req, res) {
  const job = getJob(meetingId(req));
  if (!job.audio)
    return res.status(409).json({ error: "Recording not finalized" });
  if (req.query.format !== "wav") {
    return res.type("audio/webm").send(job.audio);
  }
  const ffmpeg = spawn(
    "ffmpeg",
    ["-loglevel", "error", "-i", "pipe:0", "-f", "wav", "pipe:1"],
    { stdio: ["pipe", "pipe", "ignore"] },
  );
  const failed = () => {
    if (res.destroyed || res.writableEnded) return;
    if (res.headersSent) res.destroy();
    else res.status(502).type("json").send({ error: "WAV conversion failed" });
  };
  ffmpeg.on("error", failed);
  ffmpeg.stdin.on("error", failed);
  res.on("close", () => ffmpeg.kill());
  res.type("audio/wav");
  ffmpeg.stdout.pipe(res, { end: false });
  ffmpeg.on("close", (code) => (code === 0 ? res.end() : failed()));
  ffmpeg.stdin.end(job.audio);
}
