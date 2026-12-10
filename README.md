# Remember Me

Remember Me is a Chrome extension that shows whether you opened a domain or X profile before. It records visits automatically. Open the popup to see the previous visit's date and time in your local time zone.

## Install

Use Chrome 123 or later.

1. Download the repository from **Code** → **Download ZIP**.
2. Extract the ZIP file.
3. Open `chrome://extensions` in Chrome.
4. Turn on **Developer mode**.
5. Click **Load unpacked**.
6. Select the extracted folder that contains `manifest.json`.
7. Open Chrome's **Extensions** menu.
8. Pin **Remember Me**.

## Read the toolbar badge

```mermaid
flowchart TD
    A["Open a website or X profile"] --> B{"Did you flag it?"}
    B -->|Yes| C["FLAG"]
    B -->|No| D{"Is there a previous visit?"}
    D -->|Yes| E["SEEN"]
    D -->|No| F["No badge"]
```

- **SEEN** means the extension found a previous visit. Click the extension to see when.
- **FLAG** means you marked the domain or X profile as reviewed. Click **Flag as reviewed** to add the flag. Click **Remove review flag** to clear it. The popup shows the time you added the flag.

## Use the popup

- **Recorded visits** counts visits from version 1.1 onward. Earlier visits can still appear as **Previous visit**.
- **Title changed** shows both titles when the pages that started your current and previous visits have different titles. A title change is a clue that the page changed.
- Enter a **Private note** and click **Save note**. To remove it, clear the field and click **Save note**. Changing the review flag leaves the note in place.

## What counts as a visit

- `example.com` and `www.example.com` share a record. Other subdomains have separate records.
- The extension ignores the path, query string, port, and HTTP or HTTPS scheme when it matches a domain.
- Refreshing or opening another page on the same domain in one tab keeps the current visit. Returning from another domain or opening the domain in a new tab starts a new visit.
- Each X profile has its own visit record, review flag, and private note. For example, `x.com/mutationcode` and `twitter.com/MutationCode` share a profile record, while posts and the home feed count toward the domain record.
- When the extension first records a domain or X profile, it checks for visits that Chrome still has from before tracking began. If it finds none, the popup shows **First recorded visit**.

## Data and permissions

| Permission | Use |
| --- | --- |
| `history` | Find visits from before installation in Chrome history. |
| `webNavigation` | Detect when a tab opens an HTTP or HTTPS page. |
| `tabs` | Read page titles for the title comparison. |
| `storage` | Store domain names, visit times, counts, titles, flags, and notes in this Chrome profile. |

The extension sends no data to a server. It is disabled in Incognito. To delete its records, remove the extension from Chrome. Clearing Chrome history leaves the extension's records in place.

## License

[MIT](LICENSE)

The popup uses [Solar Linear icons](https://icon-sets.iconify.design/solar/) by 480 Design under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The popup embeds the icons at 16 px.
