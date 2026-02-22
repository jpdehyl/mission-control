import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase-server";
import type { Agent, Task, Activity } from "@/lib/supabase";

interface Assignment {
  task_id: string;
  agent_id: string;
}

// GET /api/tools/standup - Generate a standup report for the squad
// Query params:
//   hours=24         - lookback window (default 24h)
//   agent=<name>     - filter to a single agent
//   format=text|json - output format (default json)
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const hours = Math.min(parseInt(searchParams.get("hours") || "24", 10), 168); // cap at 7 days
    const agentFilter = searchParams.get("agent");
    const format = searchParams.get("format") || "json";

    const supabase = createServerClient();
    const since = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

    // Fetch agents, tasks, activity, and assignments in parallel
    const [agentsRes, tasksRes, activityRes, assignmentsRes] = await Promise.all([
      supabase.from("mc_agents").select("*").order("name"),
      supabase.from("mc_tasks").select("*"),
      supabase
        .from("mc_activity")
        .select("*")
        .gte("created_at", since)
        .order("created_at", { ascending: false }),
      supabase.from("mc_task_assignees").select("task_id, agent_id"),
    ]);

    if (agentsRes.error || tasksRes.error || activityRes.error || assignmentsRes.error) {
      return NextResponse.json(
        { error: "Failed to fetch data for standup report" },
        { status: 500 }
      );
    }

    const agents = (agentsRes.data || []) as Agent[];
    const tasks = (tasksRes.data || []) as Task[];
    const activity = (activityRes.data || []) as Activity[];
    const assignments = (assignmentsRes.data || []) as Assignment[];

    // Build lookup maps
    const taskMap = new Map<string, Task>(tasks.map((t: Task) => [t.id, t]));
    const agentTaskIds = new Map<string, Set<string>>();
    for (const a of assignments) {
      if (!agentTaskIds.has(a.agent_id)) agentTaskIds.set(a.agent_id, new Set());
      agentTaskIds.get(a.agent_id)!.add(a.task_id);
    }

    // Build per-agent report
    const agentReports = agents
      .filter((a: Agent) => !agentFilter || a.name.toLowerCase() === agentFilter.toLowerCase())
      .map((agent: Agent) => {
        const assignedIds = agentTaskIds.get(agent.id) || new Set<string>();
        const assignedTasks: Task[] = [...assignedIds]
          .map((id) => taskMap.get(id))
          .filter((t): t is Task => t !== undefined);

        const completed = assignedTasks.filter((t: Task) => t.status === "done");
        const inProgress = assignedTasks.filter((t: Task) => t.status === "in_progress");
        const blocked = assignedTasks.filter((t: Task) => t.status === "blocked");
        const inReview = assignedTasks.filter((t: Task) => t.status === "review");
        const upcoming = assignedTasks.filter(
          (t: Task) => t.status === "assigned" || t.status === "inbox"
        );

        const recentActivity = activity.filter((act: Activity) => act.agent_id === agent.id);

        // Check for overdue tasks
        const now = new Date();
        const overdue = assignedTasks.filter(
          (t: Task) => t.due_date && new Date(t.due_date) < now && t.status !== "done"
        );

        // Time since last heartbeat
        const lastSeen = agent.last_heartbeat
          ? timeSince(new Date(agent.last_heartbeat))
          : "never";

        return {
          agent: agent.name,
          status: agent.status,
          last_seen: lastSeen,
          done: completed.map((t: Task) => ({ id: t.id, title: t.title })),
          in_progress: inProgress.map((t: Task) => ({
            id: t.id,
            title: t.title,
            priority: t.priority,
          })),
          blocked: blocked.map((t: Task) => ({
            id: t.id,
            title: t.title,
            priority: t.priority,
          })),
          in_review: inReview.map((t: Task) => ({ id: t.id, title: t.title })),
          upcoming: upcoming.map((t: Task) => ({
            id: t.id,
            title: t.title,
            priority: t.priority,
          })),
          overdue: overdue.map((t: Task) => ({
            id: t.id,
            title: t.title,
            due_date: t.due_date,
          })),
          recent_activity_count: recentActivity.length,
          recent_activity: recentActivity.slice(0, 5).map((a: Activity) => ({
            type: a.activity_type,
            message: a.message,
            at: a.created_at,
          })),
        };
      });

    // Squad-level summary
    const totalTasks = tasks.length;
    const statusCounts = tasks.reduce(
      (acc: Record<string, number>, t: Task) => {
        acc[t.status] = (acc[t.status] || 0) + 1;
        return acc;
      },
      {} as Record<string, number>
    );
    const priorityCounts = tasks.reduce(
      (acc: Record<string, number>, t: Task) => {
        acc[t.priority] = (acc[t.priority] || 0) + 1;
        return acc;
      },
      {} as Record<string, number>
    );
    const activeAgents = agents.filter((a: Agent) => a.status === "active").length;
    const recentActivityCount = activity.length;

    const report = {
      generated_at: new Date().toISOString(),
      lookback_hours: hours,
      squad_summary: {
        total_agents: agents.length,
        active_agents: activeAgents,
        total_tasks: totalTasks,
        tasks_by_status: statusCounts,
        tasks_by_priority: priorityCounts,
        activity_count: recentActivityCount,
      },
      agents: agentReports,
    };

    if (format === "text") {
      return new NextResponse(formatAsText(report), {
        headers: { "Content-Type": "text/plain" },
      });
    }

    return NextResponse.json(report);
  } catch (err) {
    console.error("Standup report error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

function timeSince(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hrs = Math.floor(minutes / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

interface StandupReport {
  generated_at: string;
  lookback_hours: number;
  squad_summary: {
    total_agents: number;
    active_agents: number;
    total_tasks: number;
    tasks_by_status: Record<string, number>;
    tasks_by_priority: Record<string, number>;
    activity_count: number;
  };
  agents: Array<{
    agent: string;
    status: string;
    last_seen: string;
    done: Array<{ id: string; title: string }>;
    in_progress: Array<{ id: string; title: string; priority: string }>;
    blocked: Array<{ id: string; title: string; priority: string }>;
    in_review: Array<{ id: string; title: string }>;
    upcoming: Array<{ id: string; title: string; priority: string }>;
    overdue: Array<{ id: string; title: string; due_date: string | null }>;
    recent_activity_count: number;
  }>;
}

function formatAsText(report: StandupReport): string {
  const lines: string[] = [];
  lines.push(`=== STANDUP REPORT ===`);
  lines.push(`Generated: ${report.generated_at}`);
  lines.push(`Lookback: ${report.lookback_hours}h`);
  lines.push(``);

  const s = report.squad_summary;
  lines.push(`--- Squad Summary ---`);
  lines.push(`Agents: ${s.active_agents}/${s.total_agents} active`);
  lines.push(`Tasks: ${s.total_tasks} total`);
  lines.push(
    `  Status: ${Object.entries(s.tasks_by_status)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ")}`
  );
  lines.push(
    `  Priority: ${Object.entries(s.tasks_by_priority)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ")}`
  );
  lines.push(`Activity: ${s.activity_count} events`);
  lines.push(``);

  for (const a of report.agents) {
    lines.push(`--- ${a.agent} (${a.status}, last seen: ${a.last_seen}) ---`);
    if (a.done.length) {
      lines.push(`  Done:`);
      a.done.forEach((t) => lines.push(`    - ${t.title}`));
    }
    if (a.in_progress.length) {
      lines.push(`  In Progress:`);
      a.in_progress.forEach((t) => lines.push(`    - [${t.priority}] ${t.title}`));
    }
    if (a.blocked.length) {
      lines.push(`  BLOCKED:`);
      a.blocked.forEach((t) => lines.push(`    - [${t.priority}] ${t.title}`));
    }
    if (a.in_review.length) {
      lines.push(`  In Review:`);
      a.in_review.forEach((t) => lines.push(`    - ${t.title}`));
    }
    if (a.upcoming.length) {
      lines.push(`  Upcoming:`);
      a.upcoming.forEach((t) => lines.push(`    - [${t.priority}] ${t.title}`));
    }
    if (a.overdue.length) {
      lines.push(`  OVERDUE:`);
      a.overdue.forEach((t) => lines.push(`    - ${t.title} (due: ${t.due_date})`));
    }
    if (
      !a.done.length &&
      !a.in_progress.length &&
      !a.blocked.length &&
      !a.in_review.length &&
      !a.upcoming.length
    ) {
      lines.push(`  (no tasks assigned)`);
    }
    lines.push(``);
  }

  return lines.join("\n");
}
