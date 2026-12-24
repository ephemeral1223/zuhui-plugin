# Zuhui · Multi-model reviews for DeepSeek Harness

[中文](./README.md) · **English** · [Contributing](./CONTRIBUTING.md) · [Security](./SECURITY.md)

Use `/zuhui` in DeepSeek Harness (DSH) to have a producer draft a proposal, a reviewer challenge it and the producer respond to each concern. The chair summarizes the evidence, agreements and unresolved questions. You can choose a different model for each role.

## Try a meeting you can check yourself

```text
/zuhui Plan a 30-minute book club for six speakers. Allow 2 minutes to open, at least 2 minutes per speaker, at least 8 minutes for discussion and at least 3 minutes to close. Include handovers. Run one review round and give me a timetable.
```

One valid answer is **2 + 6 × 2.5 + 10 + 3 = 30 minutes**. Each slot includes two minutes of speaking and a 30-second handover. Check whether the last handover leads into the discussion. Other schedules can satisfy the same constraints.

[Illustrated walkthrough (Chinese)](./assets/meeting.gif) · [Example role settings](./assets/roles.png)

## Installation

**Version 0.3.5 is pending publication.** Extract the source archive and keep the folder containing `package.json`, `cordis.patch.yml` and `lib/` in a stable location. After editing source code, follow the [build instructions](./CONTRIBUTING.md).

1. Confirm that a model works in **Settings → Models**.
2. Open **Plugins → Add plugin** and enter the absolute path of the folder. Once the version is available on npm, you can also use `zuhui-plugin@0.3.5`.
3. Install, enable, fully restart the desktop app and start a new session.
4. Type `/` and choose `zuhui`. Sending the command alone prompts you for a topic.

### Compatibility

The primary target is **DSH desktop 0.3.0-rc.4**. A previous multi-model run completed the review, revision and summary in its bundled runtime. Installer and skill registration checks also covered `0.3.0-rc.3` and `0.2.2-rc.5`. This does not guarantee every UI or provider combination. Check the embedded DSH version on NEXT. The declared minimum is `0.2.2-rc.5` with Cordis 4.1.x or 4.2.x. Zuhui uses host services and adds no agent presets.

## Using different models

Check **Settings → Models**. By default all three roles can inherit the same session model. To use different models, allow the required provider/model combinations in **Settings → Sub-agents**, open a new session, then select the models under **Plugins → zuhui-plugin → Configure** and save.

| Role | Responsibility |
| --- | --- |
| `chair` | Frame the question and summarize evidence, agreement and open questions |
| `mentorA` | Propose a solution and respond to feedback |
| `mentorB` | Identify weak claims and propose improvements |

Try `/zuhui Review this migration plan for rollback and data consistency risks.` Include only material you have permission to share. Check the actual model routes in the minutes and verify conclusions independently. A rejected route stops the meeting without switching models.

## Cost and privacy

- The meeting, parent session and follow-up requests after tool use can all incur charges. Do not estimate cost by counting meeting stages. More roles, rounds or retries can increase charges. Start with one round. The default limit is two.
- The selected providers receive the topic, relevant materials and discussion. Remove secrets and sensitive data first. The plugin references existing DSH providers by ID.
- The working directory's `.zuhui/meetings/` folder contains plaintext input materials, model outputs, configuration and errors. Add `.zuhui/` to the workspace's `.gitignore`. Redact logs and minutes before sharing.
- Each meeting writes `<meetingId>.live.md` and `<meetingId>.json`. Delete them after the meeting if no longer needed. Resuming requires the JSON file.
- Limit the workspace and tools available to each sub-agent. Removing local files leaves DSH session history and provider records untouched.

## Progress and recovery

Ask the assistant to start a meeting in the background and return the meeting ID. Use the ID in the same workspace to ask for progress. The names below are tools invoked by the assistant.

`zuhui` waits by default. Ask to run in the background (`wait: false`) for a meeting ID. Use `zuhui_status` with that ID in the same workspace. Pass the previous `cursor` as `since` for incremental updates. Finished entries expire from memory after ten minutes. Later queries read the saved record.

`zuhui_resume` reuses matching cached stages and **overwrites the previous record**. Back it up if needed. Running a different meeting concurrently in the same output folder requires `force: true`.

`running` means the meeting is still active. `consensus` and `disagreement` report the outcome. Treat `degraded` as incomplete and `error` as failed. Check the recorded cause before retrying.

## Troubleshooting

- **Missing skill** — check the runtime version, restart the app and open a new session.
- **Route denied** — allow the route for sub-agents and open a new session.
- **Timeout** — check provider latency and the per-call and overall limits, which default to 6 and 30 minutes.
- **Truncated output** — reduce the input or adjust the role's output budget.

The linked guides and illustrations are in the source repository.

[Configuration guide (Chinese)](./CONFIGURATION.md) · [Security](./SECURITY.md) · [MIT license](./LICENSE)

Zuhui is an independent community plugin.
