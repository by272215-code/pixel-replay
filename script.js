"use strict";

const SIZE = 16;
const CELL_COUNT = SIZE * SIZE;
const EMPTY = "#ffffff";
const STORAGE_KEY = "pixel-replay-state-v1";
const BASE_REPLAY_DELAY = 140;

const grid = document.getElementById("grid");
const palette = document.getElementById("palette");
const customColor = document.getElementById("customColor");
const undoBtn = document.getElementById("undoBtn");
const redoBtn = document.getElementById("redoBtn");
const replayBtn = document.getElementById("replayBtn");
const stopReplayBtn = document.getElementById("stopReplayBtn");
const speedSelect = document.getElementById("speedSelect");
const clearBtn = document.getElementById("clearBtn");
const exportBtn = document.getElementById("exportBtn");
const sampleBtn = document.getElementById("sampleBtn");
const gridToggle = document.getElementById("gridToggle");
const statusText = document.getElementById("statusText");
const historyText = document.getElementById("historyText");
const replayProgress = document.getElementById("replayProgress");
const toolButtons = document.querySelectorAll(".tool-btn");

let board = new Array(CELL_COUNT).fill(EMPTY);
let undoStack = [];
let redoStack = [];
let replayLog = [];

let currentTool = "brush";
let currentColor = "#ff4b3e";
let isPainting = false;
let strokeColor = currentColor;
let currentStroke = null;

let isReplaying = false;
let replayTimer = null;
let replaySnapshot = [];
let replayIndex = 0;

const cells = [];
for (let i = 0; i < CELL_COUNT; i++) {
  const cell = document.createElement("div");
  cell.className = "cell";
  cell.dataset.index = i;
  grid.appendChild(cell);
  cells.push(cell);
}

function renderCell(index) {
  cells[index].style.background = board[index];
}

function renderBoard() {
  for (let i = 0; i < CELL_COUNT; i++) renderCell(i);
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      board: board,
      undoStack: undoStack,
      redoStack: redoStack,
      replayLog: replayLog
    }));
  } catch (error) {
    statusText.textContent = "Could not save to localStorage.";
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (Array.isArray(saved.board) && saved.board.length === CELL_COUNT) {
      board = saved.board;
    }
    if (Array.isArray(saved.undoStack)) undoStack = saved.undoStack;
    if (Array.isArray(saved.redoStack)) redoStack = saved.redoStack;
    if (Array.isArray(saved.replayLog)) {
      replayLog = saved.replayLog;
    } else {
      replayLog = undoStack.flatMap(function (action) { return action.changes; });
    }
  } catch (error) {
    board = new Array(CELL_COUNT).fill(EMPTY);
  }
}

function updateUI() {
  undoBtn.disabled = isReplaying || undoStack.length === 0;
  redoBtn.disabled = isReplaying || redoStack.length === 0;
  replayBtn.disabled = isReplaying || replayLog.length === 0;
  stopReplayBtn.disabled = !isReplaying;
  clearBtn.disabled = isReplaying;
  exportBtn.disabled = isReplaying;
  sampleBtn.disabled = isReplaying;
  customColor.disabled = isReplaying;
  gridToggle.disabled = isReplaying;
  toolButtons.forEach(function (btn) { btn.disabled = isReplaying; });
  palette.querySelectorAll(".swatch").forEach(function (btn) { btn.disabled = isReplaying; });

  const painted = board.filter(function (color) { return color !== EMPTY; }).length;
  historyText.textContent = "Actions in history: " + undoStack.length +
    " | Painted cells: " + painted + " / " + CELL_COUNT;
}

function recordAction(action) {
  undoStack.push(action);
  redoStack = [];
  action.changes.forEach(function (change) { replayLog.push(change); });
  saveState();
  updateUI();
}

function applyChanges(changes, useNext) {
  changes.forEach(function (change) {
    board[change.index] = useNext ? change.next : change.prev;
    renderCell(change.index);
  });
}

function undo() {
  if (isReplaying || undoStack.length === 0) return;
  const action = undoStack.pop();
  applyChanges(action.changes.slice().reverse(), false);
  redoStack.push(action);
  replayLog.length = Math.max(0, replayLog.length - action.changes.length);
  saveState();
  updateUI();
  statusText.textContent = "Undid the last " + action.type + ".";
}

function redo() {
  if (isReplaying || redoStack.length === 0) return;
  const action = redoStack.pop();
  applyChanges(action.changes, true);
  undoStack.push(action);
  action.changes.forEach(function (change) { replayLog.push(change); });
  saveState();
  updateUI();
  statusText.textContent = "Redid the " + action.type + ".";
}

