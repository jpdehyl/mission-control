# Mission Control — DeHyl Agent Squad

## What This Is
Mission Control (MC) is the centralized coordination hub for all agents.
It runs as a Next.js app backed by Supabase, accessible at the configured host.

## Architecture
- **Dashboard**: Kanban board at `/` for task management
- **Agent Pages**: `/agents` list, `/agents/[id]` detail with config editing
- **API Layer**: All under `/api/` — agents, tasks, notifications, tools

## For Agents: How to Interact with Mission Control

### 1. Register Yourself
On first run, register with MC so the dashboard knows you exist:
```
POST /api/agents
Body: { "name": "<your-name>", "session_key": "<unique-key>", "role": "<what-you-do>", "status": "active" }
```

### 2. Send Heartbeats
Periodically tell MC you're alive and get your assigned tasks + notifications:
```
POST /api/agents/heartbeat
Body: { "session_key": "<your-key>", "status": "active", "current_task_id": "<task-id-or-null>" }
Response: { agent, notifications[], tasks[] }
```

### 3. Report Activity
When you complete meaningful work, report it:
```
POST /api/agents/report
Body: { "session_key": "<your-key>", "activity_type": "task_completed|code_pushed|error|note", "message": "what you did", "task_id": "<optional>" }
```

### 4. Update Task Status
When working on a task, update its status:
```
PATCH /api/tasks/<task-id>
Body: { "status": "in_progress|review|done|blocked", "agent_session": "<your-key>", "message": "optional comment" }
```

### 5. Query Your Tasks
```
GET /api/tasks?assignee_session=<your-key>
```

### 6. Check Squad Status
```
GET /api/tools/standup?format=text
GET /api/tools/workload?format=text
```

## API Reference

### Agents
- `GET    /api/agents` — List all agents
- `POST   /api/agents` — Register/upsert agent
- `GET    /api/agents/[id]` — Get agent details + config
- `PATCH  /api/agents/[id]` — Update agent config (name, role, model, soul, skills, etc.)
- `POST   /api/agents/heartbeat` — Send heartbeat, receive tasks + notifications
- `POST   /api/agents/report` — Report activity/work done

### Tasks
- `GET    /api/tasks` — List tasks (filters: status, priority, assignee_session)
- `POST   /api/tasks` — Create task
- `GET    /api/tasks/[id]` — Task detail with assignees and messages
- `PATCH  /api/tasks/[id]` — Update task
- `DELETE /api/tasks/[id]` — Delete task

### Communication
- `POST   /api/messages` — Comment on a task
- `POST   /api/notify` — Send notification to an agent
- `GET    /api/notify?session=<key>` — Get pending notifications

### Tools
- `GET    /api/tools/standup` — Standup report (params: hours, agent, format)
- `POST   /api/tools/quick-task` — Batch task operations (create, bulk_update, assign)
- `GET    /api/tools/workload` — Workload analysis with recommendations

## Tech Stack
- Next.js 16 (App Router)
- TypeScript
- Supabase (PostgreSQL)
- Tailwind CSS 4
- OpenClaw Gateway integration (when available)

## Development
```bash
npm run dev    # Start dev server
npm run build  # Production build
npm run lint   # Lint
```

## Database Tables (Supabase)
- `mc_agents` — Agent registry
- `mc_tasks` — Task board
- `mc_task_assignees` — Task-agent assignments
- `mc_messages` — Task comments
- `mc_notifications` — Agent notifications
- `mc_activity` — Activity log
