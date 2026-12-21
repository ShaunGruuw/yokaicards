# Concept art and source files

Everything in `art/` is for reference and working files only. **It is never packed into a game build.**
Vite only ships `public/<game>/` and what the code imports, and nothing imports from here.

```
art/
  yokai/         Yokai Cards
    characters/  the Yokai Idle artist's drawings
    ai/          AI branch only: Yokai Idle's AI-made character art (node scripts/import-idle-art.mjs)
```

When a drawing is final, export it into the game's public folder under the name the game expects
(for example `public/yokai/assets/characters/oni.webp`). The game then picks it up.

Big layered source files (.psd, .clip, .kra) can bloat the git history. If they get large,
add them to `.gitignore` or set up Git LFS.

What still needs drawing: `docs/yokai/ideas/art.md`.
