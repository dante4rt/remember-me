const INSTALL_TIME = "installedAt";
const X_PROFILE_TRACKING_START = "xProfileTrackingStartedAt";
const X_HOSTS = new Set(["x.com", "twitter.com", "mobile.twitter.com"]);
const X_RESERVED_PATHS = new Set([
  "about", "account", "bookmarks", "compose", "download", "explore", "hashtag",
  "home", "i", "intent", "jobs", "login", "logout", "messages", "notifications",
  "oauth", "privacy", "search", "sessions", "settings", "share", "signup", "tos"
]);
const DOMAIN_SCHEMA_VERSION = 2;
const NOTE_LIMIT = 500;
const TITLE_LIMIT = 300;
const domainKey = (domain) => `domain:${domain}`;
const tabKey = (tabId) => `tab:${tabId}`;

let pending = Promise.resolve();

function enqueue(task) {
  const result = pending.then(task);
  pending = result.catch((error) => console.error("Remember Me:", error));
  return result;
}

function visitTargetOf(value) {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || !["http:", "https:"].includes(url.protocol)) return null;
  const host = url.hostname.replace(/^www\./, "").replace(/\.$/, "");
  if (X_HOSTS.has(host)) {
    const handle = url.pathname.match(/^\/([a-z0-9_]{1,15})\/?$/i)?.[1].toLowerCase();
    if (handle && !X_RESERVED_PATHS.has(handle)) return `x.com/${handle}`;
  }
  return host;
}

async function trackingStart(key, fallback) {
  const { [key]: startedAt } = await chrome.storage.local.get(key);
  if (startedAt != null) return startedAt;

  await chrome.storage.local.set({ [key]: fallback });
  return fallback;
}

async function findOlderVisit(domain, before) {
  const profileHandle = domain.startsWith("x.com/") ? domain.slice("x.com/".length) : null;
  const matches = await chrome.history.search({
    text: profileHandle ?? domain,
    startTime: 0,
    ...(profileHandle ? {} : { endTime: before }),
    maxResults: 10000
  });
  let latest = null;

  for (const { url, lastVisitTime } of matches) {
    if (visitTargetOf(url) !== domain) continue;
    if (lastVisitTime < before) {
      latest = Math.max(latest ?? 0, lastVisitTime);
      continue;
    }

    // A matching page may also have been opened after the cutoff.
    const visits = await chrome.history.getVisits({ url });
    for (const { visitTime } of visits) {
      if (visitTime < before && visitTime > (latest ?? 0)) latest = visitTime;
    }
  }

  return latest;
}

async function updateBadge(tabId, visit, reviewedAt) {
  const badge = reviewedAt ? "FLAG" : visit?.previousAt != null ? "SEEN" : "";
  const label = reviewedAt ? "Flagged as reviewed" : badge ? "Visited before" : "Remember Me";
  try {
    if (badge) {
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#225746" });
    }
    await chrome.action.setBadgeText({ tabId, text: badge });
    await chrome.action.setTitle({ tabId, title: label });
  } catch (error) {
    // The tab can close while a history lookup is running.
    if (await chrome.tabs.get(tabId).catch(() => null)) throw error;
  }
}

async function openDomain(tabId, domain, documentId, now) {
  const tabStorageKey = tabKey(tabId);
  if (!domain) {
    await chrome.storage.session.remove(tabStorageKey);
    await updateBadge(tabId, null, null);
    return null;
  }

  const key = domainKey(domain);
  const { [key]: record } = await chrome.storage.local.get(key);
  const { [tabStorageKey]: current } = await chrome.storage.session.get(tabStorageKey);
  if (current?.domain === domain && record) {
    await updateBadge(tabId, current, record.reviewedAt);
    return describeVisit(current, record);
  }

  const trackingKey = domain.startsWith("x.com/") ? X_PROFILE_TRACKING_START : INSTALL_TIME;
  const previousAt = record
    ? record.lastOpenedAt
    : await findOlderVisit(domain, await trackingStart(trackingKey, now));

  const visitCount = (record?.visitCount ?? 0) + 1;
  const visit = {
    domain,
    documentId,
    openedAt: now,
    previousAt,
    previousTitle: record?.lastTitle ?? null,
    currentTitle: null,
    visitNumber: visitCount
  };
  const next = {
    schemaVersion: DOMAIN_SCHEMA_VERSION,
    firstRecordedAt: record?.firstRecordedAt ?? now,
    lastOpenedAt: now,
    lastTitle: null,
    visitCount,
    reviewedAt: record?.reviewedAt ?? null,
    note: record?.note ?? ""
  };

  await chrome.storage.local.set({ [key]: next });
  await chrome.storage.session.set({ [tabStorageKey]: visit });
  await updateBadge(tabId, visit, next.reviewedAt);
  return describeVisit(visit, next);
}

