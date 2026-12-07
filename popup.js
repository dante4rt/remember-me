const get = (id) => document.getElementById(id);
const reviewButton = get("review");
const noteInput = get("note");
const saveButton = get("save-note");
const saveLabel = get("save-label");
const noteFeedback = get("note-feedback");
const formatter = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "medium"
});

let currentVisit;
let activeTabId;
let savedNote = "";
let savingNote = false;

function showTime(id, timestamp) {
  get(id).dateTime = new Date(timestamp).toISOString();
  get(id).textContent = formatter.format(timestamp);
}

function showMessage(status, message) {
  get("status").textContent = status;
  get("message").textContent = message;
}

function render(visit) {
  currentVisit = visit;
  if (!visit) {
    showMessage("No website in this tab", "Open a website to check its visits.");
    return;
  }

  const seen = visit.previousAt != null;
  const reviewed = visit.reviewedAt != null;
  get("status").textContent = seen ? "Visited before" : "First recorded visit";
  get("status").dataset.visit = seen ? "seen" : "first";
  get("domain").textContent = visit.domain;
  get("domain-row").hidden = false;
  get("count").textContent = visit.visitCount.toLocaleString();

  get("previous-row").hidden = !seen;
  get("reviewed-row").hidden = !reviewed;
  if (seen) showTime("previous", visit.previousAt);
  if (reviewed) showTime("reviewed", visit.reviewedAt);
  showTime("current", visit.openedAt);

  const changed = Boolean(visit.previousTitle && visit.currentTitle && visit.previousTitle !== visit.currentTitle);
  const titles = get("titles");
  titles.hidden = !visit.currentTitle;
  titles.toggleAttribute("data-changed", changed);
  get("title-status").textContent = changed ? "Title changed" : "Page title";
  get("page-title").hidden = changed;
  get("page-title").textContent = visit.currentTitle;
  get("title-comparison").hidden = !changed;
  get("previous-title").textContent = visit.previousTitle;
  get("current-title").textContent = visit.currentTitle;

  const reviewLabel = reviewed ? "Remove review flag" : "Flag as reviewed";
  reviewButton.setAttribute("aria-label", reviewLabel);
  reviewButton.title = reviewLabel;
  reviewButton.toggleAttribute("data-reviewed", reviewed);
  get("visit-panel").hidden = false;
  get("note-form").hidden = false;
}

async function request(message) {
  const response = await chrome.runtime.sendMessage({ ...message, tabId: activeTabId });
  if (!response || response.error) throw new Error("Visit data unavailable");
  return response.visit;
}

reviewButton.addEventListener("click", async () => {
  if (reviewButton.getAttribute("aria-disabled") === "true") return;
  reviewButton.setAttribute("aria-disabled", "true");
  const feedback = get("feedback");
  feedback.classList.add("visually-hidden");
  feedback.textContent = "";

  try {
    const reviewed = currentVisit.reviewedAt == null;
    render(await request({
      type: "review",
      domain: currentVisit.domain,
      reviewed
    }));
    feedback.textContent = reviewed ? "Review flag added." : "Review flag removed.";
  } catch {
    feedback.textContent = "Could not update the flag. Reopen the popup and try again.";
    feedback.classList.remove("visually-hidden");
  } finally {
    reviewButton.removeAttribute("aria-disabled");
  }
});

function updateNoteButton() {
  const draft = noteInput.value.trim();
  const unchanged = draft === savedNote;
  const disabled = !savingNote && unchanged;
  if (disabled && document.activeElement === saveButton) noteInput.focus();
  saveButton.disabled = disabled;
  if (savingNote) {
    saveButton.setAttribute("aria-disabled", "true");
    saveLabel.textContent = "Saving…";
  } else {
    saveButton.removeAttribute("aria-disabled");
    const clearing = !draft && Boolean(savedNote);
    saveButton.toggleAttribute("data-clearing", clearing);
    saveLabel.textContent = clearing ? "Clear note" : "Save note";
  }
}

noteInput.addEventListener("input", () => {
  noteFeedback.textContent = "";
  updateNoteButton();
});

get("note-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const draft = noteInput.value.trim();
  if (savingNote || draft === savedNote || !currentVisit) return;
  savingNote = true;
  updateNoteButton();
  noteFeedback.textContent = "";
  try {
    const visit = await request({ type: "note", domain: currentVisit.domain, note: draft });
    savedNote = visit.note;
    if (noteInput.value.trim() === draft) {
      noteInput.value = savedNote;
      noteFeedback.textContent = savedNote ? "Note saved." : "Note cleared.";
    }
  } catch {
    noteFeedback.textContent = "Could not save the note. Try again or reopen the popup.";
  } finally {
    savingNote = false;
    updateNoteButton();
  }
});

async function start() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTabId = tab?.id;
    const visit = activeTabId == null ? null : await request({ type: "inspect" });
    savedNote = visit?.note ?? "";
    noteInput.value = savedNote;
    updateNoteButton();
    render(visit);
  } catch {
    showMessage("Could not check this site", "Reopen the popup to try again.");
  }
}

start();
