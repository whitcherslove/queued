/** What's new — one entry per version, newest first. Shown once after an update (only the entries you haven't seen). */
export const APP_VERSION = '4.37';
export interface ChangeItem { icon: string; title: string; text: string }
export interface ChangeEntry { version: string; title: string; items: ChangeItem[] }

export const CHANGELOG: ChangeEntry[] = [
  {
    version: '4.37',
    title: 'The whole series',
    items: [
      { icon: '🏁', title: 'Your verdict on the whole show', text: 'Finished a show that has ended? Your My take now joins the last season’s post — in the feed and in Telegram: “finished · Season 4 — and the whole series”, with both ratings. The Telegram picture shows the series rating.' },
      { icon: '🔎', title: 'Search without repeats', text: 'Books you already have no longer show up again in search results, and tapping something you have opens its card.' }
    ]
  },
  {
    version: '4.36',
    title: 'Snappier',
    items: [
      { icon: '⚡', title: 'Opens at once', text: 'Queued now opens on what you saw last time and freshens it up in the background — no waiting on an empty screen.' },
      { icon: '📺', title: 'Show cards in one go', text: 'A show’s card appears whole, like a movie’s, instead of filling in bit by bit. Switches and ratings in cards change the moment you tap them.' },
      { icon: '🔄', title: '“Update the info” says what it found', text: 'In Edit details it now refreshes the card and tells you what it got — Metascore and IMDb for movies and shows, Metascore and play time for games, rating and pages for books — or that the sites don’t have them yet. A failed check never wipes what was there.' },
      { icon: '📚', title: 'Tidier cover picker', text: 'Book covers are filtered by where they come from (Hardcover, Google Books, Open Library); the year and language are on each cover. Backgrounds show whole while you choose.' }
    ]
  },
  {
    version: '4.35',
    title: 'Tidier settings',
    items: [
      { icon: '⚙️', title: 'Settings in groups', text: 'Your profile is now a short list in groups — look, lists and Home, AI helpers, accounts, your data, help. Each opens its own page; nothing you set has changed.' },
      { icon: '🪪', title: 'Your name in one place', text: 'Tap your name at the top of the profile to change your photo, name and @handle. On Friends it’s one line with Edit.' }
    ]
  },
  {
    version: '4.34',
    title: 'Steam Deck settings',
    items: [
      { icon: '🎮', title: '60, 40 or 30 FPS?', text: 'On by default (your profile has the switch, and LCD or OLED if you like). In the card of a game you play on Steam Deck, one button tells you which frame rate holds steady — tap 60, 40 or 30 to see the settings for it, in the game and in the Deck’s quick menu.' }
    ]
  },
  {
    version: '4.33',
    title: 'Content check for books',
    items: [
      { icon: '🔞', title: 'What’s in a book', text: 'Turn on “Content check for books” in your profile. A button in the book’s card asks the AI about sex scenes (none, not described, explicit) and other heavy content. Books with sex scenes get an 18+ or 16+ mark in your lists.' }
    ]
  },
  {
    version: '4.32',
    title: 'Seasons, once',
    items: [
      { icon: '📺', title: 'One season, one post', text: 'Finishing a season makes one journal entry and one post in the feed — however many times or places you tap. The feed now talks about seasons only; your overall take on a show stays in its card.' },
      { icon: '⭐', title: 'Rate the season you just finished', text: 'The last episode takes you to that season’s rating. Rating a season you’re in the middle of finishes it.' }
    ]
  },
  {
    version: '4.31',
    title: 'Your year, wrapped',
    items: [
      { icon: '🎁', title: '2026 wrapped', text: 'Your year as stories: hours, the best movie, show, game and book of the year, your 10 out of 10s, records, the backlog, you vs the critics — and who you were this year. On Home through January, and in Stats any time.' },
      { icon: '🔮', title: 'The AI judges your year', text: 'A one-line verdict, a little roast and three predictions for next year.' },
      { icon: '🖼', title: 'A card to share', text: 'The last story makes a picture — story or square — to send anywhere.' },
      { icon: '📺', title: 'Seasons still airing', text: 'Caught up on a season that’s still coming out? It’s no longer called finished — it is when the last episode is out and watched.' }
    ]
  },
  {
    version: '4.30',
    title: 'Friends’ scores, as they rated',
    items: [
      { icon: '🔟', title: 'Their scale, their score', text: 'Friends’ scores show the way they gave them — “7.5 /10” or “3.5 /5” when their scale isn’t yours. The ring’s colour reads the same either way.' },
      { icon: '📚', title: 'Lots of viewings', text: 'Watched or played something more than twice? My take shows the last finished and the current one; the rest fold under “+N earlier”, and in Viewings under “N earlier”.' }
    ]
  },
  {
    version: '4.29',
    title: 'Every viewing on its own',
    items: [
      { icon: '🔁', title: 'Shows, any number of times', text: 'Watched a show three times? Three tabs in My take, and Viewings groups its entries by viewing.' },
      { icon: '🗂️', title: 'Viewing tabs', text: 'Rewatching, replaying or rereading? My take gets a tab per viewing — each with its own rating and dates (games: platform and co-op; shows: season ratings). A rewatch’s rating doesn’t overwrite the first one.' },
      { icon: '🧹', title: 'Tidier cards', text: 'Viewings is a card like My take, with Rewatch and Watched before inside. Big round Backlog and Drop buttons.' },
      { icon: '🔢', title: 'Sort your Backlog', text: 'My order, recently added, release date, Metascore, shortest, A–Z — remembered per section. New titles always land on top.' },
      { icon: '🎬', title: 'Movies', text: 'Metascore straight from Metacritic, the digital release date in Details, and “… now: X · Use it” in Edit details when your own score differs.' },
      { icon: '📺', title: 'Fairer feed and taste match', text: 'A season you didn’t rate posts without a rating. Taste match compares shows by their overall rating.' }
    ]
  },
  {
    version: '4.28',
    title: 'Shows that are still airing',
    items: [
      { icon: '📺', title: 'Honest progress', text: 'A season that airs week by week counts all its episodes: 3 of 8 is 37%, not 100%. A long gap reads “On a break”.' },
      { icon: '⏳', title: 'Seasons not out yet', text: 'They’re greyed out and can’t be picked. Once everything that’s out is watched, the show is Up to date — and New season out when the next one arrives.' },
      { icon: '🎮', title: '100% achievements', text: 'A switch in My take, like Platinum — Steam turns it on by itself when everything is earned.' }
    ]
  },
  {
    version: '4.27',
    title: 'Steam, deeper',
    items: [
      { icon: '⚡', title: 'Instant', text: 'Steam numbers load with the app and show up together with the card. They refresh every night and in the background when you open a game.' },
      { icon: '🏅', title: 'Achievements', text: 'Unfold the Steam block: your rarest achievement, the latest one, and the easiest one left — plus the Steam Deck status. Every achievement earned? The game gets a badge everywhere.' },
      { icon: '🎮', title: 'Playing on Steam', text: 'A game in your Backlog you’ve been playing on Steam (or a finished one you’re playing again) shows up on Home and in its card: Move to Playing, Start a replay, or Not now.' }
    ]
  },
  {
    version: '4.26',
    title: 'Platinum',
    items: [
      { icon: '🏆', title: 'Platinum trophies', text: 'PlayStation games: open My take and switch on Platinum. The trophy shows next to your rating, in your lists, in Stats and to friends.' },
      { icon: '🎮', title: 'Steam, smoother', text: 'Hours on PC and on Steam Deck, the block no longer flickers, and “Not on Steam” can be undone in Edit details.' }
    ]
  },
  {
    version: '4.25',
    title: 'Steam',
    items: [
      { icon: '🎮', title: 'Connect Steam', text: 'Profile and settings → Steam: paste your profile link. PC and Steam Deck games show hours (and hours on Deck), achievements and when you last played.' },
      { icon: '🏃', title: 'Your pace', text: 'Unfold the Steam card: how your hours and progress compare with HowLongToBeat — on pace, taking your time, or faster than most.' },
      { icon: '🔗', title: 'The right game', text: 'Tap the game’s name in the Steam card to pick it from your Steam library, paste a Store link, or mark it “Not on Steam”.' }
    ]
  },
  {
    version: '4.24',
    title: 'Smoother',
    items: [
      { icon: '🔔', title: 'Notifications open the app', text: 'Tapping a notification brings Queued up on the right screen, even when it was already open.' },
      { icon: '🎯', title: 'Filters by playthrough', text: 'In Finished, platform and co-op filters look at each playthrough — a PC run no longer shows up under Steam Deck.' },
      { icon: '💬', title: 'Clearer feedback', text: 'Buttons say what happened (“Added ✓”, “Couldn’t save”), questions open in the app’s own windows, an Offline bar shows when there’s no connection, and lists refresh when you come back.' },
      { icon: '📈', title: 'Friends’ progress bars', text: 'The same bar and percent as in Playing on Home.' }
    ]
  },
  {
    version: '4.23',
    title: 'Friends’ progress',
    items: [
      { icon: '📈', title: 'How far friends are', text: 'A friend’s page shows progress for what they’re in: percent for games, pages for books, the episode and a bar for shows.' },
      { icon: '👥', title: 'Friends in your card', text: 'Open anything: see which friends are in it now (with progress), who finished it (with their rating) and who has it in the backlog.' }
    ]
  },
  {
    version: '4.22',
    title: 'DLC',
    items: [
      { icon: '🧩', title: 'DLC and expansions', text: 'Add-ons are marked DLC or Expansion in lists, Stats and the card (“DLC for Left 4 Dead”). Wrong? Change it in the card’s Edit details → Type. Filters: Games only or DLC & expansions.' }
    ]
  },
  {
    version: '4.21',
    title: 'Your Home',
    items: [
      { icon: '✎', title: 'Edit Home', text: 'At the bottom of Home (or in Profile and settings): turn blocks on and off, change their order, pick how many friends’ updates and how far ahead Coming up looks.' },
      { icon: '📊', title: 'This year', text: 'A small stats block on Home: finished, hours, average, ratings and months. Tap it for Stats.' }
    ]
  },
  {
    version: '4.20',
    title: 'New Stats',
    items: [
      { icon: '📊', title: 'Stats, rebuilt', text: 'Pick a year or a month. Overview: totals, hours, ratings, months, your 10 out of 10s, taste and records. Journal: everything you finished. Games: the games journal, new and replayed.' },
      { icon: '↗', title: 'Share your year', text: 'The share button at the top sends a short summary of the period.' }
    ]
  },
  {
    version: '4.19',
    title: 'Filters',
    items: [
      { icon: '🔍', title: 'Filters in every section', text: 'The funnel next to Reorder: rating, genre, decade, length, platform or format, when you finished it — plus co-op only, ended shows only, out already. Remembered per section.' }
    ]
  },
  {
    version: '4.18',
    title: 'Companies',
    items: [
      { icon: '👑', title: 'Your companies', text: 'Friends → People → Companies: create a company without a Telegram chat, connect a chat later, rename it or delete it. Whoever made it is the owner 👑 and can hand it over.' },
      { icon: '🤝', title: 'Friends from a company', text: 'See someone in a company who isn’t your friend yet? Tap “+ friend” next to their name.' }
    ]
  },
  {
    version: '4.15',
    title: 'Reactions, your cards, a private page',
    items: [
      { icon: '☺', title: 'Reactions', text: 'Only the reactions people used show under an update. Tap ☺+ (or hold the update) for all eight — and “＋ To my Backlog” to grab what a friend finished.' },
      { icon: '🃏', title: 'Open your card', text: 'Tap a title in Activity or on a friend’s page: if it’s in your lists, your card opens; if not, you can add it.' },
      { icon: '🔒', title: 'Hide my page', text: 'Profile and settings → Hide my page: friends see only your name and avatar. Your updates in Activity stay.' }
    ]
  },
  {
    version: '4.14',
    title: 'Specials, seasons, reactions',
    items: [
      { icon: '★', title: 'Specials', text: 'A folded Specials row under a show’s seasons. Add the specials that matter — they move into the season they aired after and count toward your progress. The rest count for nothing.' },
      { icon: '📺', title: 'Seasons in Activity', text: 'Finishing a season posts “finished · Season 2”; rate it later and the rating joins the same entry.' },
      { icon: '🔥', title: 'Reactions', text: 'React 🔥 😂 👀 😢 to your friends’ updates — they get a notification.' }
    ]
  },
  {
    version: '4.13',
    title: 'A tidier Activity',
    items: [
      { icon: '🗓️', title: 'Days and bursts', text: 'Activity is split by day, and several updates from one person in a row fold into one card.' },
      { icon: '🆕', title: 'Only what’s new', text: '“Finished” shows up in Activity only on the day it happened — past viewings and old entries stay out.' },
      { icon: '🎮', title: 'Played together', text: 'Mark a co-op friend and they get an invite on Home and in Friends → People. “Add to Playing” puts the game in their Playing — finishing and rating is up to each of you. Co-op partners are named only to people who share a company with them.' }
    ]
  },
  {
    version: '4.12',
    title: 'Tonight’s pick',
    items: [
      { icon: '✦', title: 'Tonight’s pick', text: 'The AI now weighs movies, shows, games and books equally — and the block on Home has a new name.' },
      { icon: '📺', title: 'Which season', text: 'When you start a show, the feed, notifications and Telegram say which season you’re starting.' }
    ]
  },
  {
    version: '4.11',
    title: 'Telegram companies',
    items: [
      { icon: '✈️', title: 'Your companies', text: 'Friends → Telegram: each Telegram chat is a company. Your posts go to the companies you’re in; anyone in a company can add their friends to it. Connect a new chat with one link.' },
      { icon: '⏳', title: 'No “Start watching” before the premiere', text: 'Shows that haven’t aired a single episode yet don’t offer to start them.' }
    ]
  },
  {
    version: '4.10',
    title: 'Up next for any show',
    items: [
      { icon: '📌', title: 'Pin any show', text: 'Shows with a new season, last-chance shows and shows you’re up to date with can go to Up next too.' },
      { icon: '✓', title: 'Finished, only while watching', text: 'The “Finished” button in a show’s card shows up only for shows you’re watching.' },
      { icon: '👋', title: 'Clearer invites', text: 'Opening a friend’s invite link now tells you right away whether it worked.' }
    ]
  },
  {
    version: '4.9',
    title: 'Ratings in the Telegram group',
    items: [
      { icon: '✈️', title: 'Telegram posts', text: 'When you start something, drop it, or finish and rate it, a post with the cover and your avatar goes to the group chat. Change the rating later — the post updates. It’s off by default: turn it on in Profile and settings → Post my ratings to Telegram.' }
    ]
  },
  {
    version: '4.8',
    title: 'Half points on the 10-point scale',
    items: [
      { icon: '🔢', title: 'Scores like 6.5', text: 'On the 10-point scale, − and + now move by 0.5. Imported scores keep their halves too.' }
    ]
  },
  {
    version: '4.7',
    title: 'Coming up and rewatches',
    items: [
      { icon: '📅', title: 'Coming up shows more', text: 'Season premieres of shows in your Backlog and of shows you’ve watched, new shows, and the next episode of what you’re watching — six months ahead.' },
      { icon: '🔁', title: 'Finished works in a rewatch', text: 'Rewatching a show? “Finished” (in the unfolded status block) marks everything you haven’t rewatched yet.' }
    ]
  },
  {
    version: '4.6',
    title: 'Now & Next, a new look, friends',
    items: [
      { icon: '▶️', title: 'Now & Next', text: 'The middle tab of every section is Now & Next (Up next for movies): what you’re in and your Up next queue. New seasons, Out now and Coming soon live in Backlog.' },
      { icon: '✨', title: 'A new look', text: 'New icon and splash screen. The active tab in the bottom bar lights up in its section’s colour.' },
      { icon: '👋', title: 'Friends', text: 'Friends in the menu: invite with a link or QR, see what friends start, finish and rate in Activity, and a summary page for each — your lists stay yours.' },
      { icon: '🔔', title: 'Notifications', text: 'Friend requests, your friends’ activity, and what comes out today from your lists. Turn them on in Profile and settings.' },
      { icon: '📺', title: 'Shows', text: 'Unfold the status block of a show: “Finished” marks every aired episode. Long-press a show you’ve watched → “Stop following” to hide it from new seasons.' },
      { icon: '📖', title: 'Books', text: 'A Books section in the menu: paper, e-book or audio, progress by page, series, covers from editions.' },
      { icon: '🏠', title: 'Home', text: 'What you’re watching, playing and reading, “Tonight’s pick” with Random or AI, what’s ready to start and what’s coming.' }
    ]
  }
];

/** "4.10" > "4.6" */
export const newer = (a: string, b: string) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0); }
  return false;
};
// entries written in Admin (stored in the database) join the built-in ones; the same version from Admin wins
let DB: ChangeEntry[] = [];
export function setDbChangelog(list: ChangeEntry[]) { DB = list; }
export const allEntries = (): ChangeEntry[] => {
  const map = new Map<string, ChangeEntry>(); CHANGELOG.forEach((e) => map.set(e.version, e)); DB.forEach((e) => map.set(e.version, e));
  return [...map.values()].sort((a, b) => (newer(a.version, b.version) ? -1 : newer(b.version, a.version) ? 1 : 0));
};
export const latestVersion = () => allEntries()[0]?.version ?? APP_VERSION;
export const unseen = (seen?: string) => allEntries().filter((e) => !seen || newer(e.version, seen));
