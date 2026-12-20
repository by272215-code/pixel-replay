"use strict";

const STORAGE_KEY = "cadence-lock-profile-v1";
const REQUIRED_ATTEMPTS = 3;
const MIN_PASSPHRASE_LENGTH = 6;
const MAX_BAR_MS = 600;

const profileStatus = document.getElementById("profileStatus");
const enrollForm = document.getElementById("enrollForm");
const enrollInput = document.getElementById("enrollInput");
const enrollProgress = document.getElementById("enrollProgress");
const enrollMessage = document.getElementById("enrollMessage");
const dots = document.querySelectorAll(".dot");

const verifyForm = document.getElementById("verifyForm");
const verifyInput = document.getElementById("verifyInput");
const verifyBtn = document.getElementById("verifyBtn");
const verifyResult = document.getElementById("verifyResult");
const toleranceRange = document.getElementById("toleranceRange");
const toleranceValue = document.getElementById("toleranceValue");
const requiredScore = document.getElementById("requiredScore");
const scoreValue = document.getElementById("scoreValue");
const scoreFill = document.getElementById("scoreFill");
const cadenceBars = document.getElementById("cadenceBars");

let profile = loadProfile();
let enrollmentAttempts = [];
const enrollTracker = { timestamps: [] };
const verifyTracker = { timestamps: [] };

function loadProfile() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function getIntervals(timestamps) {
  const deltas = [];
  for (let i = 1; i < timestamps.length; i++) {
    deltas.push(timestamps[i] - timestamps[i - 1]);
  }
  return deltas;
}

function averageIntervals(attempts) {
  const count = attempts[0].intervals.length;
  const averages = [];
  for (let i = 0; i < count; i++) {
    let sum = 0;
    attempts.forEach(function (attempt) { sum += attempt.intervals[i]; });
    averages.push(Math.round((sum / attempts.length) * 10) / 10);
  }
  return averages;
}

function scoreAttempt(expected, actual) {
  if (!expected.length || expected.length !== actual.length) return 0;
  let total = 0;
  for (let i = 0; i < expected.length; i++) {
    const deviation = Math.abs(actual[i] - expected[i]) / expected[i];
    total += Math.max(0, 100 * (1 - deviation));
  }
  return Math.round((total / expected.length) * 10) / 10;
}

function createTypingTracker(input, tracker, onUpdate, onWarning) {
  input.addEventListener("keydown", function (event) {
    if (event.repeat) {
      event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      if (event.key.toLowerCase() === "v") event.preventDefault();
      return;
    }
    if (event.key === "Backspace") {
      tracker.timestamps.pop();
      return;
    }
    if (["Delete", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      return;
    }
    if (event.key.length === 1) {
      tracker.timestamps.push(performance.now());
    }
  });

  input.addEventListener("input", function () {
    while (tracker.timestamps.length < input.value.length) {
      tracker.timestamps.push(performance.now());
    }
    if (tracker.timestamps.length > input.value.length) {
      tracker.timestamps.length = input.value.length;
    }
    onUpdate();
  });

  ["paste", "drop"].forEach(function (type) {
    input.addEventListener(type, function (event) {
      event.preventDefault();
      onWarning("Pasting is blocked. Please type the passphrase yourself.");
    });
  });
}

function clearField(input, tracker) {
  input.value = "";
  tracker.timestamps = [];
  input.focus();
}

function showMessage(element, text, isOk) {
  element.textContent = text;
  element.className = "message " + (isOk ? "ok" : "bad");
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, function (ch) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
  });
}

function displayChar(ch) {
  return ch === " " ? "␣" : escapeHtml(ch);
}

function barWidth(ms) {
  return Math.min(100, (ms / MAX_BAR_MS) * 100);
}

function renderCadenceBars() {
  if (!profile) {
    cadenceBars.innerHTML = '<p class="empty">Enroll a profile first. Your expected vs actual timing bars will appear here while you type.</p>';
    return;
  }
  const actual = getIntervals(verifyTracker.timestamps);
  const tolerance = Number(toleranceRange.value) / 100;
  let html = "";
  profile.intervals.forEach(function (expected, i) {
    const pair = displayChar(profile.passphrase[i]) + " → " + displayChar(profile.passphrase[i + 1]);
    const hasActual = i < actual.length;
    let actualClass = "actual-waiting";
    let actualText = "waiting...";
    if (hasActual) {
      const deviation = Math.abs(actual[i] - expected) / expected;
      actualClass = deviation <= tolerance ? "actual-match" : "actual-mismatch";
      actualText = "Actual " + Math.round(actual[i]) + " ms";
    }
    html +=
      '<div class="bar-row">' +
        "<span>" + pair + "</span>" +
        "<span>" +
          '<span class="track" style="display:block"><span class="fill expected" style="display:block;width:' + barWidth(expected) + '%"></span></span>' +
          '<span class="track" style="display:block"><span class="fill ' + actualClass + '" style="display:block;width:' + (hasActual ? barWidth(actual[i]) : 0) + '%"></span></span>' +
        "</span>" +
        '<span class="bar-values">Expected ' + Math.round(expected) + " ms<br>" + actualText + "</span>" +
      "</div>";
  });
  cadenceBars.innerHTML = html;
}

