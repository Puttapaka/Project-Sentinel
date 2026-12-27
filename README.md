<p align="center">
  <img src="docs/banner.png" alt="Outage Sentinel. Ten service satellites orbiting Earth, each trailing its recent checks.">
</p>

<p align="center">
  Outage Sentinel checks ten Microsoft services from your own network every minute<br>
  and shows them as satellites around a live 3D Earth. When one goes down, it falls.
</p>

<p align="center">
  <a href="#get-started"><b>Get started</b></a> &nbsp;&nbsp;
  <a href="#take-the-tour"><b>Tour</b></a> &nbsp;&nbsp;
  <a href="#what-it-can-and-cant-tell-you"><b>What it can tell you</b></a> &nbsp;&nbsp;
  <a href="#alerts-and-integrations"><b>Alerts</b></a> &nbsp;&nbsp;
  <a href="CONTRIBUTING.md"><b>Contribute</b></a>
</p>

## See an outage happen

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/outage-example.png">
  <img src="docs/outage.webp" width="100%" alt="The camera flies to the Outlook satellite. Outlook goes down, so the satellite burns through the atmosphere and leaves a pulsing red crash site. It then recovers and flies back to orbit.">
</picture>

Try it yourself with **Simulate outage**. Nothing real is affected, and the simulation never enters your history.

| In the scene | What it means |
| --- | --- |
| Satellite in orbit, green light | The service is reachable |
| Orange satellite | It answered, but slower than your limit |
| Falling satellite, then a red crash site | It can't be reached, or returned a server error |
| Flying back up | It has recovered |
| Everything else loses its colour | Something is wrong, so only the problem stays lit |
| Blocks trailing a satellite | Its latest checks. Taller is slower |

## Get started

You need **Python 3.9 to 3.12**, **Node.js 24 or 26**, npm and curl, on macOS or Linux.

```sh
git clone https://github.com/Puttapaka/Project-Sentinel.git
cd Project-Sentinel
./run.sh
```

The first launch installs what it needs and builds the interface, so it takes a little longer. Then open **http://127.0.0.1:8000**. Keep the terminal open to keep monitoring, and press Ctrl+C to stop.

On a Mac you can double-click `start-sentinel.command` instead.

<details>
<summary><b>Use Docker instead</b></summary>
<br>

```sh
docker compose up --build -d   # start
docker compose down            # stop
```

History is kept in a named volume, and checks run from inside the container. Mac notifications need the normal launcher.

</details>

<details>
<summary><b>Change the port, or stop the browser opening</b></summary>
<br>

```sh
PORT=8001 ./run.sh
OPEN_BROWSER=0 ./run.sh
```

</details>

## Take the tour

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/dashboard.png" alt="Overview with ten satellites around Earth and a list of services">
      <br><b>Overview</b><br>
      Every service at a glance. Full screen hides everything but the headline and the scene, ready for a wall display.
    </td>
    <td width="50%" valign="top">
      <img src="docs/satellite.png" alt="The camera following the Teams satellite in low orbit, with its details alongside">
      <br><b>Ride along</b><br>
      Pick a service to fly to its satellite. Its chart, percentiles, alert switch and incidents open beside it.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/analytics.png" alt="Rings of checks seen from above, with a table of response times">
      <br><b>Analytics</b><br>
      The orbits line up into a chart. Drag the slider to see every service at an earlier moment.
    </td>
    <td width="50%" valign="top">
      <img src="docs/regions.png" alt="Earth with beams on eight countries and their response times">
      <br><b>Regions</b><br>
      Test a service from eight countries to see whether the problem is you or everyone.
    </td>
  </tr>
</table>

**Incidents** lists what failed and for how long, replays each one check by check, and exports to CSV. There are dark and light themes, [it works on phones](docs/mobile.png), and it respects your reduced motion setting. Screenshots use sample data.

**Watching:** Teams, Outlook, Microsoft 365, Entra ID, SharePoint, OneDrive, Azure Portal, Admin Center, Power BI and Defender.

## What it can and can't tell you

Sentinel asks each service's public web address for a response. That catches a lot, but not everything.

