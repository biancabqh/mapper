*NEW May 16*
I got friend maps to display!!!!!!

[![Youtube Video: https://www.youtube.com/watch?v=hTJSj_IuoIs](https://img.youtube.com/vi/hTJSj_IuoIs/0.jpg)](https://youtu.be/hTJSj_IuoIs)

*May 10*
The heatmap now works! Toggle on/off to see the places where you visit most often. The display friend button is still a work in progress...

*May 8*
This time, I focused on creating friending within the website between accounts. You can send and receive friend requests, see pending friend requests, and delete friend requests. (The heatmap is not finished yet though...the toggle works tho!)

I worked more in Supabase too since the friends are stored in the database.

--------------

Mapper is a map to see where you've gone in the world and where your friends have gone! I've travelled to many places and I came up with this idea similar to an app that allows you to see what your friends are listening to on Spotify, instead this allows you to see where your friends have been. Who knows, maybe you guys travelled to the same place without even knowing!

I'm still working on some features but the core functionality is all there.

Moving around might be difficult so if you hold shift + drag your location it will also move the dot and create cirles for where you've been (This is just temporary for testing).

I used HTML, CSS and JavaScript for the website, and Supabase for authentication and the database.

Eventually, I want to make this into an app to be downloaded on a phone.

If you have any suggestions for what to add feel free to tell me :D

*How to use*
- You must allow your location for it to properly work
- Uncover the map as you walk around (for now you can also just drag your location dot)
- Log in to save your locations
- Choose your profile picture, username and custom color
- Friend others to see your mutual locations
- Toggle heatmap on to show where you and your friends visit more frequently
- Toggle timestamps on to see when you or your friends were at that location

[![Youtube Video: https://www.youtube.com/watch?v=21XojbM4FUU](https://img.youtube.com/vi/21XojbM4FUU/0.jpg)](https://youtu.be/21XojbM4FUU)


*Fix:*
- [x] fix share (link now built correctly from any page URL)
- [x] share should include thru messages, tell them to create account to friend the person
- [x] forgot password
- stay signed in after reload
- stop asking location
- [x] fix mobile view (readable header, dvh; still check on a real phone)
- [x] fix incognito image - just turn into sign in button
- [x] fix heatmap entire button flipping the switch
- fix overlay location dot sizing during map resize
- [x] fix moving map around and the circles and location don't move smoothly
- change px to vw/vh
- choosing username should be optional - it automatically makes one for them if they don't choose - OR MAKE IT SO THAT YOU MUST CHOOSE BUT SAY CAN CHANGE LATER
- check default username profile picture is green
- add login with username

*New features:*
- change icons into ppl's profile pictures - show friend current location on map
- add notes at a place
- [x] share your map - photo of a chosen map area (drag/resize box, date range), no link/QR
- display everyone's circles - show this if not allowed location - acc this might be too laggy
- option to add past locations through writing the name in a textbox and it colours out that location
- favourite place, puts a star there
- add want to go places
- chat/react to places - be able to select a circle if you click it and there's actions such as react, which sends to the chat with that person
- [x] notification showing you have a friend request
- [x] confirmation for removing friends
- [x] in the no friends yet, add rotating messages
- share app with others and they join - unlock perks
- test actual location and moving
- reset password, double auth
- make circles bigger/smaller for optimal size for privacy
- host on website
- make into app
- should stay logged in on app


App updates
- https://docs.expo.dev/get-started/start-developing/
- https://expo.dev/get-started?account_type=personal&from=signup
- run `npx expo start` to start a server
--------------

## Install as an app

**PWA (no build):** open Mapper in your phone browser and choose
"Add to Home Screen" (Safari: Share → Add to Home Screen; Chrome: ⋮ →
Install app). It installs with an icon and opens full-screen. The service
worker caches only the app shell for offline opening; your locations,
friends and sign-in always come from Supabase over the network.

**iOS .ipa via Sideloadly (free Apple ID):**

1. Push this repo to GitHub.
2. On GitHub: **Actions** tab → **Build unsigned iOS .ipa (for
   Sideloadly)** → **Run workflow**. It builds on a macOS runner with code
   signing disabled (no paid developer account needed).
3. When it finishes, download the **Mapper-unsigned-ipa** artifact and
   unzip it to get `Mapper-unsigned.ipa`.
4. On a computer with [Sideloadly](https://sideloadly.io) installed,
   connect your iPhone, drag in the `.ipa`, sign in with your free Apple
   ID, and click Start. On the phone, trust the developer profile under
   Settings → General → VPN & Device Management.
5. Free-Apple-ID signing **expires after 7 days** — the app stops opening
   until you re-sideload it (same steps; your data is in Supabase, so
   nothing is lost). A paid Apple Developer account ($99/year) removes the
   7-day limit via TestFlight/App Store signing instead.

Notes:
- The native shell is Capacitor (`capacitor.config.json`, app id
  `com.biancabqh.mapper`); `npm run build:www` copies the static site into
  `www/`, and the `ios/` Xcode project is committed. On a Mac you can also
  build locally: `npm install && npm run cap:sync && npx cap open ios`,
  then Run/archive in Xcode.
- Sign-in is email/password through Supabase, which works in the native
  shell as-is. Password-reset emails link back to the web version; if you
  add OAuth/social login later, add the app's URL scheme
  (`com.biancabqh.mapper://`) to Supabase Auth redirect URLs.
- Location permission text is set in `ios/App/App/Info.plist`
  (`NSLocationWhenInUseUsageDescription`).
- **Background tracking (iOS app only):** the native app keeps uncovering
  the map when closed, via `@capacitor-community/background-geolocation`
  (75 m distance filter, points queue offline and flush later). It needs
  location permission set to **Always** (iOS asks after first use; if you
  pick "While Using", background uncovering won't happen). It costs some
  battery. Pause it any time in Profile → Settings → Background tracking; signing
  out stops it. The web/PWA version is foreground-only, unchanged.
  Sideloadly build steps above are unchanged — `pod install` in the
  workflow picks the plugin up automatically.
- **Privacy bubbles:** Profile → Settings → Privacy bubbles. A new
  bubble starts at your current location (or the map centre); drag
  the centre, set the radius, and pick who can see it. New points
  inside a bubble are never recorded. Points already inside stay —
  they are never deleted, they draw dimmer on your map, and they are
  hidden from friends who are not members of that bubble. Bubbles
  sync through `privacy_bubbles` + `privacy_bubble_members` with
  localStorage as the cache enforcement reads, so checks work
  offline. They only appear in your share photo if you turn on
  "Include privacy bubbles" for a friend.

## Notes, feed, messages (synced) + schema v2

Notes at places (tap your circle, long-press, or
Places → Notes), the Feed tab, and Messages (including dot reactions
landing in the friend's thread) sync through the schema-v2 tables
below. localStorage stays as the on-device cache and offline
fallback: changes apply locally first, queue while offline ("Sync
pending" in Feed/Messages), and push when the connection returns.
Local-only data from before the wiring uploads once on the first
signed-in load. Photos are downscaled before saving; videos are
capped at 2.5 MB. A note with a photo/video also posts to the feed
unless the note is private — feed posts are friends-visible, so
making a note private removes its linked post. Friends' notes are
read-only.

`supabase/schema-v2.sql` is the database side. To run it:

1. Open your Supabase project → **SQL Editor** → **New query**.
2. Paste the whole of `supabase/schema-v2.sql` and press **Run**.
   It is idempotent — running it again is safe, and it does not
   change the existing tables (`profiles`, `friends`,
   `friend_requests`, `visited_locations`, `share_links`) or the
   `avatars` bucket.
3. Check **Storage**: the script creates two private buckets,
   `note-media` and `feed-media`. If they are missing (some projects
   block bucket creation from SQL), create them by hand —
   **Storage → New bucket**, name `note-media`, **Public bucket
   off**; repeat for `feed-media` — then run the SQL file once more
   so the storage policies attach.
4. Check **Table Editor**: you should see the new tables listed
   below, each with RLS enabled.

What each part does (all wired: notes/feed/messages/dot reactions,
sharing settings, saved places, privacy bubbles, invites/skins and
games):

- `notes`, `note_tags`, `note_visible_to`, `note_media` +
  `note-media` bucket — notes sync across devices and are visible
  per their setting (private / friends / select friends), with
  tagged friends and photo/video attachments.
- `feed_posts`, `feed_post_tags`, `feed_comments`, `feed_likes` +
  `feed-media` bucket — the feed shows friends' posts, with likes
  and comments from real accounts.
- `messages` — message threads actually deliver between friends
  (text and dot-reaction messages), with read receipts (`read_at`).
- `dot_reactions` — circle likes/reactions reach the circle's owner.
- `sharing_settings` — per-friend sharing choices (Profile →
  Settings) sync; the friend they apply to can read them, and this
  device enforces what friends share with you (circles and
  current-location icon hide when a friend turns them off for you).
  "Include privacy bubbles" only puts your own bubbles in your
  share photo — a friend's bubbles are never drawn on your map.
- `saved_places` — favourites and want-to-go sync across devices.
- `privacy_bubbles` + `privacy_bubble_members` — privacy bubbles
  and who can see each one sync across devices. Run
  `supabase/schema-v3-privacy.sql` after schema-v2 (same SQL Editor
  steps; idempotent): it creates `privacy_bubble_members`, lets
  friends read bubble geometry so their app hides your in-bubble
  points (members still see them), and tightens
  `visited_locations` RLS so non-members cannot read in-bubble
  points through the API either. Points are never deleted, only
  hidden. Read the risk note at the top of that file first — if
  `visited_locations` has a leftover permissive SELECT policy with
  an unexpected name, it must be dropped by hand.
- `invites`, `perk_unlocks`, `redeem_invite(code)` — inviting or
  sharing creates an invite row; the message carries the code and a
  `?invite=CODE` link, and your invites + status list in Profile →
  Settings and Games. Opening a link redeems it on sign-in.
  Redeeming grants the inviter perk rows by accepted-invite count:
  1 `skin_glow`, 2 `skin_ring`, 3 `skin_sparkle` +
  `game_cover_area`, 5 `skin_flaming` (plus `invite_accepted`).
  Perk rows can only be granted by that function, not by clients
  directly. `profiles.dot_skin` stores the selected skin, so it
  syncs and friends see it on your location icon.
- `game_sessions`, `game_participants`, `game_captures` — games
  between friends. Host a lobby, friends join from Friend games,
  the host starts and everyone plays in the same time window on
  their own GPS; captures/trail points and scores sync, and the
  results leaderboard is the real participant scores. `game_type`
  is `capture_dots` (score = dots) or `cover_area` (score = %
  covered, one decimal; settings holds radius/minutes/centre and
  the window end).

Running the SQL is required for sync; without it those features
keep working from the local cache and stay "Sync pending".

## Dot skins, invites, games

Dot skins (Profile → Settings → Dot skin: Plain, Glowing, Ring
pulse, Sparkle, Flaming) restyle your own uncovered circles and
location pointer. Capture dots (target dots spawn nearby; get
within 75 m before the timer ends) and Cover area (cover as much
of a 500 m / 1 km / 2 km circle as you can in the time limit; each
position covers a 100 m circle) are under the target button on the
map rail. Games are played by physically going there — your real
GPS dot has to line up with the target; there is no tap-to-move.

Skins and Cover area unlock by accepted invites (1 / 2 / 3 / 5;
Plain and Capture dots are always available). Unlocks, the
selected skin, invites and game sessions/scores sync through the
tables above; localStorage stays as the cache and offline fallback
(changes queue and push when the connection returns). Best scores
stay cached on the device. Local-only unlocks from before invites
synced do not become server perks — only accepted invites grant
them — and a locally selected skin only uploads if its perk exists
on the server.

## Ideas for later

- **Place search (parked):** search by place name to add a
  favourite / want-to-go / visited circle / note. Removed for now;
  add places by tapping the map or long-pressing instead.
