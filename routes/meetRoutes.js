import express from "express";
import {
  control,
  loginController,
  status,
  remove,
  download,
} from "../controllers/meetController.js";
import { timingSafeEqual } from "node:crypto";

const router = express.Router();
router.get("/health", (_req, res) => res.json({ status: "OK" }));
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!process.env.MEET_API_TOKEN)
    return res.status(503).json({ error: "Live controls disabled" });
  const expected = Buffer.from("Bearer " + process.env.MEET_API_TOKEN);
  const supplied = Buffer.from(req.get("Authorization") || "");
  if (
    supplied.length !== expected.length ||
    !timingSafeEqual(expected, supplied)
  )
    return res.sendStatus(401);
  next();
});
router.post("/signin", loginController);
router.post("/start", control("startCaptions"));
router.post("/stop", control("stopCaptions"));
router.post("/audio", control("playAudio"));
router.post("/pauseaudio", control("pauseAudio"));
router.post("/record/start", control("startRecording"));
router.post("/record/stop", control("stopRecording"));
router.get("/record/status", status);
router.get("/record/audio", download);
router.post("/chat/start", control("startChatScraping"));
router.get("/chat/stop", control("stopChatScraping"));
router.delete("/:id", remove);
export default router;