function describeVisit(visit, record) {
  return { ...visit, visitCount: record.visitCount, reviewedAt: record.reviewedAt, note: record.note };
}

function getMainFrame(tabId) {
  return chrome.webNavigation.getFrame({ tabId, frameId: 0 }).catch(() => null);
}

async function captureTitle(tabId, documentId) {
  const sessionKey = tabKey(tabId);
  const { [sessionKey]: visit } = await chrome.storage.session.get(sessionKey);
  if (!visit || visit.documentId !== documentId) return;

  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const frame = await getMainFrame(tabId);
  if (!tab || frame?.documentId !== documentId || tab.url !== frame.url ||
      visitTargetOf(frame.url) !== visit.domain) return;

  const title = tab.title?.trim();
  if (!title || title === tab.url || title === tab.url.replace(/^https?:\/\//, "")) return;
  const currentTitle = title.slice(0, TITLE_LIMIT);
  if (currentTitle === visit.currentTitle) return;

  const key = domainKey(visit.domain);
  const { [key]: record } = await chrome.storage.local.get(key);
  if (record?.visitCount === visit.visitNumber) {
    await chrome.storage.local.set({ [key]: { ...record, lastTitle: currentTitle } });
  }
  await chrome.storage.session.set({ [sessionKey]: { ...visit, currentTitle } });
  return currentTitle;
}

async function inspectTab(tabId) {
  const frame = await getMainFrame(tabId);
  const visit = await openDomain(tabId, visitTargetOf(frame?.url), frame?.documentId, Date.now());
  if (!visit || visit.currentTitle) return visit;

  // A tab already open when the extension was installed has no completion event.
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab?.status !== "complete") return visit;
  const title = await captureTitle(tabId, frame.documentId);
  return title ? { ...visit, currentTitle: title } : visit;
}

async function updateDomain(visit, message) {
  const key = domainKey(visit.domain);
  const { [key]: record } = await chrome.storage.local.get(key);
  if (message.type === "note") {
    const next = { ...record, note: message.note.trim() };
    await chrome.storage.local.set({ [key]: next });
    return describeVisit(visit, next);
  }

  const reviewedAt = message.reviewed ? (record.reviewedAt ?? Date.now()) : null;
  const next = { ...record, reviewedAt };
  await chrome.storage.local.set({ [key]: next });

  const tabVisits = await chrome.storage.session.get(null);
  await Promise.all(Object.entries(tabVisits).map(async ([key, current]) => {
    if (key.startsWith("tab:") && current.domain === visit.domain) {
      await updateBadge(Number(key.slice(4)), current, reviewedAt);
    }
  }));

  return describeVisit(visit, next);
}

chrome.runtime.onInstalled.addListener(() => {
  const now = Date.now();
  enqueue(async () => {
    await trackingStart(INSTALL_TIME, now);
    await trackingStart(X_PROFILE_TRACKING_START, now);
  });
});

chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, documentLifecycle, url, documentId }) => {
  if (frameId !== 0 || documentLifecycle !== "active" || tabId < 0) return;
  const now = Date.now();
  enqueue(() => openDomain(tabId, visitTargetOf(url), documentId, now));
});

chrome.webNavigation.onHistoryStateUpdated.addListener(({ tabId, frameId, documentLifecycle, url, documentId }) => {
  if (frameId !== 0 || documentLifecycle !== "active" || tabId < 0) return;
  const target = visitTargetOf(url);
  if (!target || (!target.startsWith("x.com/") && !X_HOSTS.has(target))) return;
  const now = Date.now();
  enqueue(() => openDomain(tabId, target, documentId, now));
});

chrome.webNavigation.onCompleted.addListener(({ tabId, frameId, documentLifecycle, documentId }) => {
  if (frameId === 0 && documentLifecycle === "active" && tabId >= 0) {
    enqueue(() => captureTitle(tabId, documentId));
  }
});

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.title == null && change.status !== "complete") return;
  enqueue(async () => {
    const frame = await getMainFrame(tabId);
    if (frame) await captureTitle(tabId, frame.documentId);
  });
});

chrome.tabs.onReplaced.addListener((tabId) => enqueue(() => inspectTab(tabId)));
chrome.tabs.onRemoved.addListener((tabId) => {
  enqueue(() => chrome.storage.session.remove(tabKey(tabId)));
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.url !== chrome.runtime.getURL("popup.html")) return;
  if (!["inspect", "review", "note"].includes(message?.type) || !Number.isInteger(message.tabId)) return;
  if (message.type === "note" && (typeof message.note !== "string" || message.note.length > NOTE_LIMIT)) return;

  enqueue(async () => {
    const visit = await inspectTab(message.tabId);
    if (message.type === "inspect") return visit;
    if (visit?.domain !== message.domain) throw new Error("The active page changed.");
    return updateDomain(visit, message);
  }).then(
    (visit) => respond({ visit }),
    () => respond({ error: true })
  );
  return true;
});
