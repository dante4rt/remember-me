const get = (id) => document.getElementById(id);
const reviewButton = get("review");
const noteInput = get("note");
const saveButton = get("save-note");
const formatter = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "medium"
});

let currentVisit;
let activeTabId;

function showTime(id, timestamp) {
  get(id).dateTime = new Date(timestamp).toISOString();
  get(id).textContent = formatter.format(timestamp);
}

function showMessage(status, message) {
  get("status").textContent = status;
  get("message").textContent = message;
  get("message").hidden = false;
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
  get("domain").hidden = false;
  get("count").textContent = visit.visitCount.toLocaleString();

  get("previous-row").hidden = !seen;
  get("reviewed-row").hidden = !reviewed;
  if (seen) showTime("previous", visit.previousAt);
  if (reviewed) showTime("reviewed", visit.reviewedAt);
  showTime("current", visit.openedAt);

  const changed = Boolean(visit.previousTitle && visit.currentTitle && visit.previousTitle !== visit.currentTitle);
  get("titles").hidden = !visit.currentTitle;
  get("title-status").textContent = changed ? "Title changed" : "Page title";
  get("previous-title-row").hidden = !changed;
  get("previous-title").textContent = visit.previousTitle;
  get("current-title").textContent = visit.currentTitle;

  reviewButton.textContent = reviewed ? "Remove review flag" : "Flag as reviewed";
  reviewButton.toggleAttribute("data-reviewed", reviewed);
  get("details").hidden = false;
  get("actions").hidden = false;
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

get("note-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (saveButton.getAttribute("aria-disabled") === "true") return;
  saveButton.setAttribute("aria-disabled", "true");
  const feedback = get("note-feedback");
  const note = noteInput.value;
  feedback.textContent = "";

  try {
    const visit = await request({ type: "note", domain: currentVisit.domain, note });
    if (noteInput.value === note) noteInput.value = visit.note;
    feedback.textContent = visit.note ? "Note saved." : "Note cleared.";
  } catch {
    feedback.textContent = "Could not save the note. Try again.";
  } finally {
    saveButton.removeAttribute("aria-disabled");
  }
});

async function start() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTabId = tab?.id;
    const visit = activeTabId == null ? null : await request({ type: "inspect" });
    render(visit);
    if (visit) noteInput.value = visit.note;
  } catch {
    showMessage("Could not check this site", "Reopen the popup to try again.");
  }
}

start();
