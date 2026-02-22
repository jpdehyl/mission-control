import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase-server";

// POST /api/tools/quick-task - Batch task operations for agents and CLI
// Supports three operations via the "operation" field:
//
// 1. "create" - Create one or more tasks at once
//    Body: { operation: "create", tasks: [{ title, description?, priority?, assignee_name? }] }
//
// 2. "bulk_update" - Update status/priority on multiple tasks at once
//    Body: { operation: "bulk_update", task_ids: string[], updates: { status?, priority? }, agent_name? }
//
// 3. "assign" - Reassign multiple tasks to a different agent
//    Body: { operation: "assign", task_ids: string[], assignee_name: string }
//
// All operations log activity and create notifications.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { operation } = body;

    if (!operation) {
      return NextResponse.json(
        { error: "operation field is required (create | bulk_update | assign)" },
        { status: 400 }
      );
    }

    switch (operation) {
      case "create":
        return handleBatchCreate(body);
      case "bulk_update":
        return handleBulkUpdate(body);
      case "assign":
        return handleBulkAssign(body);
      default:
        return NextResponse.json(
          { error: `Unknown operation: ${operation}. Use: create, bulk_update, assign` },
          { status: 400 }
        );
    }
  } catch (err) {
    console.error("Quick task error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

async function resolveAgent(
  supabase: ReturnType<typeof createServerClient>,
  name: string
): Promise<{ id: string; name: string } | null> {
  const { data } = await supabase
    .from("mc_agents")
    .select("id, name")
    .ilike("name", name)
    .limit(1)
    .single();
  return data;
}

async function handleBatchCreate(body: {
  tasks?: Array<{
    title: string;
    description?: string;
    priority?: string;
    assignee_name?: string;
  }>;
  created_by_name?: string;
}) {
  const { tasks: taskInputs, created_by_name } = body;

  if (!taskInputs || !Array.isArray(taskInputs) || taskInputs.length === 0) {
    return NextResponse.json(
      { error: "tasks array is required and must not be empty" },
      { status: 400 }
    );
  }

  if (taskInputs.length > 25) {
    return NextResponse.json(
      { error: "Maximum 25 tasks per batch" },
      { status: 400 }
    );
  }

  const supabase = createServerClient();

  // Resolve creator
  let creatorId: string | null = null;
  if (created_by_name) {
    const creator = await resolveAgent(supabase, created_by_name);
    creatorId = creator?.id || null;
  }

  // Resolve all unique assignee names
  const assigneeNames = [...new Set(taskInputs.map((t) => t.assignee_name).filter(Boolean))] as string[];
  const assigneeMap = new Map<string, { id: string; name: string }>();
  for (const name of assigneeNames) {
    const agent = await resolveAgent(supabase, name);
    if (agent) assigneeMap.set(name.toLowerCase(), agent);
  }

  const results: Array<{ title: string; id?: string; error?: string }> = [];

  for (const input of taskInputs) {
    if (!input.title) {
      results.push({ title: "(missing)", error: "title is required" });
      continue;
    }

    const assignee = input.assignee_name
      ? assigneeMap.get(input.assignee_name.toLowerCase())
      : null;

    const { data: task, error } = await supabase
      .from("mc_tasks")
      .insert({
        title: input.title,
        description: input.description || null,
        priority: input.priority || "medium",
        status: assignee ? "assigned" : "inbox",
        created_by: creatorId,
      })
      .select()
      .single();

    if (error || !task) {
      results.push({ title: input.title, error: error?.message || "insert failed" });
      continue;
    }

    // Create assignment
    if (assignee) {
      await supabase.from("mc_task_assignees").insert({
        task_id: task.id,
        agent_id: assignee.id,
      });

      await supabase.from("mc_notifications").insert({
        mentioned_agent_id: assignee.id,
        from_agent_id: creatorId,
        task_id: task.id,
        content: `New task assigned: "${input.title}"`,
      });
    }

    // Log activity
    await supabase.from("mc_activity").insert({
      agent_id: creatorId,
      activity_type: "task_created",
      message: `Batch create: "${input.title}"${assignee ? ` -> ${assignee.name}` : ""}`,
      task_id: task.id,
    });

    results.push({ title: input.title, id: task.id });
  }

  const created = results.filter((r) => r.id).length;
  const failed = results.filter((r) => r.error).length;

  return NextResponse.json(
    { created, failed, results },
    { status: failed === results.length ? 400 : 201 }
  );
}

async function handleBulkUpdate(body: {
  task_ids?: string[];
  updates?: { status?: string; priority?: string };
  agent_name?: string;
}) {
  const { task_ids, updates, agent_name } = body;

  if (!task_ids || !Array.isArray(task_ids) || task_ids.length === 0) {
    return NextResponse.json({ error: "task_ids array is required" }, { status: 400 });
  }
  if (!updates || (!updates.status && !updates.priority)) {
    return NextResponse.json(
      { error: "updates object with status and/or priority is required" },
      { status: 400 }
    );
  }
  if (task_ids.length > 50) {
    return NextResponse.json({ error: "Maximum 50 tasks per bulk update" }, { status: 400 });
  }

  const supabase = createServerClient();

  let agentId: string | null = null;
  let agentLabel = "Quick Task CLI";
  if (agent_name) {
    const agent = await resolveAgent(supabase, agent_name);
    if (agent) {
      agentId = agent.id;
      agentLabel = agent.name;
    }
  }

  const updateData: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (updates.status) updateData.status = updates.status;
  if (updates.priority) updateData.priority = updates.priority;

  const { data: updated, error } = await supabase
    .from("mc_tasks")
    .update(updateData)
    .in("id", task_ids)
    .select("id, title");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Log activity for each updated task
  const changeDesc = Object.entries(updates)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join(", ");

  for (const task of updated || []) {
    await supabase.from("mc_activity").insert({
      agent_id: agentId,
      activity_type: "task_updated",
      message: `${agentLabel} bulk updated "${task.title}": ${changeDesc}`,
      task_id: task.id,
    });
  }

  return NextResponse.json({
    updated: (updated || []).length,
    changes: changeDesc,
    tasks: updated,
  });
}

async function handleBulkAssign(body: {
  task_ids?: string[];
  assignee_name?: string;
  agent_name?: string;
}) {
  const { task_ids, assignee_name, agent_name } = body;

  if (!task_ids || !Array.isArray(task_ids) || task_ids.length === 0) {
    return NextResponse.json({ error: "task_ids array is required" }, { status: 400 });
  }
  if (!assignee_name) {
    return NextResponse.json({ error: "assignee_name is required" }, { status: 400 });
  }
  if (task_ids.length > 50) {
    return NextResponse.json({ error: "Maximum 50 tasks per bulk assign" }, { status: 400 });
  }

  const supabase = createServerClient();

  const assignee = await resolveAgent(supabase, assignee_name);
  if (!assignee) {
    return NextResponse.json(
      { error: `Agent "${assignee_name}" not found` },
      { status: 404 }
    );
  }

  let requesterId: string | null = null;
  let requesterLabel = "Quick Task CLI";
  if (agent_name) {
    const requester = await resolveAgent(supabase, agent_name);
    if (requester) {
      requesterId = requester.id;
      requesterLabel = requester.name;
    }
  }

  let assigned = 0;
  const errors: Array<{ task_id: string; error: string }> = [];

  for (const taskId of task_ids) {
    // Remove existing assignments for this task
    await supabase.from("mc_task_assignees").delete().eq("task_id", taskId);

    // Create new assignment
    const { error } = await supabase.from("mc_task_assignees").insert({
      task_id: taskId,
      agent_id: assignee.id,
    });

    if (error) {
      errors.push({ task_id: taskId, error: error.message });
      continue;
    }

    // Update task status to assigned if it's in inbox
    await supabase
      .from("mc_tasks")
      .update({ status: "assigned", updated_at: new Date().toISOString() })
      .eq("id", taskId)
      .eq("status", "inbox");

    // Notify assignee
    await supabase.from("mc_notifications").insert({
      mentioned_agent_id: assignee.id,
      from_agent_id: requesterId,
      task_id: taskId,
      content: `${requesterLabel} assigned you a task`,
    });

    // Log activity
    const { data: task } = await supabase
      .from("mc_tasks")
      .select("title")
      .eq("id", taskId)
      .single();

    await supabase.from("mc_activity").insert({
      agent_id: requesterId,
      activity_type: "task_assigned",
      message: `${requesterLabel} assigned "${task?.title || taskId}" to ${assignee.name}`,
      task_id: taskId,
    });

    assigned++;
  }

  return NextResponse.json({
    assigned,
    assignee: assignee.name,
    errors: errors.length > 0 ? errors : undefined,
  });
}