function updateProfileUI() {
  const filled = enrollmentAttempts.length || (profile ? REQUIRED_ATTEMPTS : 0);
  dots.forEach(function (dot, i) {
    dot.classList.toggle("filled", i < filled);
  });
  enrollProgress.textContent = profile && !enrollmentAttempts.length
    ? "Profile enrolled. Type 3 times again to re-enroll."
    : "Attempt " + (enrollmentAttempts.length + 1) + " of " + REQUIRED_ATTEMPTS;

  if (profile) {
    profileStatus.textContent = "Rhythm profile enrolled for a " + profile.passphrase.length +
      "-character passphrase. You can unlock now.";
    verifyInput.disabled = false;
    verifyBtn.disabled = false;
  } else {
    profileStatus.textContent = "No rhythm profile enrolled yet.";
    verifyInput.disabled = true;
    verifyBtn.disabled = true;
  }
  renderCadenceBars();
}

enrollForm.addEventListener("submit", function (event) {
  event.preventDefault();
  const passphrase = enrollInput.value;
  const intervals = getIntervals(enrollTracker.timestamps);

  if (passphrase.trim().length < MIN_PASSPHRASE_LENGTH) {
    showMessage(enrollMessage, "Passphrase must be at least " + MIN_PASSPHRASE_LENGTH + " characters.", false);
    return;
  }
  if (intervals.length !== passphrase.length - 1) {
    showMessage(enrollMessage, "Typing data is out of sync. Clear the field and type again.", false);
    return;
  }
  if (enrollmentAttempts.length && passphrase !== enrollmentAttempts[0].passphrase) {
    clearField(enrollInput, enrollTracker);
    showMessage(enrollMessage, "Passphrase does not match attempt 1. Type the same passphrase again.", false);
    return;
  }

  enrollmentAttempts.push({ passphrase: passphrase, intervals: intervals });
  clearField(enrollInput, enrollTracker);

  if (enrollmentAttempts.length < REQUIRED_ATTEMPTS) {
    showMessage(enrollMessage, "Attempt " + enrollmentAttempts.length + " saved. Type it again in the same rhythm.", true);
    updateProfileUI();
    return;
  }

  profile = {
    passphrase: passphrase,
    intervals: averageIntervals(enrollmentAttempts),
    enrolledAt: new Date().toISOString()
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  enrollmentAttempts = [];
  showMessage(enrollMessage, "Enrollment complete. Your average typing rhythm is saved in localStorage.", true);
  updateProfileUI();
  verifyInput.focus();
});

verifyForm.addEventListener("submit", function (event) {
  event.preventDefault();
  if (!profile) return;

  const passphrase = verifyInput.value;
  const actual = getIntervals(verifyTracker.timestamps);
  const tolerance = Number(toleranceRange.value);
  const needed = 100 - tolerance;

  if (passphrase !== profile.passphrase) {
    scoreValue.textContent = "0%";
    scoreFill.style.width = "0%";
    scoreFill.className = "denied";
    showMessage(verifyResult, "ACCESS DENIED - passphrase does not match the enrolled passphrase.", false);
    renderCadenceBars();
    return;
  }

  const score = scoreAttempt(profile.intervals, actual);
  const granted = score >= needed;
  scoreValue.textContent = score + "%";
  scoreFill.style.width = score + "%";
  scoreFill.className = granted ? "granted" : "denied";
  showMessage(
    verifyResult,
    granted
      ? "ACCESS GRANTED - rhythm matched with " + score + "% similarity."
      : "ACCESS DENIED - rhythm score " + score + "% is below the required " + needed + "%. Try again or increase tolerance.",
    granted
  );
  renderCadenceBars();
});

toleranceRange.addEventListener("input", function () {
  toleranceValue.textContent = toleranceRange.value + "%";
  requiredScore.textContent = (100 - Number(toleranceRange.value)) + "%";
  renderCadenceBars();
});

document.getElementById("clearEnrollBtn").addEventListener("click", function () {
  clearField(enrollInput, enrollTracker);
});

document.getElementById("clearVerifyBtn").addEventListener("click", function () {
  clearField(verifyInput, verifyTracker);
  renderCadenceBars();
});

document.getElementById("resetProfileBtn").addEventListener("click", function () {
  localStorage.removeItem(STORAGE_KEY);
  profile = null;
  enrollmentAttempts = [];
  clearField(enrollInput, enrollTracker);
  verifyInput.value = "";
  verifyTracker.timestamps = [];
  scoreValue.textContent = "--";
  scoreFill.style.width = "0%";
  scoreFill.className = "";
  verifyResult.textContent = "";
  showMessage(enrollMessage, "Saved profile deleted. Enroll again to continue.", true);
  updateProfileUI();
});

createTypingTracker(enrollInput, enrollTracker, function () {}, function (text) {
  showMessage(enrollMessage, text, false);
});

createTypingTracker(verifyInput, verifyTracker, renderCadenceBars, function (text) {
  showMessage(verifyResult, text, false);
});

updateProfileUI();