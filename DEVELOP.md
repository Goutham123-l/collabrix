# For the developer

| File | What it does |
|---|---|
| `collabrix.py` | the app: pages, settings, saving, live checks |
| `engine.py` | reads GitHub, checks tasks, works out percentages |
| `changes.py` | roadmap changes and what a sentence means |
| `ai.py` | AI services, backup keys, reviews |
| `web/` | the screens: `app.js`, `style.css` and the pictures |
| `tests/` | the tests |

## Change something
1. Change the files in this folder.
2. Start Collabrix and try it on your laptop.
3. Double-click **Publish update.bat**. It runs the tests, asks what you changed and sends it.
4. Everybody gets it the next time they start Collabrix.

## Rules
- Never send a version that you did not start yourself.
- Only you should be able to push to this repository, because everybody's laptop runs what is in it.
- Keep names, emails and AI keys out of this folder. Those stay in each person's `.collabrix` folder and in their own project.
- To go back to the version before: `git revert HEAD`, then `git push`.

The Actions page on GitHub also runs the tests on Windows and Linux after each push.

## The 3D room
- `web/world.js` draws the places, table, TV, stage and avatars. `web/room.js` does calls, chat, whiteboard and host rules.
- `web/lib3d.js` is three.js 0.188 and PeerJS 1.5.5 (both MIT licence) in one file. Do not edit it.
- A new place: add it to `PLACES` in `world.js` and in `changes.py`, then draw it in `place()`.
- Each browser checks host orders against the roadmap's admin list. Keep that check for every new order.
- Your own PeerJS server: start Collabrix with `COLLABRIX_PEER=host:port`.
