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

- **The description carries the figures**: one line per city the run conquered at least 50 m in, the most first, then
  `cityfil.run`. The run is matched before its copy is sent, so the text goes with the upload, in one call.
- **The app asks for it** (`stravaNote`, with its language) from a setting that is on by default. Older apps do not send
  it, so nothing new appears on their runners' activities.
- **The answer to an upload lists the cities**, so the app draws them on the picture the runner can add by hand.
- **Heart rate goes through, never in**: written in the GPX as Garmin's `TrackPointExtension`, not stored in Cityfil.

## Consequences

- A city whose streets are still importing is missing from the text; it is not edited afterwards.
- Only runs recorded in Cityfil get the text: we never write on activities that came from Strava.
- Partner access from Strava would allow the picture itself; it has to be asked for by the owner.
