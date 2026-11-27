# What We Watching?

A webOS TV app for collecting everyone's watch mood, then recommending movies and TV shows available on streaming services you select.

## What it does

- Select from Netflix, Amazon Prime Video, Crave, and Pluto TV when TMDB lists them in your country. Title availability comes from TMDB; selections are preferences, not sign-ins to those services.
- Add up to eight viewers and enter each person's name and what they feel like watching.
- Use browser speech recognition when the TV/browser provides it, or type with the remote. LG Magic Remote microphone support varies by TV model and webOS version; the app always provides text entry.
- Search TMDB for movies and series available on at least one selected service, including free/ad-supported Pluto TV listings, then ask Gemini to balance the group's requests and explain its picks.
- If Gemini is not configured, show clearly labelled popular, well-rated picks instead.

The app does not access streaming-service accounts or search their private catalogs. Availability is supplied by TMDB and may be incomplete or change. Only Netflix, Amazon Prime Video, Crave, and Pluto TV are included in the selectable-service list.
When Gemini is configured, the backend sends the viewers' names and requests to Google's Gemini API to generate recommendations.

## Requirements

- Node.js 18 or newer on a computer reachable from the TV.
- A TMDB API key. Apply for one at [the TMDB developer site](https://www.themoviedb.org/settings/api).
- For personalized AI picks, a Gemini API key configured on the backend. Gemini API free-tier availability, quotas, and model access depend on Google's current terms and account. The app defaults to `gemini-3.8-flash`; override it with `GEMINI_MODEL` if needed. If a model returns a 404, use a model listed for your key that supports `generateContent`.
- webOS TV Developer Mode and the webOS Dev Manager app to package/install the TV app.

## Run the backend

From the project directory, set the API key(s) in your shell and start the server:

```sh
export TMDB_API_KEY="your-tmdb-api-key"
export GEMINI_API_KEY="your-gemini-api-key"
npm start
```

Gemini is optional; omit `GEMINI_API_KEY` to use the non-AI fallback. The backend listens on port `3000` and all network interfaces by default. From a browser on the same network, open `http://<computer-LAN-IP>:3000` to try the app. Do not put API keys in the TV app or frontend.

## Install on the TV

1. In `app/appinfo.json`, use an app ID that is unique on your TV if `com.whatwewatching.app` is already taken.
2. Package the contents of the `app/` directory as a webOS app with webOS Dev Manager. The package entry point is `index.html`; `appinfo.json` is the app manifest.
3. Install and launch the app on the TV.
4. On the TV, enter the computer's LAN address and port (for example `http://192.168.1.20:3000`), then connect and select your streaming services.
5. Add each viewer, enter their requests, and choose **Find something for us**.

The TV and backend computer must be on the same reachable network. The browser test and the TV app use the same backend. Keep the backend on a trusted home network; it has no user authentication in this first version.

## Tests

```sh
npm test
```

TMDB is a trademark of TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.
