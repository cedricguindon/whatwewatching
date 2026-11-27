# What We Watching?

A webOS TV app for collecting everyone's watch mood, then recommending movies and TV shows available on streaming services you select.

## What it does

- Select from Netflix, Amazon Prime Video, Crave, and Pluto TV when TMDB lists them in your country. Title availability comes from TMDB; selections are preferences, not sign-ins to those services.
- Add up to eight viewers and enter each person's name and what they feel like watching.
- Use browser speech recognition when the TV/browser provides and permits it, or type with the remote. LG Magic Remote microphone access varies by TV model and webOS version; the TV may deny microphone access to third-party apps, so text entry is always available.
- Search TMDB for movies and series available on at least one selected service, including free/ad-supported Pluto TV listings, then ask Gemini to balance the group's requests and explain its picks.
- If Gemini is not configured, show clearly labelled popular, well-rated picks instead.

The app does not access streaming-service accounts or search their private catalogs. Availability is supplied by TMDB and may be incomplete or change. Only Netflix, Amazon Prime Video, Crave, and Pluto TV are included in the selectable-service list.
When Gemini is configured, the backend sends the viewers' names and requests to Google's Gemini API to generate recommendations.

If voice input reports that it is "not allowed", webOS has denied this app microphone access. This app uses the browser's speech-recognition API, not LG system voice control, and cannot override the TV's permission decision. Type with the Magic Remote keyboard; if its on-screen keyboard offers a microphone button, you can try that system-level dictation instead.

## Requirements

- Node.js 18 or newer on a computer reachable from the TV.
- A TMDB API key. Apply for one at [the TMDB developer site](https://www.themoviedb.org/settings/api).
- For personalized AI picks, a Gemini API key configured on the backend. Gemini API free-tier availability, quotas, and model access depend on Google's current terms and account. The app defaults to `gemini-3.8-flash`; override it with `GEMINI_MODEL` if needed. If a model returns a 404, use a model listed for your key that supports `generateContent`.
- webOS TV CLI (`ares-package`) to create the TV app's IPK, and webOS Dev Manager to install that IPK.

## Run the backend

From the project directory, set the API key(s) in your shell and start the server:

```sh
export TMDB_API_KEY="your-tmdb-api-key"
export GEMINI_API_KEY="your-gemini-api-key"
npm start
```

Gemini is optional; omit `GEMINI_API_KEY` to use the non-AI fallback. The backend listens on port `3000` and all network interfaces by default. From a browser on the same network, open `http://<computer-LAN-IP>:3000` to try the app. Do not put API keys in the TV app or frontend.

### If the TV cannot connect

1. Make sure the server is running on the computer and prints `What We Watching backend listening on http://0.0.0.0:3000`.
2. Find the computer's LAN IPv4 address (for example `192.168.1.20`). On Windows run `ipconfig`; on macOS/Linux run `ip addr` or check the active network connection settings. Do not use `localhost`, `127.0.0.1`, or the computer's public IP on the TV.
3. On a phone connected to the same home Wi-Fi, open `http://<computer-LAN-IP>:3000/api/health`. It should show `{"ok":true}`. Then try the same address on the TV's browser if available.
4. If it does not open on another device, allow inbound TCP port `3000` for Node.js on the computer's private/home network, and check that the TV and computer are not on guest Wi-Fi or isolated networks. Do not set up router port forwarding.
5. If `/api/health` works on the TV browser but the app still cannot connect, re-enter exactly `http://<computer-LAN-IP>:3000` in the app and press **Connect**. The app's status message should then indicate whether the remaining problem is TMDB configuration rather than network reachability.

## Package and install on the TV

1. Install the webOS TV CLI, which provides the `ares-package` command. With Node.js and npm installed, run:
   ```sh
   npm install -g @webos-tools/cli
   ares -V
   ```
   If `ares` or `ares-package` is still reported as “not found,” add npm's global executable directory to your `PATH`, then open a new terminal. Dev Manager installs packages but does not create them.
2. In `app/appinfo.json`, use an app ID that is unique on your TV if `com.whatwewatching.app` is already taken.
3. From the project directory, run:
   ```sh
   npm run package:webos
   ```
   This runs `ares-package ./app` and creates an `.ipk` file in the project directory. Alternatively, run `ares-package ./app` directly.
4. In webOS Dev Manager, choose the generated `.ipk` file and install it on the TV, then launch the app.
5. On the TV, enter the backend computer's LAN address and port (for example `http://192.168.1.20:3000`), then connect and select your streaming services.
6. Add each viewer, enter their requests, and choose **Find something for us**.
   When recommendations load, the app scrolls to the shortlist and focuses the first result for remote navigation. The shortlist is a section below the form, not a separate TV app tab.

The backend runs on the home computer; the TV app is packaged separately as an IPK. The backend currently also serves the app files for browser testing, so keep the `app/` folder beside `server.mjs` on the computer. The TV and backend computer must be on the same reachable network. Keep the backend on a trusted home network; it has no user authentication in this first version.

## Tests

```sh
npm test
```

TMDB is a trademark of TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.