function paintCell(index, color) {
  if (board[index] === color) return;
  if (currentStroke) {
    if (!currentStroke.has(index)) {
      currentStroke.set(index, { index: index, prev: board[index], next: color });
    } else {
      currentStroke.get(index).next = color;
    }
  }
  board[index] = color;
  renderCell(index);
}

function finishStroke() {
  if (!isPainting) return;
  isPainting = false;
  const changes = Array.from(currentStroke.values()).filter(function (change) {
    return change.prev !== change.next;
  });
  currentStroke = null;
  if (changes.length > 0) {
    recordAction({ type: "stroke", changes: changes });
    statusText.textContent = "Painted " + changes.length + " cell(s) in one stroke.";
  }
}

function floodFill(startIndex) {
  const target = board[startIndex];
  const replacement = currentColor;
  if (target === replacement) return;

  const visited = new Set();
  const queue = [startIndex];
  const region = [];

  while (queue.length > 0) {
    const index = queue.pop();
    if (visited.has(index) || board[index] !== target) continue;
    visited.add(index);
    region.push(index);
    const row = Math.floor(index / SIZE);
    const col = index % SIZE;
    if (row > 0) queue.push(index - SIZE);
    if (row < SIZE - 1) queue.push(index + SIZE);
    if (col > 0) queue.push(index - 1);
    if (col < SIZE - 1) queue.push(index + 1);
  }

  const changes = region.map(function (index) {
    return { index: index, prev: target, next: replacement };
  });
  applyChanges(changes, true);
  recordAction({ type: "fill", changes: changes });
  statusText.textContent = "Bucket filled " + changes.length + " cell(s).";
}

function clearBoard() {
  if (isReplaying) return;
  const changes = [];
  board.forEach(function (color, index) {
    if (color !== EMPTY) changes.push({ index: index, prev: color, next: EMPTY });
  });
  if (changes.length === 0) {
    statusText.textContent = "The board is already blank.";
    return;
  }
  applyChanges(changes, true);
  recordAction({ type: "clear", changes: changes });
  statusText.textContent = "Board cleared. Press Undo to bring the artwork back.";
}

function loadSample() {
  if (isReplaying) return;
  const pattern = [
    "................",
    "...RRR....RRR...",
    "..RPPPR..RPPPR..",
    ".RPPPPPRRPPPPPR.",
    ".RPWPPPPPPPPPPR.",
    ".RPPPPPPPPPPPPR.",
    "..RPPPPPPPPPPR..",
    "...RPPPPPPPPR...",
    "....RPPPPPPR....",
    ".....RPPPPR.....",
    "......RPPR......",
    ".......RR.......",
    "................",
    "................",
    "................",
    "................"
  ];
  const colors = { R: "#ff4b3e", P: "#ff70a6", W: "#ffffff" };
  const target = new Array(CELL_COUNT).fill(EMPTY);
  pattern.forEach(function (rowText, row) {
    rowText.split("").forEach(function (ch, col) {
      if (colors[ch]) target[row * SIZE + col] = colors[ch];
    });
  });
  const changes = [];
  target.forEach(function (color, index) {
    if (board[index] !== color) {
      changes.push({ index: index, prev: board[index], next: color });
    }
  });
  if (changes.length === 0) {
    statusText.textContent = "The sample artwork is already on the board.";
    return;
  }
  applyChanges(changes, true);
  recordAction({ type: "sample", changes: changes });
  statusText.textContent = "Sample loaded. Press Replay to watch it redraw.";
}

function exportPng() {
  if (isReplaying) return;
  const scale = 32;
  const canvas = document.createElement("canvas");
  canvas.width = SIZE * scale;
  canvas.height = SIZE * scale;
  const ctx = canvas.getContext("2d");
  board.forEach(function (color, index) {
    const row = Math.floor(index / SIZE);
    const col = index % SIZE;
    ctx.fillStyle = color;
    ctx.fillRect(col * scale, row * scale, scale, scale);
  });
  const link = document.createElement("a");
  link.download = "pixel-art.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
  statusText.textContent = "Exported pixel-art.png.";
}

function scheduleReplayStep() {
  const delay = BASE_REPLAY_DELAY / Number(speedSelect.value);
  replayTimer = setTimeout(replayStep, delay);
}

