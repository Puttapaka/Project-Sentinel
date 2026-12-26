# Outage Sentinel 2.0

![Version](https://img.shields.io/badge/version-2.0.0-7555ed) ![Local monitoring](https://img.shields.io/badge/monitor-local-16a886)

Track ten Microsoft web endpoints from your own network. Review response times, investigate failures, and compare local results with public probes in eight countries.

![Ten service satellites orbiting Earth, with service readings alongside](docs/dashboard.png)

[Following a satellite](docs/satellite.png) · [Analytics](docs/analytics.png) · [Regions](docs/regions.png) · [Mobile](docs/mobile.png) · [Outage](docs/outage-example.png) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

These previews use sample history.

## Start locally

Install Python 3.9–3.12 with venv, Node.js 24 or 26, npm and curl. Python 3.12 is recommended. On macOS double-click **start-sentinel.command** or run the following from this directory on macOS or Linux.

```sh
./run.sh
```

The first launch needs internet access to install dependencies and build the UI. Open [the dashboard](http://127.0.0.1:8000). Leave the terminal open for monitoring. Press Ctrl+C to stop. Set PORT to change the port or OPEN_BROWSER=0 to skip auto-opening on macOS.

With Docker and a recent Compose v2 you can instead run `docker compose up --build -d`. Use `docker compose down` to stop. Docker stores history in a named volume and checks from inside the container. Native Mac alerts require the native launcher.

## The world

Every page is a view of one Three.js scene.

- **The planet** is Earth, lit by the sun's current position. On Regions a beam marks each country with a public probe, and taller beams are slower.
- **The satellites** are the ten services. They circle Earth at one speed, evenly spaced, each trailing its latest checks.
- **Choosing a service** anywhere flies the camera to its satellite, which drops to a low orbit so Earth fills the view. Its details open alongside. Press Escape or use the back button to return.
- **The rings** on Analytics and Incidents are the same services lined up, each in its own colour. Every tick is a check, newest at the bright end. Taller ticks are slower, on a square-root scale up to 4 seconds. Ranges with more than 160 checks are grouped, and each tick shows the worst check in its group. A short run of flat, dim ticks marks any stretch over five minutes when the monitor was off, whatever its length.
- **When a service goes down**, its satellite falls out of orbit and Earth turns to show the pulsing crash site. When it recovers, it flies back up. Slow services stay in orbit.
- **A failure** drains the colour from everything healthy, so only the problem stays lit. Orange is slow and red is down.

Drag to look around and double-click to reset the view. The panels carry the same readings as the scene for keyboard and screen reader use, and take over when WebGL isn't available. With reduced motion, views change without animation.

## Explore

- **Overview** lists each service with its latest reading. Choose one for its chart, percentiles, alert switch and recent incidents. The full screen button leaves only the headline and the scene, for a wall display.
- **Analytics** looks straight down so the rings line up as a chart. Drag the slider to look back; the table shows the readings from that moment. Strips show the worst check in each of 48 periods.
- **Regions** opens the selected service from eight countries using [Globalping](https://globalping.io/) and compares it with this device.
- **Incidents** lists what failed, when and for how long. **Replay** plays back every service around the event, from up to three minutes before to 90 seconds after. CSV export includes every record.
- **Settings** covers the slow threshold, repeat alerts, quiet hours and notifications. **Simulate outage** previews a failure for everyone viewing the monitor until you end it. Real checks, history and alerts carry on.

The first failed check changes the display immediately. A second in a row opens an incident, and a healthy check closes it.

## Interpret the data

FastAPI checks ten public HTTPS URLs concurrently at startup and 60 seconds after each round. Latency measures time to response headers, including connection setup. Successful responses and redirects indicate reachability. A slow response exceeds the configured threshold. A server error or transport failure indicates an unreachable endpoint. HTTP 4xx responses are unknown. If every connection fails, the whole round becomes unknown. Data older than 150 seconds is stale.

Two consecutive samples in the same failing state open an incident. A healthy response closes it. Uptime is the percentage of known samples that were reachable, including slow responses. The dashboard averages service percentages with observations. Empty periods and unknown results are excluded. A new installation has limited history even if the selector says 24 hours. SQLite retains up to 30 days of samples. Incidents and preferences persist separately.

These checks cannot verify authenticated workflows such as sending a Teams message or prove a global outage. Compare the same endpoint across locations and review tenant health before drawing conclusions. The dashboard uses server-sent events with periodic refresh. It needs a running backend, so GitHub Pages alone cannot serve the monitor.

## Public regional measurements

Opening Regions requests one public HTTPS GET per country for the selected service. Only the fixed public endpoint, request options and country codes are submitted. The provider sees the requesting IP address and results can be public. No Microsoft sign-in or tenant credentials are included. Set GLOBALPING_ENABLED=0 in .env and restart to disable this feature.

The server caches each service for 135 seconds. While Regions is visible, the client checks for updates every 15 seconds. Samples expire after 180 seconds. Public quotas are shared by IP, so frequent switching or multiple users can temporarily exhaust them. A failed request does not change the local incident log.

A response or redirect establishes public web reachability from one probe at that instant. The city and network may change. Times include different network paths and measurement methods. A 4xx response is inconclusive, and one failed probe cannot establish a country-wide outage. Expand Private agents to compare fixed locations separately.

## Optional integrations

Copy .env.example to .env and restart after changes. Leave unused values empty.

| Feature | Configuration |
| --- | --- |
| Browser | Enable in Settings and grant permission. Keep a dashboard tab open. Browser quiet hours use the device clock. |
| macOS | Enable native notifications in Settings. Allow notifications for the script host. |
| Email | Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD and ALERT_TO for SMTP over TLS on port 465. |
| Teams and webhooks | Set TEAMS_URL or WEBHOOK_URL to an HTTPS receiver accepting a JSON object with a text field. For Teams configure a workflow to post that text to your channel. |
| Tenant health | Supply GRAPH_TOKEN with access to the Microsoft Graph service health overview API (ServiceHealth.Read.All). Regions lists the returned statuses. Replace expired tokens manually. |
| Remote checks | Set AGENT_KEY to the same long random secret on the monitor and each trusted agent. |

Server notifications follow the server clock. Per-service mute and quiet hours apply to failures and recovery. Recovery bypasses the failure cooldown. Delivery is best effort.

### Add a remote probe

On a trusted machine in the target region, install backend/requirements.txt in a Python environment and set AGENT_REGION to India, UAE, USA, UK, Germany, Singapore, Australia or Japan. Set AGENT_KEY locally. Keep other integration credentials on the monitor only.

Use a private tunnel. For example, from the monitor machine open a reverse SSH forward to the agent, replacing the example host.

```sh
ssh -N -R 127.0.0.1:18000:127.0.0.1:8000 user@agent-host
```

On the remote host run `python -m backend.agent` from the project root with the environment activated. Remote reports update the latest regional snapshot only. Local measurements drive the main uptime and alerts.

## Troubleshooting

- **No measurements** — check connectivity, DNS, firewall and certificate trust from the host running the backend. Inspect the service detail for the response or error.
- **Port busy** — try `PORT=8001 ./run.sh`.
- **No 3D scene** — enable WebGL 2 in the browser. The panels work without it.
- **Development** — the React and TypeScript UI uses Vite, Radix Dialog, TanStack Query, Phosphor icons and Three.js. Land outlines come from world-atlas. Geist is served locally. The previous version remains available at commit 41301b3. Its server.py, static assets and ignored history.json are independent of v2.

Independent project. Microsoft and its product names belong to their respective owners. Service icons are illustrative.
