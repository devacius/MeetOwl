import "dotenv/config";
import express from "express";
import { fileURLToPath } from "node:url";
import meetRoutes from "./routes/meetRoutes.js";
import { killAllMeetings } from "./services/parent.js";

export const app = express();
app.use(express.json({ limit: "16kb" }));
app.use("/api/meet", meetRoutes);
const publicDir = fileURLToPath(new URL("./public", import.meta.url));
for (const file of ["index.html", "review.js", "review.css"]) {
  app.get(
    file === "index.html" ? ["/", "/index.html"] : "/" + file,
    (_req, res) => res.sendFile(file, { root: publicDir }),
  );
}
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  res
    .status(err.status || 500)
    .json({
      error: err.type
        ? "Invalid request"
        : err.status
          ? err.message
          : "Meeting operation failed",
    });
});
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = app.listen(process.env.PORT || 5000);
  function stop() {
    killAllMeetings();
    server.close();
  }
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