function replayStep() {
  if (!isReplaying) return;
  if (replayIndex >= replaySnapshot.length) {
    endReplay("Replay finished. Your artwork is back on the board.");
    return;
  }
  const change = replaySnapshot[replayIndex];
  cells[change.index].style.background = change.next;
  replayIndex++;
  replayProgress.style.width = (replayIndex / replaySnapshot.length * 100) + "%";
  statusText.textContent = "Replaying cell " + replayIndex + " of " + replaySnapshot.length + "...";
  scheduleReplayStep();
}

function startReplay() {
  if (isReplaying || replayLog.length === 0) return;
  isReplaying = true;
  replaySnapshot = replayLog.slice();
  replayIndex = 0;
  cells.forEach(function (cell) { cell.style.background = EMPTY; });
  replayProgress.style.width = "0%";
  grid.classList.add("replaying");
  updateUI();
  statusText.textContent = "Replay started. Editing is disabled until it finishes.";
  scheduleReplayStep();
}

function endReplay(message) {
  clearTimeout(replayTimer);
  replayTimer = null;
  isReplaying = false;
  grid.classList.remove("replaying");
  renderBoard();
  replayProgress.style.width = "0%";
  updateUI();
  statusText.textContent = message;
}

function setTool(tool) {
  currentTool = tool;
  toolButtons.forEach(function (btn) {
    btn.classList.toggle("active", btn.dataset.tool === tool);
  });
  statusText.textContent = tool === "brush" ? "Brush selected."
    : tool === "eraser" ? "Eraser selected."
    : "Bucket selected. Click an area to flood fill it.";
}

function cellFromEvent(event) {
  const cell = event.target.closest(".cell");
  return cell ? Number(cell.dataset.index) : null;
}

grid.addEventListener("pointerdown", function (event) {
  if (isReplaying) return;
  if (event.button !== 0 && event.button !== 2) return;
  const index = cellFromEvent(event);
  if (index === null) return;
  event.preventDefault();

  if (currentTool === "bucket" && event.button === 0) {
    floodFill(index);
    return;
  }
  isPainting = true;
  currentStroke = new Map();
  strokeColor = (currentTool === "eraser" || event.button === 2) ? EMPTY : currentColor;
  paintCell(index, strokeColor);
});

grid.addEventListener("pointermove", function (event) {
  if (!isPainting || isReplaying) return;
  const index = cellFromEvent(event);
  if (index !== null) paintCell(index, strokeColor);
});

window.addEventListener("pointerup", finishStroke);
window.addEventListener("pointercancel", finishStroke);
grid.addEventListener("contextmenu", function (event) { event.preventDefault(); });

palette.addEventListener("click", function (event) {
  const swatch = event.target.closest(".swatch");
  if (!swatch || isReplaying) return;
  currentColor = swatch.dataset.color;
  palette.querySelectorAll(".swatch").forEach(function (btn) {
    btn.classList.toggle("active", btn === swatch);
  });
  setTool("brush");
  statusText.textContent = "Color " + currentColor + " selected.";
});

customColor.addEventListener("input", function () {
  currentColor = customColor.value;
  palette.querySelectorAll(".swatch").forEach(function (btn) {
    btn.classList.remove("active");
  });
  setTool("brush");
});

toolButtons.forEach(function (btn) {
  btn.addEventListener("click", function () { setTool(btn.dataset.tool); });
});

undoBtn.addEventListener("click", undo);
redoBtn.addEventListener("click", redo);
replayBtn.addEventListener("click", startReplay);
stopReplayBtn.addEventListener("click", function () {
  if (isReplaying) endReplay("Replay stopped. Your artwork is restored.");
});
clearBtn.addEventListener("click", clearBoard);
exportBtn.addEventListener("click", exportPng);
sampleBtn.addEventListener("click", loadSample);
gridToggle.addEventListener("change", function () {
  grid.classList.toggle("no-lines", !gridToggle.checked);
});

document.addEventListener("keydown", function (event) {
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && key === "z" && !event.shiftKey) {
    event.preventDefault();
    undo();
  } else if ((event.ctrlKey || event.metaKey) && (key === "y" || (key === "z" && event.shiftKey))) {
    event.preventDefault();
    redo();
  } else if (!event.ctrlKey && !event.metaKey && !isReplaying &&
             !["INPUT", "SELECT", "TEXTAREA"].includes(event.target.tagName)) {
    if (key === "b") setTool("brush");
    if (key === "e") setTool("eraser");
    if (key === "g") setTool("bucket");
  }
});

loadState();
renderBoard();
updateUI();
if (replayLog.length > 0) {
  statusText.textContent = "Welcome back. Your saved artwork was restored from localStorage.";
}
