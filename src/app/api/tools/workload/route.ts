import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase-server";
import type { Agent, Task } from "@/lib/supabase";

interface Assignment {
  task_id: string;
  agent_id: string;
}

interface ActivityRow {
  agent_id: string | null;
  created_at: string;
}

interface AgentWorkload {
  agent: string;
  status: string;
  total_assigned: number;
  active_tasks: number;
  completed_tasks: number;
  blocked_tasks: number;
  urgent_tasks: number;
  high_priority_tasks: number;
  overdue_tasks: number;
  weighted_load: number;
  activity_7d: number;
  tasks: Array<{
    id: string;
    title: string;
    status: string;
    priority: string;
    due_date: string | null;
  }>;
}

// GET /api/tools/workload - Analyze agent workload and suggest rebalancing
// Query params:
//   format=text|json - output format (default json)
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const format = searchParams.get("format") || "json";

    const supabase = createServerClient();

    // Fetch all data in parallel
    const [agentsRes, tasksRes, assignmentsRes, activityRes] = await Promise.all([
      supabase.from("mc_agents").select("*").order("name"),
      supabase.from("mc_tasks").select("*"),
      supabase.from("mc_task_assignees").select("task_id, agent_id"),
      supabase
        .from("mc_activity")
        .select("agent_id, created_at")
        .gte("created_at", new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()),
    ]);

    if (agentsRes.error || tasksRes.error || assignmentsRes.error || activityRes.error) {
      return NextResponse.json(
        { error: "Failed to fetch data for workload analysis" },
        { status: 500 }
      );
    }

    const agents = (agentsRes.data || []) as Agent[];
    const tasks = (tasksRes.data || []) as Task[];
    const assignments = (assignmentsRes.data || []) as Assignment[];
    const activity = (activityRes.data || []) as ActivityRow[];

    // Build lookup maps
    const taskMap = new Map<string, Task>(tasks.map((t: Task) => [t.id, t]));

    // Group assignments by agent
    const agentTaskMap = new Map<string, string[]>();
    for (const a of assignments) {
      if (!agentTaskMap.has(a.agent_id)) agentTaskMap.set(a.agent_id, []);
      agentTaskMap.get(a.agent_id)!.push(a.task_id);
    }

    // Count activity per agent (last 7 days)
    const activityCount = new Map<string, number>();
    for (const a of activity) {
      if (a.agent_id) {
        activityCount.set(a.agent_id, (activityCount.get(a.agent_id) || 0) + 1);
      }
    }

    const now = new Date();
    const priorityWeights: Record<string, number> = { urgent: 4, high: 3, medium: 2, low: 1 };

    // Compute per-agent workload metrics
    const agentWorkloads: AgentWorkload[] = agents.map((agent: Agent) => {
      const taskIds = agentTaskMap.get(agent.id) || [];
      const agentTasks: Task[] = taskIds
        .map((id) => taskMap.get(id))
        .filter((t): t is Task => t !== undefined);

      const activeTasks = agentTasks.filter(
        (t: Task) => t.status !== "done" && t.status !== "inbox"
      );
      const completedTasks = agentTasks.filter((t: Task) => t.status === "done");
      const blockedTasks = agentTasks.filter((t: Task) => t.status === "blocked");
      const urgentTasks = agentTasks.filter(
        (t: Task) => t.priority === "urgent" && t.status !== "done"
      );
      const highTasks = agentTasks.filter(
        (t: Task) => t.priority === "high" && t.status !== "done"
      );
      const overdueTasks = agentTasks.filter(
        (t: Task) => t.due_date && new Date(t.due_date) < now && t.status !== "done"
      );

      // Weighted score: urgent=4, high=3, medium=2, low=1, blocked adds +2
      const weightedLoad = agentTasks
        .filter((t: Task) => t.status !== "done")
        .reduce((sum: number, t: Task) => {
          const pw = priorityWeights[t.priority] || 2;
          const blockedBonus = t.status === "blocked" ? 2 : 0;
          return sum + pw + blockedBonus;
        }, 0);

      const recentActivityCount = activityCount.get(agent.id) || 0;

      return {
        agent: agent.name,
        status: agent.status,
        total_assigned: taskIds.length,
        active_tasks: activeTasks.length,
        completed_tasks: completedTasks.length,
        blocked_tasks: blockedTasks.length,
        urgent_tasks: urgentTasks.length,
        high_priority_tasks: highTasks.length,
        overdue_tasks: overdueTasks.length,
        weighted_load: weightedLoad,
        activity_7d: recentActivityCount,
        tasks: activeTasks.map((t: Task) => ({
          id: t.id,
          title: t.title,
          status: t.status,
          priority: t.priority,
          due_date: t.due_date,
        })),
      };
    });

    // Sort by weighted load descending
    agentWorkloads.sort((a: AgentWorkload, b: AgentWorkload) => b.weighted_load - a.weighted_load);

    // Compute squad-level stats
    const totalActiveTasks = tasks.filter(
      (t: Task) => t.status !== "done" && t.status !== "inbox"
    ).length;
    const unassignedTasks = tasks.filter((t: Task) => {
      const isAssigned = assignments.some((a: Assignment) => a.task_id === t.id);
      return !isAssigned && t.status !== "done";
    });
    const avgLoad =
      agentWorkloads.length > 0
        ? agentWorkloads.reduce((s: number, a: AgentWorkload) => s + a.weighted_load, 0) / agentWorkloads.length
        : 0;

    // Generate recommendations
    const recommendations: string[] = [];

    // Find overloaded and idle agents
    const overloaded = agentWorkloads.filter(
      (a: AgentWorkload) => a.weighted_load > avgLoad * 1.5 && avgLoad > 0
    );
    const idle = agentWorkloads.filter(
      (a: AgentWorkload) => a.active_tasks === 0 && a.status !== "blocked"
    );
    const heavilyBlocked = agentWorkloads.filter((a: AgentWorkload) => a.blocked_tasks >= 2);

    if (overloaded.length > 0) {
      recommendations.push(
        `Overloaded agents: ${overloaded.map((a: AgentWorkload) => `${a.agent} (load=${a.weighted_load})`).join(", ")}. Consider redistributing tasks.`
      );
    }

    if (idle.length > 0 && totalActiveTasks > 0) {
      recommendations.push(
        `Idle agents with available capacity: ${idle.map((a: AgentWorkload) => a.agent).join(", ")}. Assign them work from the backlog or overloaded agents.`
      );
    }

    if (unassignedTasks.length > 0) {
      recommendations.push(
        `${unassignedTasks.length} unassigned task(s) in backlog: ${unassignedTasks
          .slice(0, 5)
          .map((t: Task) => `"${t.title}" [${t.priority}]`)
          .join(", ")}${unassignedTasks.length > 5 ? ` and ${unassignedTasks.length - 5} more` : ""}.`
      );
    }

    if (heavilyBlocked.length > 0) {
      recommendations.push(
        `Agents with multiple blocked tasks: ${heavilyBlocked.map((a: AgentWorkload) => `${a.agent} (${a.blocked_tasks} blocked)`).join(", ")}. Investigate blockers.`
      );
    }

    const overdueTotal = agentWorkloads.reduce((s: number, a: AgentWorkload) => s + a.overdue_tasks, 0);
    if (overdueTotal > 0) {
      recommendations.push(
        `${overdueTotal} overdue task(s) across the squad. Review deadlines and reprioritize.`
      );
    }

    if (overloaded.length > 0 && idle.length > 0) {
      // Suggest specific rebalancing
      for (const heavy of overloaded) {
        const transferable = heavy.tasks
          .filter((t) => t.status === "assigned" && t.priority !== "urgent")
          .slice(0, 2);
        if (transferable.length > 0 && idle.length > 0) {
          recommendations.push(
            `Suggest: move ${transferable.map((t) => `"${t.title}"`).join(", ")} from ${heavy.agent} to ${idle[0].agent}.`
          );
        }
      }
    }

    if (recommendations.length === 0) {
      recommendations.push("Workload looks balanced across the squad. No action needed.");
    }

    const report = {
      generated_at: new Date().toISOString(),
      squad_stats: {
        total_agents: agents.length,
        total_active_tasks: totalActiveTasks,
        unassigned_tasks: unassignedTasks.length,
        average_weighted_load: Math.round(avgLoad * 10) / 10,
      },
      agents: agentWorkloads,
      recommendations,
    };

    if (format === "text") {
      return new NextResponse(formatWorkloadText(report), {
        headers: { "Content-Type": "text/plain" },
      });
    }

    return NextResponse.json(report);
  } catch (err) {
    console.error("Workload analysis error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

interface WorkloadReport {
  generated_at: string;
  squad_stats: {
    total_agents: number;
    total_active_tasks: number;
    unassigned_tasks: number;
    average_weighted_load: number;
  };
  agents: AgentWorkload[];
  recommendations: string[];
}

function formatWorkloadText(report: WorkloadReport): string {
  const lines: string[] = [];
  const s = report.squad_stats;

  lines.push(`=== WORKLOAD ANALYSIS ===`);
  lines.push(`Generated: ${report.generated_at}`);
  lines.push(``);

  lines.push(`--- Squad Overview ---`);
  lines.push(`Agents: ${s.total_agents} | Active tasks: ${s.total_active_tasks} | Unassigned: ${s.unassigned_tasks}`);
  lines.push(`Average weighted load: ${s.average_weighted_load}`);
  lines.push(``);

  // Workload bar chart
  lines.push(`--- Agent Load (weighted) ---`);
  const maxLoad = Math.max(...report.agents.map((a) => a.weighted_load), 1);
  for (const a of report.agents) {
    const barLen = Math.round((a.weighted_load / maxLoad) * 20);
    const bar = "#".repeat(barLen).padEnd(20, ".");
    const flag = a.blocked_tasks > 0 ? " [!BLOCKED]" : "";
    lines.push(`  ${a.agent.padEnd(12)} [${bar}] ${a.weighted_load}${flag}`);
  }
  lines.push(``);

  lines.push(`--- Detail ---`);
  for (const a of report.agents) {
    lines.push(
      `  ${a.agent}: active=${a.active_tasks} done=${a.completed_tasks} blocked=${a.blocked_tasks} urgent=${a.urgent_tasks} activity_7d=${a.activity_7d}`
    );
    if (a.tasks.length > 0) {
      for (const t of a.tasks) {
        lines.push(`    - [${t.priority}] ${t.title} (${t.status})`);
      }
    }
  }
  lines.push(``);

  lines.push(`--- Recommendations ---`);
  for (const rec of report.recommendations) {
    lines.push(`  * ${rec}`);
  }

  return lines.join("\n");
}
