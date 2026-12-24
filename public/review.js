const entries = [
  { at: 0, text: "Let’s wrap up the pilot review." },
  { at: 3.5, text: "We have two things to settle." },
  {
    at: 6,
    text: "We’ve decided to open the pilot on Friday, with twelve seats.",
    decision: "Open the twelve-seat pilot on Friday.",
  },
  {
    at: 12,
    text: "Maya will send the invitations by Thursday afternoon.",
    task: "Maya · Send invitations by Thursday afternoon.",
  },
  {
    at: 18,
    text: "I’ll check the signup page on Wednesday and report any problems.",
    task: "Speaker · Check signup on Wednesday and report problems.",
  },
];

const audio = document.querySelector("audio");
const status = document.querySelector("#status");
function link(entry, label) {
  const button = document.createElement("button");
  const time = document.createElement("time");
  time.textContent = "0:" + String(Math.floor(entry.at)).padStart(2, "0");
  button.append(time, label);
  button.onclick = async () => {
    if (!audio.src) {
      show(entry.at);
      return;
    }
    audio.currentTime = entry.at;
    try {
      await audio.play();
      status.textContent = "";
    } catch {
      status.textContent = "Playback unavailable. Check the audio controls.";
    }
  };
  return button;
}

const buttons = entries.map((entry) => {
  const button = link(entry, entry.text);
  document.querySelector("#transcript").append(button);
  if (entry.decision)
    document.querySelector("#decision").append(link(entry, entry.decision));
  if (entry.task)
    document.querySelector("#tasks").append(link(entry, entry.task));
  return button;
});
let seconds = 0;
let timer;
const play = document.querySelector("#play");
function show(value) {
  seconds = Math.min(24, value);
  document.querySelector("#clock").textContent =
    "0:" + String(Math.floor(seconds)).padStart(2, "0") + " / 0:24";
  if (seconds === 24) pause();
  const active = entries.findLastIndex((entry) => entry.at <= seconds);
  buttons.forEach((button, i) =>
    button.setAttribute("aria-current", i === active ? "time" : "false"),
  );
}
function pause() {
  clearInterval(timer);
  timer = null;
  play.textContent = "Play transcript";
}
play.onclick = () => {
  if (timer) return pause();
  if (seconds >= 24) show(0);
  play.textContent = "Pause transcript";
  timer = setInterval(() => show(seconds + 0.25), 250);
};
audio.ontimeupdate = () => show(audio.currentTime);
document.querySelector("#file").onchange = (event) => {
  const file = event.target.files[0];
  if (!file) return;
  pause();
  if (audio.src) URL.revokeObjectURL(audio.src);
  audio.src = URL.createObjectURL(file);
  audio.hidden = false;
  play.hidden = true;
  show(0);
};
show(0);
performance.mark("transcript-ready");
