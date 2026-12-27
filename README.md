# Collabrix
Shows a team who finished what, from their GitHub project. Works with any GitHub project.

## Start
**Windows, the easy way:** download **Install Collabrix.bat** and double-click it. It installs what is missing, puts an icon on your desktop and starts. After that, use the icon. It gets the newest version by itself.

**By hand:**
1. Install [Python 3.10 or newer](https://www.python.org/downloads/) (tick **Add Python to PATH**) and [Git](https://git-scm.com).
2. Run `git clone https://github.com/Goutham123-l/collabrix.git`, then open **Start Collabrix.bat**. On Mac or Linux, run `sh start.sh`.
3. Adya, the guide, shows you each step.

**Admin:** paste the GitHub link, check the names and press **Start tracking**. Then open **Settings > Team** and press **Copy invite** for each member.

**Member:** accept the GitHub invitation, then paste the join code (`CBX-...`) and press **Connect**. Your name is already chosen.

Then open **Settings** and turn on test checks and notifications.

Each member needs their own GitHub account with access to the project. The owner adds it under **Settings > Collaborators > Add people**. The setup page shows whether your laptop can read and save.

Use Chrome or Edge if you want to speak changes.

## How each person's work is counted
Every push carries the Git name and email of the laptop that made it. Collabrix matches that email to a member.

1. Each member uses their own GitHub account, and the owner adds it to the project.
2. On their own laptop: `git config --global user.name "Name"` and `git config --global user.email "email of their GitHub account"`.
3. In Collabrix, they register, open **My work** and press **Yes, link it** once.

Collabrix never asks for a Gmail or GitHub password. The linked email is visible to the team on the `team-tracker` branch. GitHub's private address (`...@users.noreply.github.com`) also works.

## On a phone
- Same Wi-Fi: **Settings > See it on your phone** gives a read-only live link. If Windows Firewall asks, allow private networks. Some college Wi-Fi blocks this.
- Anywhere: open `PROGRESS.md` on the `team-tracker` branch in GitHub.

## What it writes
Only one branch, `team-tracker`, with three files. Your code and your other branches are never changed.

| File | What it is |
|---|---|
| `roadmap.json` | members, tasks, hours, days and checks |
| `log.jsonl` | every roadmap change: who, when and what |
| `PROGRESS.md` | the progress page that you can read on GitHub |

Do not merge `team-tracker` into main.

## Names and passwords
- The first time, each person chooses their name and makes their own password.
- The admin sees everybody's work, approves it and can reset a password. A member sees their own work in full and the team's percentages.
- The password itself is never saved. A scrambled form is kept in `roadmap.json`, which everyone in the project can read, so never reuse a Gmail or GitHub password here.
- This keeps names apart inside Collabrix. Anyone with access to the GitHub project can still read the code there.

## Paste your roadmap
At setup, or later with **Plan > Paste a roadmap**. For example:

```
Goutham
- Make the login page, 28 December, 3 hours
- [x] Choose the colours

Day 5
Sahithi: write the report
```

Tables copied from Excel or a doc work too. You check the list before it is saved. The percentage then counts finished hours against all planned hours.

## Say or type a change
- add task make slides to Sahithi by 30 December, 2 hours
- move the pitch slides to 28 December
- give record the backup video to Lakshitha
- mark police officer notes finished
- remove the eps task

- a screenshot: press the picture button or paste it. A chat, a plan or a bug on a screen becomes a list of changes. This needs a Gemini key.

You always see the change before it is saved. With an AI key, freer sentences work too, also Telugu in English letters.

## Meetings
Open **Meetings**. The admin starts or plans one and pastes a call link, such as Google Meet. The video opens in its own tab, so it is free and needs no key.

1. The admin presses **Start a meeting now**. Everyone else sees a message in Collabrix and presses **Enter the 3D room**.
2. Each person makes an avatar, takes their seat at the round table and talks. The table grows with the team.
3. The admin gives each person one main task. **Host**, then **Let Adya lead** calls each person in turn, in every room.
4. **End for everyone** saves the tasks to the roadmap. **Leave** takes only you out.

### In the room
| What | How |
|---|---|
| See what the room can do | Press the Collabrix logo on the table |
| Let the team look at your laptop | People, your name, **Let the team see my laptop**. It says Private until you do |
| Show a screen on the TV | **Share screen**, up to four at once |
| Stand on the stage | **Present** |
| Teach with drawings, text, pictures or slides | **Whiteboard**. Only the teacher draws, unless they tick "Everyone can draw" |
| See a presentation full size | **Expand**. Close it to be back in the room |
| Give orders by voice | **Voice commands**, then "Adya, share my screen" |
| Change tasks | **Tasks** |
| Mute people, lock screens or chat, change the place | **Host**, for the admin |

### How it connects
A free public service, PeerJS, introduces the browsers to each other. Voice, screens, chat and files then go straight between them, and are encrypted. A seat is written in the GitHub project, so only people who can save to the project can join. Chat and drawings are not saved. Main tasks, updates, votes and speaking time are.

Some college or office networks block direct calls. Try a phone hotspot, or add a Google Meet link to the meeting. The room needs Collabrix on a laptop. The phone link stays for reading only.

Updates reach the others in about 12 seconds, through GitHub. Everyone who can read the project can also read the meeting link and notes. Every member needs this version of Collabrix to see the Meetings page.

## Extra work
Pushed work that the roadmap does not explain, such as new files, changes in someone else's part, or code from an AI account, appears under **Approve**. The admin adds it to the roadmap, keeps it as extra, or marks it as not needed. Only added work changes the percentage.

If you copy code from an AI in the browser, push it from your own laptop with your own Git name, so it counts for you.

## How a task is proved
| Check | The task is finished when |
|---|---|
| `test` | the tests in a file pass (`file`, or `files`, and an optional `name`) |
| `code` | the functions exist and have no TODO (`file`, `names`) |
| `text` | some text is in a file (`file`, `find`) |
| `rows` | a CSV file has enough rows (`file`, `min`) |
| `changed`, `exists` | the file was changed, or is there (`file`) |
| `merged` | the member's branch is joined and `file` changed on main |
| `tag` | a Git tag exists (`name`) |
| `file` | the file is on GitHub (`file`), then the admin approves it |
| `manual` | the admin approves it |

Tasks added by voice are `manual`. Press **Edit** on a task to name a file that proves it. For the other checks, edit `roadmap.json` on the `team-tracker` branch.

## AI keys
Add up to five in Settings. These have free use, and the limits change often, so check each site.

| Service | Key starts with | Get it at |
|---|---|---|
| Groq | `gsk_` | console.groq.com |
| Gemini | `AIza` or `AQ.` | aistudio.google.com |
| OpenRouter, free models only | `sk-or-` | openrouter.ai |
| Ollama, offline on your laptop | type `ollama` | ollama.com |

Grok (`xai-`) works too. The next model or key is used when one is busy, used up or refused. Each member should use their own key.

When every key is used up, a review goes on a waiting list and finishes by itself when a key is free again, or at once when you add another key.

To save calls, a review sends only the code that changed, and it is not sent again when nothing changed. Without any key, tracking, simple sentences and spelling repair still work.

Keys stay in `.collabrix/settings.json` in your home folder. A review sends the code of that part to the service that you chose, so use only made-up data.

## Limits
- Work that is only on a laptop cannot be seen.
- The admin rule guides the app. Anyone who can push to the project could still edit the branch by hand, and GitHub keeps a record of it.
- Test checks run the team's code on your laptop. Turn them on only for a team that you trust.

## Tests
`python -m pytest tests`
