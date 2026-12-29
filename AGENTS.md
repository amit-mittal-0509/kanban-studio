# The Project Management MVP web app

## Business Requirements

This project is building a Project Management App. Key features:
- Users sign up with a username and password, or sign in with Google (allowlisted emails)
- Organizations hold members with roles (admin, member, viewer) and any number of Kanban boards
- Board columns can be added, renamed, and deleted when empty
- Cards are moved with drag and drop, and opened in a modal to edit the title, description, status, assignee, priority, and due date, and to comment
- Every change is recorded in an append-only activity log
- There is an AI chat feature in a sidebar; the AI is able to create / edit / move one or more cards

## Limitations

The seeded `user` / `password` demo account remains for tests and existing data. Every new account gets its own workspace (an organization), and admins add other signed-up users to theirs.

This runs locally (in a docker container), with SQLite and a single server process.

Part 13 in `docs/PLAN.md` replaced the original MVP limits (a single hardcoded sign-in and one board per user), at the user's request.

## Technical Decisions

- NextJS frontend
- Python FastAPI backend, including serving the static NextJS site at /
- Everything packaged into a Docker container
- Use "uv" as the package manager for python in the Docker container
- Use OpenRouter for the AI calls. An OPENROUTER_API_KEY is in .env in the project root
- Use `meta/muse-ember-1.1` as the model
- Use SQLLite local database for the database, creating a new db if it doesn't exist
- Start and Stop server scripts for Mac, PC, Linux in scripts/

## Starting Point

A working MVP of the frontend has been built and is already in frontend. This is not yet designed for the Docker setup. It's a pure frontend-only demo.

## Color Scheme

- Accent Yellow: `#ecad0a` - accent lines, highlights
- Blue Primary: `#209dd7` - links, key sections
- Purple Secondary: `#753991` - submit buttons, important actions
- Dark Navy: `#032147` - main headings
- Gray Text: `#888888` - supporting text, labels

## Coding standards

1. Use latest versions of libraries and idiomatic approaches as of today
2. Keep it simple - NEVER over-engineer, ALWAYS simplify, NO unnecessary defensive programming. No extra features - focus on simplicity.
3. Be concise. Keep README minimal. IMPORTANT: no emojis ever
4. When hitting issues, always identify root cause before trying a fix. Do not guess. Prove with evidence, then fix the root cause.

## Working documentation

All documents for planning and executing this project will be in the docs/ directory.
Please review the docs/PLAN.md document before proceeding.