| It can tell you | It can't tell you |
| --- | --- |
| Whether a service answers from your network | Whether things work after you sign in, like sending a Teams message |
| How quickly it answers, and how that changes | Whether Microsoft has confirmed an outage, unless you connect [tenant health](#alerts-and-integrations) |
| Whether eight other countries can reach it now | That a whole country is affected, since each has one probe |

<details>
<summary><b>How a check becomes an incident</b></summary>
<br>

```mermaid
flowchart LR
    A[Check all ten<br>every minute] --> B{Response?}
    B -->|Answer or redirect| C[Reachable]
    B -->|Over your limit| D[Slow]
    B -->|5xx or no answer| E[Down]
    B -->|4xx| F[Unknown]
    D --> G{Same state<br>twice in a row?}
    E --> G
    G -->|Yes| H[Open incident<br>and send alerts]
    H -->|Healthy check| I[Close incident]
```

- The display changes on the first failed check. An incident needs two in a row.
- Response time runs until the headers arrive and includes connecting.
- If every connection fails, the round counts as unknown, because the problem is probably your network.
- Readings older than 150 seconds are treated as out of date.
- Uptime counts slow checks as reachable, and leaves out unknown results and times the monitor was off.
- Up to 30 days of checks are kept in a local SQLite file. Incidents and settings are kept separately.

</details>

<details>
<summary><b>How to read the rings and trails</b></summary>
<br>

- Each tick is one check, newest at the bright end. Height uses a square-root scale up to 4 seconds.
- Ranges with more than 160 checks are grouped, and each tick shows the worst check in its group.
- A short run of flat, dim ticks marks any stretch over five minutes when the monitor was off, whatever its length.
- Drag to look around and double-click to reset. Press Escape to leave a satellite.
- The panels carry the same readings for keyboards and screen readers, and take over if WebGL isn't available.

</details>

<details>
<summary><b>What Regions sends, and to whom</b></summary>
<br>

Opening Regions asks [Globalping](https://globalping.io/) to make one public HTTPS request per country for the service you picked. It receives that public address, the request options and the country codes. It also sees your IP address, and results can be public. No Microsoft sign-in or tenant details are included.

Results are cached for 135 seconds and expire after 180. Quotas are shared by IP address, so switching services quickly can use them up for a while. Cities and networks can change between rounds.

To turn this off, set `GLOBALPING_ENABLED=0` in `.env` and restart.

</details>

## Alerts and integrations

Everything here is optional. Browser and Mac notifications are switched on in **Settings**. For the rest, copy `.env.example` to `.env`, fill in what you need and restart.

| Get alerts by | What to set |
| --- | --- |
| Browser | Turn on in Settings and allow notifications. Keep a tab open |
| Mac notification | Turn on in Settings |
| Email | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `ALERT_TO` (TLS on port 465) |
| Teams | `TEAMS_URL`, an HTTPS workflow that posts the `text` field it receives |
| Webhook | `WEBHOOK_URL`, any HTTPS address that accepts JSON with a `text` field |

| Connect | What to set |
| --- | --- |
| Microsoft's official service health | `GRAPH_TOKEN` with `ServiceHealth.Read.All`. Replace it by hand when it expires |
| Your own probes in other places | `AGENT_KEY`, the same long random secret on the monitor and each agent |

You can mute single services, set quiet hours and choose how often alerts repeat. Quiet hours follow the server's clock, except for browser alerts, which follow your device. Delivery is best effort.

<details>
<summary><b>Set up a probe on another machine</b></summary>
<br>

1. On a machine you trust, install `backend/requirements.txt` in a Python environment.
2. Set `AGENT_KEY`, and set `AGENT_REGION` to India, UAE, USA, UK, Germany, Singapore, Australia or Japan. Keep all other credentials on the monitor.
3. From the monitor, open a private tunnel, using your own host name:

   ```sh
   ssh -N -R 127.0.0.1:18000:127.0.0.1:8000 user@agent-host
   ```

4. On the other machine, run this from the project folder:

   ```sh
   python -m backend.agent
   ```

Its readings appear under Private agents on Regions. Uptime and alerts still come from the monitor's own checks.

</details>

> [!IMPORTANT]
> The dashboard has no login, so keep it on your own machine. See [SECURITY.md](SECURITY.md) before sharing access.

## If something's not working

| Problem | Try this |
| --- | --- |
| No readings | Check the internet connection, DNS and firewall on the machine running Sentinel, then open a service to see its error |
| Port already in use | `PORT=8001 ./run.sh` |
| No 3D scene | Turn on WebGL 2 in your browser. The panels work without it |

## Under the hood

**Interface:** React, TypeScript, Three.js and Vite. **Monitor:** Python, FastAPI and SQLite. Live updates arrive through server-sent events, so it needs the running monitor and can't be hosted on GitHub Pages alone.

[CONTRIBUTING.md](CONTRIBUTING.md) covers development and tests. The first version is still available at commit `f50973d`.

---

<sub>Outage Sentinel is an independent project. It isn't affiliated with or endorsed by Microsoft. Microsoft and its product names are trademarks of the Microsoft group of companies.</sub>
