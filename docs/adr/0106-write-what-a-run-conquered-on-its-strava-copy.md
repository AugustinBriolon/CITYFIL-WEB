# 106. Write what a run conquered on its Strava copy

Date: 2026-12-28

## Status

Accepted.

## Context

Runners want the share of each city a run conquered to show on Strava, ideally as a picture added to the activity.
Strava's public API has no way to attach a photo: neither `POST /uploads` nor `PUT /activities/{id}` takes one, and
Strava keeps photo uploads for partners. Both take a description.

The app can also read a Bluetooth heart rate sensor now, and Strava reads heart rate from a GPX file.

## Decision

- **The title and description carry the figures, short and always in the same shape**: "👑 Colombes +0.31% conquered",
  then one line per city the run conquered at least 50 m in, the most first. The title does not name Cityfil: repeated
  on every run, it would read as an ad to the runner's friends. The run is matched before its copy is sent, so the text
  goes with the upload, in one call.
- **The last line is a signature with a link**, `cityfil.run/app`, which redirects to the App Store. It says where the
  run comes from rather than inviting to download: Strava's API policy (5.12) forbids "unsolicited advertising or
  promotions". The run keeps its plain name in Cityfil.
- **The app asks for it** (`stravaNote`, with its language) from a setting that is on by default. Older apps do not send
  it, so nothing new appears on their runners' activities.
- **The answer to an upload lists the cities**, so the app draws them on the picture the runner can add by hand.
- **Heart rate goes through, never in**: written in the GPX as Garmin's `TrackPointExtension`, not stored in Cityfil.

## Consequences

- A city whose streets are still importing is missing from the text; it is not edited afterwards.
- Only runs recorded in Cityfil get the text: we never write on activities that came from Strava.
- **The owner takes the risk of the link**: Strava alone judges what is promotion, and could ask to remove it. It is one
  line to drop on the server, without an app update.
- Partner access from Strava would allow the picture itself; it has to be asked for by the owner.
