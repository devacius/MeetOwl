import * as bot from "./meetBot.js";

const commands = {
  join: ({ url }) => bot.joinMeeting(url),
  startRecording: () =>
    bot.startAudioRecording((sequence, bytes) =>
      process.send({ type: "chunk", sequence, bytes }),
    ),
  stopRecording: () => bot.stopAudioRecording(),
  startCaptions: () => bot.startCaptions(),
  stopCaptions: async () => ({ captions: await bot.stopCaptions() }),
  startChatScraping: () => bot.startChatScraping(),
  stopChatScraping: async () => ({ messages: await bot.stopChatScraping() }),
  playAudio: () => bot.playAudio(),
  pauseAudio: () => bot.pauseAudio(),
};

process.on("message", async (msg) => {
  try {
    const result = await commands[msg.action](msg);
    process.send({ type: "ack", requestId: msg.requestId, result });
  } catch {
    process.send({ type: "error", requestId: msg.requestId });
  }
});

async function close() {
  const timeout = setTimeout(() => process.exit(1), 5000);
  timeout.unref();
  try {
    await bot.closeMeeting();
  } finally {
    process.exit(0);
  }
}
process.once("SIGTERM", close);
process.once("disconnect", close);
