![Zuhui for DeepSeek Harness. Three speech bubbles around a table.](./assets/zuhui.svg)

<p align="center">
  <a href="./README.md">简体中文</a>　·　<strong>English</strong>
</p>

<h1 align="center">Zuhui · One question, three perspectives</h1>

<p align="center">
  Run a review in DeepSeek Harness. One mentor drafts a proposal, a second challenges it, and the chair explains the outcome.<br>
  Use one model for all three roles or choose a different model for each. Trace any recommendation back to the discussion in the minutes.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a>　·　<a href="#modes">Modes</a>　·　<a href="#project-files">Project files</a>　·　<a href="#models-and-cost">Models and cost</a>　·　<a href="./CONFIGURATION.md">Settings guide (中文)</a>
</p>

## How can we use machine learning to predict enzyme activity?

You’re presenting a plot at a lab meeting. Predicted and measured values line up almost perfectly. Your supervisor asks, **“Has the model seen these test enzymes before?”**

Bring that question to DSH and see how the three roles work through it.

```text
/zuhui How can we use machine learning to predict enzyme activity? I have amino acid
sequences and activity measurements, with several readings for some enzymes.
I want to predict activity for enzymes we’ve never measured. How can I tell
whether the model is accurate?
```

| Role | What one round might look like |
| :--- | :--- |
| 🟢 **Drafter** | Let’s predict activity from sequence. Randomly split the rows, using 80% for training and 20% for testing. |
| 🟠 **Reviewer** | We measured enzyme A three times. If two readings go into training and the third goes into testing, the model has already seen enzyme A. What does that score tell us about a new enzyme? |
| 🟢 **Drafter** | Let’s split by enzyme. Keep all readings for each enzyme together and set aside a group of enzymes the model never sees during training. |
| 🟣 **Chair** | Show both results side by side at the next meeting. **How much does the prediction error change on unseen enzymes?** That’s the question the original plot leaves open. |

<details>
<summary>What if the two tests give very different results?</summary>

```text
/zuhui-ex Prediction error went up when I split the data by enzyme. Besides repeated
measurements, what could explain the difference? Which explanations can I rule out
with the data I have, and what evidence am I missing?
```

</details>

## How a meeting works

[![The chair and drafter start together. The reviewer checks the draft. The drafter can respond, and the reviewer can recheck changes before the chair summarizes.](./assets/architecture.en.svg)](./assets/architecture.en.svg)

<p align="center"><a href="./assets/architecture.en.svg">Open full diagram</a>　·　<a href="./CONFIGURATION.md">Roles and settings (中文)</a></p>

The three roles share a meeting record. Each review issue has an ID so you can follow it from the first objection to the reply and the revised draft.

1. **Open in parallel.** The chair frames the question while the drafter prepares a proposal. Set `chairMode` to `separate` to let the chair establish the scope first.
2. **Review each issue.** The reviewer checks the proposal against the evidence. The drafter can accept feedback, revise the text or defend the original choice. If nothing needs a reply, the chair can go straight to the summary.
3. **Recheck and summarize.** When rounds remain, the original reviewer can verify important changes. The chair answers your question and points out disagreements and unverified revisions.

<details>
<summary>Why did the meeting end after one round?</summary>

The default limit is **three review rounds**, adjustable from one to four. Each review counts as a round. Opening, drafting and summarizing are separate stages. A round that only checks earlier revisions can end without another reply.

Pending high-severity issues and pending medium-severity issues with changes trigger another round. Minor edits wait for the next review. Time and round limits can leave the last changes unverified. Check their status in the minutes.

There is no minimum length. The 10,000 and 20,000 character guides are suggested ceilings for consolidated revisions of long and complex drafts respectively. Exceeding them does not trigger automatic truncation or a retry.

</details>

### Modes

| Goal | Try this in DSH |
| :--- | :--- |
| **Default** · Use your saved choice, initially Regular | `/zuhui How should we compare two retrievers?` |
| **Explore** · Develop hypotheses and tests that distinguish them | `/zuhui-ex Why do we miss rare terms more often?` |
| **Regular** · Draft and review a concrete plan | `/zuhui-st Which controls should we run if we have one day?` |
| **Audit** · Check the original claim and revision separately | `/zuhui-au Does the results table support the reported gain in accuracy?` |

Separate the command and topic with a space. A dedicated command applies to one meeting. Include the original evidence for an audit. With missing evidence, the group can plan a check but must leave the claim open.

<details>
<summary>Which mode takes precedence?</summary>

The order of precedence is dedicated command → tool argument `mode` → `meeting.defaultMode` → Regular. Typing “explore” after `/zuhui` makes it part of the topic. The parent model forwards the arguments. If it drops a command, the plugin cannot reconstruct it. Check the minutes for the actual mode.

</details>

### Project files

Open the project folder in DSH, name the files and specify what you want checked. Replace the sample paths with your own.

```text
/zuhui-au Read README.md and results.csv in this workspace. Check the claim that
“accuracy improved by 5%.” Cite the file locations and raw values. Should the text
say percent or percentage points? Identify any missing evidence.
```

The first draft, review and response may use read and search tools authorized by DSH. The chair and later rounds work from the evidence gathered in the first round. If the minutes lack file references, check the working directory, sub-agent preset and file permissions.

> **Redact before sharing.** Your topic, file excerpts and discussion may reach the model providers you select. Limit folder access and remove secrets, personal information and material you lack permission to share. Add `.zuhui/` to your project’s `.gitignore`.

