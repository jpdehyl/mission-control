import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase-server";

// GET /api/agents/[id] - Get full agent details including tasks, activity, config
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const supabase = createServerClient();

    // Fetch agent, assignments, activity, and notifications in parallel
    const [agentRes, assignmentsRes, activityRes, notificationsRes] = await Promise.all([
      supabase.from("mc_agents").select("*").eq("id", id).single(),
      supabase.from("mc_task_assignees").select("task_id").eq("agent_id", id),
      supabase
        .from("mc_activity")
        .select("*")
        .eq("agent_id", id)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("mc_notifications")
        .select("*")
        .eq("mentioned_agent_id", id)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

    if (agentRes.error || !agentRes.data) {
      return NextResponse.json({ error: "Agent not found" }, { status: 404 });
    }

    const agent = agentRes.data;

    // Fetch assigned tasks
    const taskIds = (assignmentsRes.data || []).map((a: { task_id: string }) => a.task_id);
    let tasks: unknown[] = [];
    if (taskIds.length > 0) {
      const { data: taskData } = await supabase
        .from("mc_tasks")
        .select("*")
        .in("id", taskIds)
        .order("updated_at", { ascending: false });
      tasks = taskData || [];
    }

    return NextResponse.json({
      agent,
      tasks,
      activity: activityRes.data || [],
      notifications: notificationsRes.data || [],
    });
  } catch (err) {
    console.error("Agent GET error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

// PATCH /api/agents/[id] - Update agent configuration
// Body: any combination of { name, role, status, model, soul, identity, skills }
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { name, role, status, model, soul, identity, skills } = body;

    const supabase = createServerClient();

    // Verify agent exists
    const { data: existing } = await supabase
      .from("mc_agents")
      .select("id, name")
      .eq("id", id)
      .single();

    if (!existing) {
      return NextResponse.json({ error: "Agent not found" }, { status: 404 });
    }

    // Build update — only include fields that were actually sent
    const updateData: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (name !== undefined) updateData.name = name;
    if (role !== undefined) updateData.role = role;
    if (status !== undefined) updateData.status = status;
    if (model !== undefined) updateData.model = model;
    if (soul !== undefined) updateData.soul = soul;
    if (identity !== undefined) updateData.identity = identity;
    if (skills !== undefined) updateData.skills = skills;

    const { data: agent, error } = await supabase
      .from("mc_agents")
      .update(updateData)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Log what changed
    const changes = Object.keys(body).filter((k) => k !== "id");
    if (changes.length > 0) {
      await supabase.from("mc_activity").insert({
        agent_id: id,
        activity_type: "agent_config_updated",
        message: `${existing.name} config updated: ${changes.join(", ")}`,
      });
    }

    return NextResponse.json({ agent });
  } catch (err) {
    console.error("Agent PATCH error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
