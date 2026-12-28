<div align="center">

<img src="./assets/zuhui.svg" alt="Zuhui for DeepSeek Harness" width="132" />

<p>
  <a href="./README.md">简体中文</a>　·　<strong>English</strong>
</p>

<h1>Zuhui · Group Meeting</h1>

<p>
  <strong>Let one AI check another.</strong><br />
  In DeepSeek Harness, one mentor drafts an answer, another checks the evidence, and the chair summarizes conclusions and disagreements.
</p>

<p>
  <img src="https://img.shields.io/badge/DSH-%3E%3D0.2.2--rc.5-111827?style=flat-square" alt="DSH" />
  <img src="https://img.shields.io/badge/Version-0.5.1-0ea5e9?style=flat-square" alt="0.5.1" />
  <img src="https://img.shields.io/badge/License-MITNC--1.0-64748b?style=flat-square" alt="License" />
</p>

<p>
  <a href="#overview">Overview</a>　·　<a href="#modes">Modes</a>　·　<a href="#architecture">Architecture</a>　·　<a href="#quick-start">Quick start</a>　·　<a href="./CONFIGURATION.md">Settings guide (中文)</a>
</p>

</div>

---

## Overview

### Why I built it

When working on research or any long, complex problem, the longer you chat with a single AI, the easier it drifts off course. An early hallucination or a few steering nudges along the way can compound into an answer miles away from what you originally wanted—and modern AI outputs are simply too long to verify line by line by hand.

My fix is straightforward: **have another AI audit the first one.** Instead of grinding through long outputs alone, let an independent model inspect the draft, call out missing evidence, and argue through weak logic before you see the final takeaway. In practice, it makes a real difference for research and deep problem-solving.

<div align="center">
  <img width="720" alt="Zuhui review workflow demo" src="https://github.com/user-attachments/assets/dc84d66a-06fc-444e-bd75-83949d7389e1" />
  <p><em>🎬 Demo: from posing a question to cross-review and final synthesis</em></p>
</div>

### What it does

<table>
  <tr>
    <td width="33%" valign="top">
      <h4>🟢 Drafter · Propose & revise</h4>
      <p>Writes the proposal and checks authorized project files first when working in a codebase—citing real evidence and flagging gaps honestly.</p>
    </td>
    <td width="33%" valign="top">
      <h4>🟠 Reviewer · Challenge & verify</h4>
      <p>Hunts for logic leaps, factual errors, and missed constraints. Medium and high severity fixes go back to the <strong>same reviewer</strong> to pass.</p>
    </td>
    <td width="33%" valign="top">
      <h4>🟣 Chair · Frame & conclude</h4>
      <p>Locks in the original question upfront so discussion stays on track, then delivers the verdict, actions, and any unresolved disagreements.</p>
    </td>
  </tr>
</table>

> [!TIP]
> Try a different provider for the reviewer. Ask for an independent calculation and check the result against the source material. Models can agree on an incorrect answer.

### Modes

Type a slash command followed by a space and your question:

| Command | Mode | When to use |
| :--- | :--- | :--- |
| **`/zuhui`** | Default | Uses your saved mode in settings (starts as Regular) |
| **`/zuhui-ex`** | **Explore** | Your thinking feels boxed in—lay out competing hypotheses and tests to separate them |
| **`/zuhui-st`** | **Regular** | You need a solid plan: draft, cross-review, and revise item by item |
| **`/zuhui-au`** | **Audit** | Strict verification against source files or tables—judges the original claim and revision separately |

---

## Architecture

<div align="center">

<a href="./assets/architecture.en.svg">
  <img src="./assets/architecture.en.svg" alt="Zuhui architecture: top shows parallel framing, drafting, review, response, and summary; bottom tracks issues I01 and I02 through verification." width="100%" />
</a>

<p><strong>Figure 1　Collaboration flow and issue-by-issue verification</strong>　·　<a href="./assets/architecture.en.svg">View full SVG</a></p>

</div>

* **Parallel start, bounded review rounds**: The Chair frames key constraints while the Drafter starts the initial proposal. The meeting then loops through review, response, and verification (up to 3 rounds by default, configurable 1–4) and wraps up early once no medium or high severity edits remain pending.
* **Tracked by issue ID, no silent passes**: As shown in the lower panel, issues `I01` and `I02` get tracked individually. `I01` is accepted, revised, and verified by the original reviewer; `I02` is rebutted with evidence and, since disagreement persists after re-check, preserved transparently in the final output.

> Advanced settings—model routing combinations, authorized project file reading, cost limits, and `.zuhui/meetings/` resume mechanics—are documented in [CONFIGURATION.md](./CONFIGURATION.md).

---

## Installation, versions, and license

### Quick start

