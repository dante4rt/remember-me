const INSTALL_TIME = "installedAt";
const domainKey = (domain) => `domain:${domain}`;
const tabKey = (tabId) => `tab:${tabId}`;

let pending = Promise.resolve();

function enqueue(task) {
  const result = pending.then(task);
  pending = result.catch((error) => console.error("Remember Me:", error));
  return result;
}

function domainOf(value) {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || !["http:", "https:"].includes(url.protocol)) return null;
  return url.hostname.replace(/^www\./, "").replace(/\.$/, "");
}

async function installTime(fallback = Date.now()) {
  const { installedAt } = await chrome.storage.local.get(INSTALL_TIME);
  if (installedAt != null) return installedAt;

  await chrome.storage.local.set({ [INSTALL_TIME]: fallback });
  return fallback;
}

async function findOlderVisit(domain, before) {
  const matches = await chrome.history.search({
    text: domain,
    startTime: 0,
    endTime: before,
    maxResults: 10000
  });
  let latest = null;

  for (const { url, lastVisitTime } of matches) {
    if (domainOf(url) !== domain) continue;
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

async function openDomain(tabId, domain, now) {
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
    return { ...current, reviewedAt: record.reviewedAt };
  }

  const previousAt = record
    ? record.lastOpenedAt
    : await findOlderVisit(domain, await installTime(now));

  const visit = { domain, openedAt: now, previousAt };
  const reviewedAt = record?.reviewedAt ?? null;

  await chrome.storage.local.set({
    [key]: { lastOpenedAt: now, reviewedAt }
  });
  await chrome.storage.session.set({ [tabStorageKey]: visit });
  await updateBadge(tabId, visit, reviewedAt);
  return { ...visit, reviewedAt };
}

async function inspectTab(tabId) {
  const frame = await chrome.webNavigation.getFrame({ tabId, frameId: 0 }).catch(() => null);
  return openDomain(tabId, domainOf(frame?.url), Date.now());
}

async function setReviewed(visit, reviewed) {
  const key = domainKey(visit.domain);
  const { [key]: record } = await chrome.storage.local.get(key);
  const reviewedAt = reviewed ? (record.reviewedAt ?? Date.now()) : null;
  await chrome.storage.local.set({ [key]: { ...record, reviewedAt } });

  const tabVisits = await chrome.storage.session.get(null);
  await Promise.all(Object.entries(tabVisits).map(async ([key, current]) => {
    if (key.startsWith("tab:") && current.domain === visit.domain) {
      await updateBadge(Number(key.slice(4)), current, reviewedAt);
    }
  }));

  return { ...visit, reviewedAt };
}

chrome.runtime.onInstalled.addListener(() => enqueue(() => installTime()));

chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, documentLifecycle, url }) => {
  if (frameId !== 0 || documentLifecycle !== "active" || tabId < 0) return;
  const now = Date.now();
  enqueue(() => openDomain(tabId, domainOf(url), now));
});

chrome.tabs.onReplaced.addListener((tabId) => enqueue(() => inspectTab(tabId)));
chrome.tabs.onRemoved.addListener((tabId) => {
  enqueue(() => chrome.storage.session.remove(tabKey(tabId)));
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.url !== chrome.runtime.getURL("popup.html")) return;
  if (!["inspect", "review"].includes(message?.type) || !Number.isInteger(message.tabId)) return;

  enqueue(async () => {
    const visit = await inspectTab(message.tabId);
    if (message.type === "inspect") return visit;
    if (visit?.domain !== message.domain) throw new Error("The active page changed.");
    return setReviewed(visit, message.reviewed);
  }).then(
    (visit) => respond({ visit }),
    () => respond({ error: true })
  );
  return true;
});
