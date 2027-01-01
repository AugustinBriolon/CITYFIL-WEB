import type { ReactNode } from "react";

export const PRIVACY_LAST_UPDATED = "January 1, 2027";
export const PRIVACY_CONTACT_EMAIL = "contact@cityfil.run";

const INLINE_LINK_CLASS =
  "text-foreground underline underline-offset-4 outline-none hover:text-ember focus-visible:ring-2 focus-visible:ring-ring";

function PolicySection({ title, children, compact }: { title: string; children: ReactNode; compact?: boolean }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className={`font-semibold tracking-tight ${compact ? "text-base" : "text-lg"}`}>{title}</h2>
      <div
        className={`flex flex-col gap-3 text-muted-foreground ${compact ? "text-sm leading-relaxed" : "text-base leading-relaxed"}`}
      >
        {children}
      </div>
    </section>
  );
}

/** Shared privacy policy body used by the public page and the in-app dialog. */
export function PrivacyPolicy({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`flex flex-col ${compact ? "gap-6" : "gap-8"}`}>
      <div className="flex flex-col gap-3">
        <p className="eyebrow text-ember">Last updated {PRIVACY_LAST_UPDATED}</p>
        {!compact && <h1 className="text-4xl font-semibold tracking-tight">Privacy</h1>}
        <p className={`text-muted-foreground ${compact ? "text-sm leading-relaxed" : "text-base leading-relaxed"}`}>
          Your runs reveal where you live and train. Cityfil keeps only what it needs to draw them on your globe, shows
          them to nobody but you, and lets you erase everything in one click.
        </p>
      </div>

      <PolicySection title="What we store" compact={compact}>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            If you sign in with Apple: the identifier Apple gives Cityfil for you, and your name if you share it. We do
            not ask for your email.
          </li>
          <li>If you connect Strava: your Strava athlete ID, first and last name, and profile photo link.</li>
          <li>If you allow the iOS app to read Apple Health: your outdoor runs with a route, as described below.</li>
          <li>
            From Strava, for your outdoor runs and trail runs only: name, start date, distance, moving time, elevation
            gain and the route Strava provides, the parts inside your Strava privacy zones included. Those parts only
            count your own streets and are never shown to anyone else.
          </li>
          <li>The access tokens Strava issues to Cityfil, encrypted with AES-256-GCM.</li>
          <li>Routes you save in the iOS app to run later: the streets of the route, its city, name and length.</li>
          <li>Streets you report as impossible to run, described below.</li>
          <li>
            If you allow notifications in the iOS app: the notification token Apple gives your device and its language.
          </li>
          <li>
            When you use an action with a daily cap, such as syncing or planning a route: the action and its time, kept
            two days to enforce the cap.
          </li>
        </ul>
        <p>
          From Strava, we do not read your email, password, heart rate, photos, private notes or any other activity
          type. Web sign-in only requests read access and never posts to Strava. The iOS app may ask for permission to
          upload runs you record in Cityfil.
        </p>
      </PolicySection>

      <PolicySection title="Location in the iOS app" compact={compact}>
        <p>
          The app uses your location to show you on the map, to tell how far you are from a city and to start a planned
          run where you stand. Those positions are sent to our server to answer the request and are not stored. A street
          report keeps the point you tapped on the map, which is not your position.
        </p>
        <p>
          While you record a run, the app keeps tracking your location with the screen locked, so the run is complete
          and turn-by-turn guidance keeps working. When you finish, Cityfil stores the run with your account: its
          points, time, distance and climb. If your Strava account allows uploads, a copy is also sent to it. Its title
          and description say what share of each city the run conquered and link to Cityfil, unless you turn that off in
          the app&apos;s Strava settings. Cityfil does not import that copy back, so the run counts once. A run recorded
          in Cityfil stays in Cityfil when you delete it on Strava, and is deleted with your account.
        </p>
      </PolicySection>

      <PolicySection title="Heart rate sensors" compact={compact}>
        <p>
          Connecting a Bluetooth heart rate sensor during a run is optional. The app shows your heart rate, and saves it
          with the run on your iPhone until the run is sent. Our server only passes it on to your own Strava account, in
          the copy of the run, if you connected one that allows uploads. Cityfil does not store it, shows it to nobody
          and never uses it for advertising.
        </p>
      </PolicySection>

      <PolicySection title="Apple Health" compact={compact}>
        <p>
          Reading Apple Health is optional. If you allow it, the iOS app reads your running workouts and their routes,
          and sends Cityfil each run&apos;s points, time, altitude and the name of the device that recorded it, to fill
          your map. It reads nothing else, no heart rate or other health measure, and writes nothing to Apple Health.
          Runs Strava put in Apple Health are left out. Your runs, their routes and times are shown to nobody but you.
          As with any run, the figures made from them, such as your share of a city, your rank and your neighbourhood
          titles, count in rankings other runners see only if your profile is public, or if they are rivals you invited
          or who invited you. This data is never sold nor used for advertising. You can stop at any time in the Health
          app; runs already sent stay until you delete your account.
        </p>
      </PolicySection>

      <PolicySection title="Street reports" compact={compact}>
        <p>
          In the iOS app you can report a street you cannot run, such as a private road or a closed gate. We store the
          point you tapped on the map, the street it matches, your optional comment and the date. Only the Cityfil team
          reads your comment; it is never shown to other runners. Your next routes avoid that street at once. If we
          confirm the report, the street is left out of the city and of everyone&apos;s routes; the report itself stays
          tied to your account and is deleted with it.
        </p>
      </PolicySection>

      <PolicySection title="How it is used" compact={compact}>
        <p>
          Your data is used to show your runs and street coverage, and to rank runners: everyone running the same city
          by the share of its streets they covered, everyone running the same neighbourhood by the metres of its streets
          they covered, and all runners together by the kilometres of distinct streets they have run, this month and in
          total. Other runners see you there, with your name and photo, only if you set your profile to public; rivals
          you invited or who invited you always do. We ask for your agreement before, keep its date, and going back to
          anonymous withdraws it at once. Otherwise your place is shown to you alone. In the iOS app you can pick the
          name they see instead of the one Strava or Apple gave us. Data is not sold, not used for advertising and not
          used to train AI models.
        </p>
        <p>
          From those figures Cityfil also awards badges and keeps a profile: your distance of distinct streets, the
          number of communes you have run in, the cities you finished, your ranks, your titles and your badges. They are
          computed from your runs, stored with your account and deleted with it. Signed-in runners can open your profile
          only if you set it to public, or if you invited them as a rival; it shows the names of cities you finished or
          hold a title in, never your runs or the streets you ran. You can leave every ranking in the app&apos;s privacy
          settings: your profile is then hidden from everyone but you.
        </p>
      </PolicySection>

      <PolicySection title="Why we may use it" compact={compact}>
        <p>
          Showing your runs, coverage, rankings, badges and saved routes is the service you sign up for: we process that
          data to provide it (performance of a contract). Daily caps, security checks and server logs rely on our
          legitimate interest in keeping Cityfil available and safe. Notifications, location in the app and a public
          profile, and reading Apple Health, rely on your consent, which you can withdraw at any time in the app or in
          your phone&apos;s settings.
        </p>
      </PolicySection>

      <PolicySection title="Who processes it" compact={compact}>
        <p>
          Cityfil is hosted on Cloudflare, on servers in the European Union, and stores data in a managed PostgreSQL
          database run by Neon in London, United Kingdom, a country the European Union recognises as protecting personal
          data adequately. Notifications go through Apple&apos;s push notification service. Countries are computed on
          our servers without calling any external service. To detect which cities you have run in, we reverse-geocode a
          small number of run start points through OpenStreetMap Nominatim; those requests contain approximate
          coordinates, not your full routes. Street geometry for coverage comes from the OpenStreetMap Overpass API and
          is shared across athletes for the same city. Map backgrounds are loaded from CARTO: like any online map, tile
          requests reveal the area you are looking at, but not your runs.
        </p>
      </PolicySection>

      <PolicySection title="How long we keep it" compact={compact}>
        <p>
          Until you delete it. If you revoke Cityfil from your Strava settings, Strava notifies us and your data is
          deleted automatically; if you also sign in with Apple, your account stays and only what came from Strava is
          deleted. Disconnect Strava, in the iOS app&apos;s Settings, does the same. While Strava stays connected, we
          read your run list again about once a week, to follow what you changed there. Records of capped actions are
          erased after two days.
        </p>
        <p>
          Two copies outlive a deletion for a short time. Our database provider keeps a seven-day history to recover
          from incidents: deleted data leaves it after seven days and is never restored into Cityfil. Server logs, kept
          by our host for at most 30 days, may hold your internal account number next to technical events, never your
          name or your runs.
        </p>
      </PolicySection>

      <PolicySection title="Deleting your data" compact={compact}>
        <p>
          Open <span className="text-foreground">Settings</span> and choose{" "}
          <span className="text-foreground">Delete account</span>. Your profile, runs, coverage, badges, ranks, saved
          routes, street reports, invitations, notification devices and Strava tokens are permanently erased at once,
          and we ask Strava to revoke Cityfil&apos;s access. If Strava cannot be reached, your tokens are erased anyway:
          Cityfil can no longer read your Strava account, which may still list Cityfil until you remove it from{" "}
          <a href="https://www.strava.com/settings/apps" className={INLINE_LINK_CLASS}>
            strava.com/settings/apps
          </a>
          . Signing up again later imports your Strava runs again, but not what only Cityfil held: past monthly results,
          invitations, street reports, settings and the dates badges were earned.
        </p>
      </PolicySection>

      <PolicySection title="Your rights" compact={compact}>
        <p>
          You can ask to access, correct, export or erase your data, to restrict its use or to object to it. Most of it
          you can see and erase in the app; for anything else, write to us and we answer within a month. If you think we
          mishandle your data, you can complain to the French data protection authority, the CNIL (
          <a href="https://www.cnil.fr/fr/plaintes" className={INLINE_LINK_CLASS}>
            cnil.fr/fr/plaintes
          </a>
          ).
        </p>
      </PolicySection>

      <PolicySection title="Contact" compact={compact}>
        <p>
          Questions about your data, or a request you cannot complete in the app? Write to{" "}
          <a href={`mailto:${PRIVACY_CONTACT_EMAIL}`} className={INLINE_LINK_CLASS}>
            {PRIVACY_CONTACT_EMAIL}
          </a>
          .
        </p>
      </PolicySection>
    </div>
  );
}