**Install from npm (recommended).** Confirm that at least one model works in DSH under **Settings → Models**.

1. Open **Plugins → Add plugin** and enter `zuhui-plugin` in **Package name or address**.
2. Install and enable the plugin. Quit DSH completely, restart it and **start a new session**.
3. Type `/` and look for `zuhui`, `zuhui-ex`, `zuhui-st` and `zuhui-au`.

**Install from a local package** — Enter the absolute path of the `.tgz` file in the same field. If npm still offers `0.5.0`, use the local package for `0.5.1`. Restart and check the four commands as above.

**Local installation for development or offline testing** — Follow the [build instructions](./CONTRIBUTING.md) and enter the absolute path of the directory containing `package.json`, `cordis.patch.yml` and `lib/index.js` in the same field. Keep this directory in place and test changes in a separate profile.

### Enable independent sessions and follow-ups

Upgrades from 0.4.x keep **Native delegation** by default. Try **Auto compatibility** if another agent manager queues extra `Thread digest` messages, or if you want to revisit a mentor’s answer after a restart.

1. Open the plugin settings and choose a provider and model for each role.
2. Set **Agent sessions** to **Auto compatibility** and save. Review the new and reactivated models. **Allow and save** updates the shared DSH profile. Other agents may use these models and incur charges. **Save settings only** keeps existing permissions.
3. Run `/zuhui-st` and open a mentor in the sidebar to follow the live response. Later, return to the same conversation and ask a follow-up.

> Use `zuhui_history` to find the budget meeting. Use `zuhui_ask` to ask the original author how the draft changes if the unit price rises to 15.

The index covers up to 20 meetings per parent conversation by default. Only indexed independent sessions support follow-ups. Older hosts and external executors may continue using native delegation. Use **Check model access** to review the current roles.

### Version notes

* **`0.5.1`** supports DSH `0.4.0-rc.1` and Cordis `4.3.x` and fixes an `ERESOLVE` conflict during strict peer dependency checks.
* **`0.5.0`** adds optional independent sessions, shared model access review, meeting history and follow-ups after a restart.

* **`0.4.3`**: Keeps live streaming subagent speech cards across all stages while shielding every meeting child with `suppressRuntimeContext` and a high-priority isolation section against third-party prompt poisoning; overhauls prompts and personas to remove label-colon report templates and excessive defensive caveats while keeping plans thorough with concise comparison tables.
* **`0.4.2`**: Improves output readability and logical flow across paragraphs (causal, contrastive, and progressive transitions), consolidates defensive caveats into a dedicated boundary section instead of repeating them per paragraph, and keeps chat replies concise when a standalone plan file is written.
* **`0.4.1`**: Targets DSH `0.3.0-rc.5`, honors the current user's slash command when the host exposes it, updates built-in personas to guide `alternative` proposals and `alternativeResponses` cross-checks, and retains the `0.4.0` meeting record format.
* **`0.4.0`**: Adds Explore, Regular, and Audit modes, first-round authorized project file reading, and ID-tracked issue verification (full history in [CHANGELOG.md](./CHANGELOG.md)).
* **Upgrading from `0.3.x`**: Saved rounds, timeouts, and custom personas are preserved. Legacy `meeting.maxTokensPerTurn`, per-mentor `maxTokens`, and `promptClipChars` no longer apply; only the **Chair summary** supports an explicit output cap (up to 12,000 tokens).

| Environment | Compatibility |
| :--- | :--- |
| **DeepSeek Harness** | Primary target `0.4.0-rc.1`; declared minimum `0.2.2-rc.5` |
| **Plugin dependencies** | Cordis `4.1.x` / `4.2.x` / `4.3.x` · Node.js `^22.19.0` or `>=24.0.0` |
| **DSH CLI installation** | `@deepseek-ai/dsh@0.4.0-rc.1` requires Node.js `^24.22.3` or `>=26.13.1`. If you see `EBADENGINE`, check `node -v`. |

On NEXT, check the embedded DSH version. Installer and command registration checks do not cover every desktop UI or model combination.

### License

Zuhui is an independent community plugin for DSH. Version `0.5.1` is licensed under [MIT + NO CLAUDE (MITNC-1.0)](./LICENSE). Section 2 reserves rights against Anthropic and other defined Excluded Parties, including for crawling, training, and evaluation; retain the copyright notice, permission notice, and exclusion terms when redistributing. Earlier MIT grants remain in effect.

---

<div align="center">
  <a href="./CONFIGURATION.md">Settings guide (中文)</a>　·　<a href="./CHANGELOG.md">Changelog</a>　·　<a href="./CONTRIBUTING.md">Contributing</a>　·　<a href="./SECURITY.md">Security</a>　·　<a href="./LICENSE">MITNC-1.0</a>
</div>