### Models and cost

Leave **Provider** and **Model** blank to inherit the session model. For a second opinion, try switching just the reviewer.

**Cost depends on actual requests.** Two mentors and a chair can run up to nine stages with the default three-round limit. The parent session, continuations after tool use and retries can add billable requests. Start with “Run one review round.”

<details>
<summary>Choose a separate reviewer model · Steps and example settings</summary>

1. Allow the provider and model combination under **Settings → Sub-agents**, then open a new session.
2. Go to **Plugins → zuhui-plugin → Configure**, select the reviewer’s Provider and Model, and save. Each role also has its own name, persona and reasoning settings.
3. Run one round and verify the actual models in the minutes. Zuhui uses your DSH configuration, so you don’t enter API keys in the plugin. A rejected route stops the meeting.

![The chair and drafter inherit the session model while the reviewer uses a different model](./assets/roles.png)

The example uses fictional models. See the [configuration guide in Chinese](./CONFIGURATION.md) for more combinations.

</details>

### Minutes and recovery

Ask the assistant to “Start this meeting in the background and give me the meeting ID.” Use that ID in the same workspace to check progress or resume.

| Default folder · `.zuhui/meetings/` | Contents |
| :--- | :--- |
| `<meetingId>.live.md` | Live minutes you can read as the meeting runs |
| `<meetingId>.json` | Detailed record with materials, role outputs, settings, errors and recovery state |

Both files are **plain text**. Resuming overwrites the record for that ID. Back it up first if needed. Deleting the JSON file removes disk recovery. Deleting local files leaves DSH history and provider records intact.

<details>
<summary>Tools, status and record fields</summary>

- `zuhui` waits by default. Use `wait: false` for a background run and a `meetingId`. One meeting runs per output folder by default. Using `force: true` with different IDs allows parallel runs and may increase costs.
- `zuhui_status` reports progress. Pass the previous `cursor` as `since` for incremental updates. Finished entries expire from memory after ten minutes, then queries use disk records.
- `zuhui_resume` uses the original ID and saved JSON. Completed meetings return their result. Recovery only reuses stages with verified protocol, route, preset and configuration.

`running` means in progress. `consensus` means agreement, while `disagreement` covers differences and unconfirmed positions. Check the recorded cause for incomplete (`degraded`) or failed (`error`) meetings.

Supported clients let you copy speeches and inspect raw data in sub-sessions. Live display depends on client streaming. JSON fields include `stages` for speeches, `proposals` for final and reviewed versions, `issues` for disputes and `alternatives` for other approaches.

</details>

## Installation and compatibility

### Quick start

**Version 0.4.0 is a local development build.** Extract the plugin and find the folder containing `package.json`, `cordis.patch.yml` and `lib/`. Keep that folder in place after installation.

1. Open **Settings → Models** in DSH and check that at least one model works.
2. Open **Plugins → Add plugin**. Enter the folder’s absolute path in **Package name or address**, then install and enable the plugin.
3. Quit DSH completely, reopen it and start a new session. Type `/`, select `zuhui` and add your question. Send `/zuhui` alone to have the assistant ask for a topic.

Once 0.4.0 is available on npm, the same field will accept `zuhui-plugin@0.4.0`. If you edited the source, follow the [build instructions](./CONTRIBUTING.md) first.

### Version notes

**0.4.0** introduces Explore, Regular and Audit modes. Follow each review issue through revision and verification, and let mentors read authorized project files in the first round. See the [changelog](./CHANGELOG.md) for details.

| Environment | Support and verification |
| :--- | :--- |
| DSH `0.3.0-rc.4` | Primary target. Desktop interfaces checked, with real-model trials in isolated CLI and Web hosts |
| DSH `0.3.0-rc.3` and `0.2.2-rc.5` | Installation checks passed. Coverage varies by interface and model combination |
| Cordis | Supports `4.1.x` and `4.2.x` |
| Node.js | For source builds use `^22.19.0` or `>=24.0.0`. Node.js 24 is recommended |

The declared minimum is DSH `0.2.2-rc.5`. For NEXT, check the bundled DSH version. Meetings stop if the host lacks required sub-session support or tool permission controls.

### Troubleshooting

<details>
<summary>Missing command, unavailable model, timeout or truncated output?</summary>

| Symptom | What to check |
| :--- | :--- |
| Missing `zuhui` skill | Plugin status, restart, new session, runtime version and loading errors |
| Missing model | DSH provider and model settings. Enter an existing ID manually if the catalog fails to load |
| `route ... is not allowed` | Allow the combination for sub-agents, then start a new session |
| Timeout or `aborted` | Defaults are 10 minutes per stage and 90 per meeting. Check network and provider latency or reduce rounds |
| `max-tokens` or truncated output | Adapter, parent session and context limits. Only the chair’s summary has an adjustable output cap |

</details>

### License

Zuhui is an independent community plugin for DSH. Version 0.4.0 uses [MIT + NO CLAUDE (MITNC-1.0)](./LICENSE). Section 2 reserves rights against Anthropic and other defined Excluded Parties, including for crawling, training and evaluation. Retain the copyright notice, permission notice and exclusion terms when redistributing. Earlier MIT grants remain in effect.

<p align="center">
  <a href="./CHANGELOG.md">Changelog</a>　·　<a href="./CONTRIBUTING.md">Contributing</a>　·　<a href="./SECURITY.md">Security</a>　·　<a href="./LICENSE">MITNC-1.0</a>
</p>
